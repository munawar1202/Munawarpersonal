import { describe, expect, it } from 'vitest';

import type { ServerRecord, SyncApi } from '@/core/api';
import { createSqlDb } from '@/core/db';
import { MESSAGES } from '@/core/messages';
import { pendingCount } from '@/core/outbox';
import { migrate } from '@/core/schema';
import { syncOnce } from '@/core/sync';
import { addTaskType, answerTask, createTask, getTask, listTasks, listTaskTypes, removeOwnTask, taskFiles, waitingTasksCount } from '@/core/tasks';

import { nodeDriver, openTestDb, testDeps } from './helpers';

const NINE_AM = '2026-07-10T13:00:00.000Z';
const stamp = (at = NINE_AM) => ({ created_at: at, updated_at: at, deleted_at: null });
const TYPES: ServerRecord[] = [
  { id: 't-social', ...stamp(), name: 'Social media post', social: true, hidden: false },
  { id: 't-errand', ...stamp('2026-07-10T13:00:01.000Z'), name: 'Errand', social: false, hidden: false },
  { id: 't-old', ...stamp('2026-07-10T13:00:02.000Z'), name: 'Old type', social: false, hidden: true },
];

function aTask(id: string, fields: ServerRecord = {}): ServerRecord {
  return {
    id, ...stamp(), origin: 'back_office', title: `Task ${id}`, type_id: 't-social', caption: `Caption ${id}`, platforms: ['instagram', 'tiktok'], post_by: null, note: '',
    created_by: 'Agency', sent_at: NINE_AM, ...fields,
  };
}

function aFile(id: string, postId: string, fields: ServerRecord = {}): ServerRecord {
  return {
    id, ...stamp(), post_id: postId, position: 0, media_id: null, file_name: `${id}.jpg`, content_type: 'image/jpeg',
    size_bytes: 100, upload_status: 'uploaded', ...fields,
  };
}

/** A server that hands out the given changes once and keeps whatever the phone sends. */
function server(changes: Record<string, ServerRecord[]>) {
  const sent: Record<string, ServerRecord[]> = {};
  let given = false;
  const api: SyncApi = {
    push: async (pushed) => {
      for (const [table, rows] of Object.entries(pushed)) (sent[table] ??= []).push(...rows);
      return {
        applied: Object.fromEntries(Object.entries(pushed).map(([table, rows]) => [table, rows.map((row) => String(row.id))])),
        unchanged: {},
        rejected: [],
      };
    },
    pull: async () => {
      const page = { changes: given ? {} : changes, cursor: 1, has_more: false };
      given = true;
      return page;
    },
  };
  return { api, sent };
}

async function withTasks(changes: Record<string, ServerRecord[]>) {
  const db = await openTestDb();
  const fake = server(changes);
  await syncOnce(db, fake.api);
  return { db, ...fake, deps: testDeps(NINE_AM) };
}

describe('tasks from the back office', () => {
  it('arrive by sync with their files, in the agency order', async () => {
    const { db } = await withTasks({
      posts: [aTask('p1', { post_by: '2026-07-12', note: 'Tag the marina' })],
      post_files: [aFile('f2', 'p1', { position: 1, content_type: 'video/mp4' }), aFile('f1', 'p1')],
    });

    expect(await getTask(db, 'p1')).toMatchObject({
      caption: 'Caption p1', platforms: ['instagram', 'tiktok'], post_by: '2026-07-12', note: 'Tag the marina', status: 'waiting', photos: 1, videos: 1,
    });
    expect((await taskFiles(db, 'p1')).map((file) => file.id)).toEqual(['f1', 'f2']);
    expect(await waitingTasksCount(db)).toBe(1);
  });

  it('are hidden until sent, and files still uploading or removed are left out', async () => {
    const { db } = await withTasks({
      posts: [aTask('draft', { sent_at: null }), aTask('gone', { deleted_at: NINE_AM }), aTask('p1')],
      post_files: [aFile('ok', 'p1'), aFile('pending', 'p1', { upload_status: 'pending' }), aFile('removed', 'p1', { deleted_at: NINE_AM })],
    });

    expect((await listTasks(db)).map((task) => task.id)).toEqual(['p1']);
    expect((await taskFiles(db, 'p1')).map((file) => file.id)).toEqual(['ok']);
    expect(await getTask(db, 'draft')).toBeNull();
  });

  it('list the soonest deadline first, then the ones already answered', async () => {
    const { db, deps } = await withTasks({
      posts: [aTask('later', { post_by: '2026-07-20' }), aTask('any'), aTask('soon', { post_by: '2026-07-11' }), aTask('done')],
    });
    await answerTask(db, 'done', 'posted', {}, deps.newId(), deps.now());

    expect((await listTasks(db)).map((task) => task.id)).toEqual(['soon', 'later', 'any', 'done']);
  });

  it("send Cody's answer to the server, and the latest answer counts", async () => {
    const { db, deps, api, sent } = await withTasks({ posts: [aTask('p1')] });

    await answerTask(db, 'p1', 'posted', { link: ' https://www.instagram.com/p/abc ' }, 'u1', deps.now());
    expect(await getTask(db, 'p1')).toMatchObject({ status: 'posted', answer_link: 'https://www.instagram.com/p/abc' });
    expect(await waitingTasksCount(db)).toBe(0);

    deps.advance(5);
    await answerTask(db, 'p1', 'waiting', {}, 'u2', deps.now());
    expect((await getTask(db, 'p1'))?.status).toBe('waiting');

    await syncOnce(db, api);
    expect(sent.post_updates.map((row) => [row.id, row.post_id, row.status])).toEqual([['u1', 'p1', 'posted'], ['u2', 'p1', 'waiting']]);
    expect(sent.posts).toBeUndefined();
    expect(await pendingCount(db)).toBe(0);
  });

  it("need a reason when Cody can't post", async () => {
    const { db, deps } = await withTasks({ posts: [aTask('p1')] });

    await expect(answerTask(db, 'p1', 'cant_post', { note: '  ' }, 'u1', deps.now())).rejects.toThrow(MESSAGES.cantDoReasonRequired);
    await answerTask(db, 'p1', 'cant_post', { note: 'Video is blurry' }, 'u1', deps.now());
    expect(await getTask(db, 'p1')).toMatchObject({ status: 'cant_post', answer_note: 'Video is blurry' });
  });

  it('pick up later changes from the back office', async () => {
    const db = await openTestDb();
    await syncOnce(db, server({ posts: [aTask('p1')] }).api);
    await syncOnce(db, server({ posts: [aTask('p1', { caption: 'New words', updated_at: '2026-07-10T14:00:00.000Z' })] }).api);

    expect((await getTask(db, 'p1'))?.caption).toBe('New words');
  });
});

describe("Cody's own tasks", () => {
  const file = (id: string, contentType = 'application/pdf', fileName = 'Lease.pdf') => ({ id, contentType, fileName, sizeBytes: 10, sha256: 'a'.repeat(64) });
  const errand = { title: ' Buy dock lines ', note: 'Two', postBy: '2026-07-12', caption: 'ignored', platforms: ['instagram' as const], files: [file('m1')] };

  it('go to the server with their files, and show right away with no signal', async () => {
    const { db, deps, api, sent } = await withTasks({ task_types: TYPES });
    const [social, type] = await listTaskTypes(db);
    expect([social.name, social.social, type.name]).toEqual(['Social media post', true, 'Errand']);

    const id = await createTask(db, deps, { ...errand, type });
    expect(await getTask(db, id)).toMatchObject({
      title: 'Buy dock lines', type_name: 'Errand', own: true, social: false, caption: '', platforms: [], status: 'waiting', post_by: '2026-07-12', documents: 1,
    });
    expect((await taskFiles(db, id))[0]).toMatchObject({ file_name: 'Lease.pdf', media_id: 'm1' });

    await syncOnce(db, api);
    expect(sent.posts[0]).toMatchObject({ id, origin: 'phone', title: 'Buy dock lines', type_id: 't-errand', platforms: [], sent_at: NINE_AM });
    expect(sent.posts[0]).not.toHaveProperty('created_by');
    expect(sent.media[0]).toMatchObject({ id: 'm1', kind: 'task_file' });
    expect(sent.post_files[0]).toMatchObject({ post_id: id, media_id: 'm1', content_type: 'application/pdf' });
    expect(sent.post_files[0]).not.toHaveProperty('upload_status');
  });

  it('need a title, a type, and somewhere to post for a social type', async () => {
    const { db, deps } = await withTasks({ task_types: TYPES });
    const [social, type] = await listTaskTypes(db);
    await expect(createTask(db, deps, { ...errand, type, title: ' ' })).rejects.toThrow(MESSAGES.taskTitleRequired);
    await expect(createTask(db, deps, { ...errand, type: null })).rejects.toThrow(MESSAGES.taskTypeRequired);
    await expect(createTask(db, deps, { ...errand, type: social, platforms: [] })).rejects.toThrow(MESSAGES.platformRequired);
    expect(await listTasks(db)).toEqual([]);
  });

  it('can be removed with their files, but tasks from the back office cannot', async () => {
    const { db, deps, api, sent } = await withTasks({ task_types: TYPES, posts: [aTask('p1')] });
    const id = await createTask(db, deps, { ...errand, type: (await listTaskTypes(db))[1] });
    expect(await removeOwnTask(db, 'p1', deps.now())).toEqual([]);
    expect(await removeOwnTask(db, id, deps.now())).toEqual(['m1']);
    expect((await listTasks(db)).map((task) => task.id)).toEqual(['p1']);
    await syncOnce(db, api);
    expect([sent.posts, sent.post_files, sent.media].map((rows) => rows.map((row) => row.deleted_at !== null))).toEqual([[true], [true], [true]]);
  });

  it('can use a new type, and the same name is never added twice', async () => {
    const { db, deps, api, sent } = await withTasks({ task_types: TYPES });
    expect((await listTaskTypes(db)).map((type) => type.name)).not.toContain('Old type');
    const added = await addTaskType(db, deps, ' Boat wash ');
    expect(added).toMatchObject({ name: 'Boat wash', social: false });
    expect((await addTaskType(db, deps, 'boat WASH')).id).toBe(added.id);
    await expect(addTaskType(db, deps, ' ')).rejects.toThrow(MESSAGES.taskTypeNameRequired);
    await syncOnce(db, api);
    expect(sent.task_types.map((row) => row.name)).toEqual(['Boat wash']);
  });
});

describe('upgrading from TestFlight build 12', () => {
  it('keeps everything and gains post jobs', async () => {
    const db = createSqlDb(nodeDriver(':memory:'));
    await migrate(db, 7);
    await db.run(
      "INSERT INTO media (id, created_at, updated_at, kind, charter_id, content_type, size_bytes, sha256) VALUES ('old', ?, ?, 'trip_photo', 'c1', 'image/jpeg', 10, ?)",
      [NINE_AM, NINE_AM, 'd'.repeat(64)],
    );

    await migrate(db);

    expect(await db.first("SELECT kind FROM media WHERE id = 'old'")).toEqual({ kind: 'trip_photo' });
    await syncOnce(db, server({ posts: [aTask('p1')] }).api);
    expect(await waitingTasksCount(db)).toBe(1);
  });

  it('fetches everything again from build 13, which skipped task types and titles', async () => {
    const db = createSqlDb(nodeDriver(':memory:'));
    await migrate(db, 8);
    await db.run("INSERT INTO posts (id, created_at, updated_at, caption, sent_at) VALUES ('p1', ?, ?, 'Old', ?)", [NINE_AM, NINE_AM, NINE_AM]);
    await db.run("INSERT INTO meta (key, value) VALUES ('sync_cursor', '42')");

    await migrate(db);

    const cursors: number[] = [];
    const { api } = server({ posts: [aTask('p1')], task_types: TYPES });
    await syncOnce(db, { ...api, pull: (cursor, limit) => { cursors.push(cursor); return api.pull(cursor, limit); } });
    expect(cursors[0]).toBe(0);
    expect(await getTask(db, 'p1')).toMatchObject({ title: 'Task p1', type_name: 'Social media post', social: true, own: false });
  });
});
