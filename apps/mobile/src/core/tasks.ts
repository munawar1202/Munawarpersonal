/**
 * Tasks for Cody: text and files from the back office, plus the to-dos he makes himself. A task of
 * a social type also has a caption and the apps to post it on.
 *
 * Tasks from the back office are only answered here, never changed. The tables still say "posts"
 * because the first tasks were only social media posts (see the server's `models.Task`).
 */

import { MADE_ON_PHONE, MEDIA_KIND, TASK_STATUS, UPLOAD_STATUS, type Platform, type TaskStatus } from './constants';
import type { SqlDb, SqlTx } from './db';
import type { Deps } from './deps';
import { insertMedia, type PhotoMeta } from './media';
import { MESSAGES } from './messages';
import { insertRecord, removeRecord } from './records';

export type TaskType = { id: string; name: string; social: boolean };

export type Task = {
  id: string;
  title: string;
  type_name: string;
  social: boolean;
  /** Made by Cody on this phone, not sent from the back office. */
  own: boolean;
  caption: string;
  platforms: Platform[];
  post_by: string | null;
  note: string;
  created_by: string | null;
  sent_at: string;
  status: TaskStatus;
  answer_link: string | null;
  answer_note: string | null;
  answer_at: string | null;
  photos: number;
  videos: number;
  documents: number;
};

export type TaskFile = { id: string; position: number; media_id: string | null; file_name: string; content_type: string; size_bytes: number };

/** A file Cody attached, already saved on the phone. */
export type Attachment = PhotoMeta & { fileName: string };

export type NewTask = {
  title: string;
  type: TaskType | null;
  note: string;
  postBy: string | null;
  caption: string;
  platforms: Platform[];
  files: Attachment[];
};

type TaskRow = Omit<Task, 'platforms' | 'status' | 'social' | 'own'> & {
  platforms: string | null;
  status: TaskStatus | null;
  social: number | null;
  origin: string | null;
};

// Files of Cody's own tasks are on this phone already, so they count before they are uploaded.
const READY_FILES = `post_files.deleted_at IS NULL AND (post_files.upload_status = '${UPLOAD_STATUS.uploaded}'
  OR EXISTS (SELECT 1 FROM posts AS own WHERE own.id = post_files.post_id AND own.origin = '${MADE_ON_PHONE}'))`;
const fileCount = (contentType: string) =>
  `(SELECT COUNT(*) FROM post_files WHERE post_files.post_id = posts.id AND ${READY_FILES} AND post_files.content_type LIKE '${contentType}')`;

const SELECT_TASKS = `
  SELECT posts.id, posts.title, posts.origin, posts.caption, posts.platforms, posts.post_by, posts.note, posts.created_by, posts.sent_at,
         task_types.name AS type_name, task_types.social,
         answer.status, answer.link AS answer_link, answer.note AS answer_note, answer.at AS answer_at,
         ${fileCount('image/%')} AS photos, ${fileCount('video/%')} AS videos, ${fileCount('application/%')} AS documents
    FROM posts
    LEFT JOIN task_types ON task_types.id = posts.type_id
    LEFT JOIN post_updates AS answer ON answer.id = (
      SELECT id FROM post_updates WHERE post_id = posts.id AND deleted_at IS NULL ORDER BY at DESC, created_at DESC LIMIT 1
    )
   WHERE posts.deleted_at IS NULL AND posts.sent_at IS NOT NULL`;

function toTask({ origin, ...row }: TaskRow): Task {
  return {
    ...row,
    title: row.title ?? '',
    type_name: row.type_name ?? '',
    social: row.social === 1,
    own: origin === MADE_ON_PHONE,
    platforms: row.platforms ? JSON.parse(row.platforms) : [],
    status: row.status ?? TASK_STATUS.waiting,
  };
}

/** Tasks still to do first (soonest due date on top), then the ones already answered, newest first. */
export async function listTasks(db: SqlTx): Promise<Task[]> {
  const tasks = (await db.all<TaskRow>(SELECT_TASKS)).map(toTask);
  const waiting = tasks
    .filter((task) => task.status === TASK_STATUS.waiting)
    .sort((a, b) => (a.post_by ?? '9999').localeCompare(b.post_by ?? '9999') || a.sent_at.localeCompare(b.sent_at));
  const answered = tasks
    .filter((task) => task.status !== TASK_STATUS.waiting)
    .sort((a, b) => (b.answer_at ?? '').localeCompare(a.answer_at ?? ''));
  return [...waiting, ...answered];
}

export async function getTask(db: SqlTx, id: string): Promise<Task | null> {
  const row = await db.first<TaskRow>(`${SELECT_TASKS} AND posts.id = ?`, [id]);
  return row ? toTask(row) : null;
}

/** The task's files, in the order they were added. */
export function taskFiles(db: SqlTx, taskId: string): Promise<TaskFile[]> {
  return db.all<TaskFile>(
    `SELECT id, position, media_id, file_name, content_type, size_bytes FROM post_files
      WHERE post_id = ? AND ${READY_FILES} ORDER BY position, created_at`,
    [taskId],
  );
}

export async function waitingTasksCount(db: SqlTx): Promise<number> {
  return (await listTasks(db)).filter((task) => task.status === TASK_STATUS.waiting).length;
}

/** Cody's answer on a task. A new answer replaces the last one, so "done" can be undone. */
export async function answerTask(
  db: SqlDb,
  taskId: string,
  status: TaskStatus,
  { link = '', note = '' }: { link?: string; note?: string },
  id: string,
  now: Date,
): Promise<void> {
  if (status === TASK_STATUS.cantDo && !note.trim()) throw new Error(MESSAGES.cantDoReasonRequired);
  await db.transaction((tx) =>
    insertRecord(tx, 'post_updates', id, { post_id: taskId, status, link: link.trim(), note: note.trim(), at: now.toISOString() }, now),
  );
}

/** The types to choose from, without the ones the owner hid. */
export async function listTaskTypes(db: SqlTx): Promise<TaskType[]> {
  const rows = await db.all<{ id: string; name: string; social: number | null }>(
    'SELECT id, name, social FROM task_types WHERE deleted_at IS NULL AND COALESCE(hidden, 0) = 0 ORDER BY created_at, name',
  );
  return rows.map((row) => ({ ...row, social: row.social === 1 }));
}

/** Adds a type, or finds the one that already has this name. */
export async function addTaskType(db: SqlDb, deps: Deps, name: string): Promise<TaskType> {
  const tidy = name.trim();
  if (!tidy) throw new Error(MESSAGES.taskTypeNameRequired);
  const known = (await listTaskTypes(db)).find((type) => type.name.toLowerCase() === tidy.toLowerCase());
  if (known) return known;
  const id = deps.newId();
  await db.transaction((tx) => insertRecord(tx, 'task_types', id, { name: tidy }, deps.now()));
  return { id, name: tidy, social: false };
}

/** Saves a to-do Cody made himself, with its files queued to upload like receipts are. */
export async function createTask(db: SqlDb, deps: Deps, task: NewTask): Promise<string> {
  const { type, files } = task;
  if (!task.title.trim()) throw new Error(MESSAGES.taskTitleRequired);
  if (!type) throw new Error(MESSAGES.taskTypeRequired);
  if (type.social && task.platforms.length === 0) throw new Error(MESSAGES.platformRequired);
  const id = deps.newId();
  const now = deps.now();
  await db.transaction(async (tx) => {
    await insertRecord(tx, 'posts', id, {
      origin: MADE_ON_PHONE,
      title: task.title.trim(),
      type_id: type.id,
      note: task.note.trim(),
      caption: type.social ? task.caption : '',
      platforms: JSON.stringify(type.social ? task.platforms : []),
      post_by: task.postBy,
      sent_at: now.toISOString(),
    }, now);
    for (const [position, file] of files.entries()) {
      await insertMedia(tx, MEDIA_KIND.taskFile, file, now);
      await insertRecord(tx, 'post_files', deps.newId(), {
        post_id: id, position, media_id: file.id, file_name: file.fileName, content_type: file.contentType, size_bytes: file.sizeBytes,
      }, now);
    }
  });
  return id;
}

/** Removes one of Cody's own tasks everywhere. Returns the saved files that are no longer needed. */
export async function removeOwnTask(db: SqlDb, id: string, now: Date): Promise<string[]> {
  if (!(await getTask(db, id))?.own) return [];
  const files = await db.all<{ id: string; media_id: string | null }>('SELECT id, media_id FROM post_files WHERE post_id = ? AND deleted_at IS NULL', [id]);
  const saved = files.flatMap((file) => (file.media_id ? [file.media_id] : []));
  await db.transaction(async (tx) => {
    for (const file of files) await removeRecord(tx, 'post_files', file.id, now);
    for (const mediaId of saved) await removeRecord(tx, 'media', mediaId, now);
    await removeRecord(tx, 'posts', id, now);
  });
  return saved;
}
