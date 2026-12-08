import { describe, expect, it } from 'vitest';

import type { ServerRecord, SyncApi } from '@/core/api';
import { createSqlDb } from '@/core/db';
import { MESSAGES } from '@/core/messages';
import { pendingCount } from '@/core/outbox';
import { answerPost, getPost, listPosts, postFiles, waitingPostsCount } from '@/core/posts';
import { migrate } from '@/core/schema';
import { syncOnce } from '@/core/sync';

import { nodeDriver, openTestDb, testDeps } from './helpers';

const NINE_AM = '2026-07-10T13:00:00.000Z';
const stamp = (at = NINE_AM) => ({ created_at: at, updated_at: at, deleted_at: null });

function aPost(id: string, fields: ServerRecord = {}): ServerRecord {
  return {
    id, ...stamp(), caption: `Caption ${id}`, platforms: ['instagram', 'tiktok'], post_by: null, note: '',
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

async function withPosts(changes: Record<string, ServerRecord[]>) {
  const db = await openTestDb();
  const fake = server(changes);
  await syncOnce(db, fake.api);
  return { db, ...fake, deps: testDeps(NINE_AM) };
}

describe('post jobs', () => {
  it('arrive by sync with their files, in the agency order', async () => {
    const { db } = await withPosts({
      posts: [aPost('p1', { post_by: '2026-07-12', note: 'Tag the marina' })],
      post_files: [aFile('f2', 'p1', { position: 1, content_type: 'video/mp4' }), aFile('f1', 'p1')],
    });

    const post = await getPost(db, 'p1');
    expect(post).toMatchObject({
      caption: 'Caption p1', platforms: ['instagram', 'tiktok'], post_by: '2026-07-12', note: 'Tag the marina', status: 'waiting', photos: 1, videos: 1,
    });
    expect((await postFiles(db, 'p1')).map((file) => file.id)).toEqual(['f1', 'f2']);
    expect(await waitingPostsCount(db)).toBe(1);
  });

  it('are hidden until sent, and files still uploading or removed are left out', async () => {
    const { db } = await withPosts({
      posts: [aPost('draft', { sent_at: null }), aPost('gone', { deleted_at: NINE_AM }), aPost('p1')],
      post_files: [aFile('ok', 'p1'), aFile('pending', 'p1', { upload_status: 'pending' }), aFile('removed', 'p1', { deleted_at: NINE_AM })],
    });

    expect((await listPosts(db)).map((post) => post.id)).toEqual(['p1']);
    expect((await postFiles(db, 'p1')).map((file) => file.id)).toEqual(['ok']);
    expect(await getPost(db, 'draft')).toBeNull();
  });

  it('list the soonest deadline first, then the ones already answered', async () => {
    const { db, deps } = await withPosts({
      posts: [aPost('later', { post_by: '2026-07-20' }), aPost('any'), aPost('soon', { post_by: '2026-07-11' }), aPost('done')],
    });
    await answerPost(db, 'done', 'posted', {}, deps.newId(), deps.now());

    expect((await listPosts(db)).map((post) => post.id)).toEqual(['soon', 'later', 'any', 'done']);
  });

  it("send Cody's answer to the server, and the latest answer counts", async () => {
    const { db, deps, api, sent } = await withPosts({ posts: [aPost('p1')] });

    await answerPost(db, 'p1', 'posted', { link: ' https://www.instagram.com/p/abc ' }, 'u1', deps.now());
    expect(await getPost(db, 'p1')).toMatchObject({ status: 'posted', answer_link: 'https://www.instagram.com/p/abc' });
    expect(await waitingPostsCount(db)).toBe(0);

    deps.advance(5);
    await answerPost(db, 'p1', 'waiting', {}, 'u2', deps.now());
    expect((await getPost(db, 'p1'))?.status).toBe('waiting');

    await syncOnce(db, api);
    expect(sent.post_updates.map((row) => [row.id, row.post_id, row.status])).toEqual([['u1', 'p1', 'posted'], ['u2', 'p1', 'waiting']]);
    expect(sent.posts).toBeUndefined();
    expect(await pendingCount(db)).toBe(0);
  });

  it("need a reason when Cody can't post", async () => {
    const { db, deps } = await withPosts({ posts: [aPost('p1')] });

    await expect(answerPost(db, 'p1', 'cant_post', { note: '  ' }, 'u1', deps.now())).rejects.toThrow(MESSAGES.cantPostReasonRequired);
    await answerPost(db, 'p1', 'cant_post', { note: 'Video is blurry' }, 'u1', deps.now());
    expect(await getPost(db, 'p1')).toMatchObject({ status: 'cant_post', answer_note: 'Video is blurry' });
  });

  it('pick up later changes from the back office', async () => {
    const db = await openTestDb();
    await syncOnce(db, server({ posts: [aPost('p1')] }).api);
    await syncOnce(db, server({ posts: [aPost('p1', { caption: 'New words', updated_at: '2026-07-10T14:00:00.000Z' })] }).api);

    expect((await getPost(db, 'p1'))?.caption).toBe('New words');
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
    await syncOnce(db, server({ posts: [aPost('p1')] }).api);
    expect(await waitingPostsCount(db)).toBe(1);
  });
});
