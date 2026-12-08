/**
 * Post jobs: photos, videos and a caption sent from the back office for Cody to post on social media.
 * The phone receives the jobs and their files by sync and only ever sends back Cody's answers.
 */

import { POST_STATUS, UPLOAD_STATUS, type Platform, type PostStatus } from './constants';
import type { SqlDb, SqlTx } from './db';
import { MESSAGES } from './messages';
import { insertRecord } from './records';

export type Post = {
  id: string;
  caption: string;
  platforms: Platform[];
  post_by: string | null;
  note: string;
  created_by: string;
  sent_at: string;
  status: PostStatus;
  answer_link: string | null;
  answer_note: string | null;
  answer_at: string | null;
  photos: number;
  videos: number;
};

export type PostFile = { id: string; position: number; file_name: string; content_type: string; size_bytes: number };

type PostRow = Omit<Post, 'platforms' | 'status'> & { platforms: string | null; status: PostStatus | null };

const READY_FILES = `post_files.deleted_at IS NULL AND post_files.upload_status = '${UPLOAD_STATUS.uploaded}'`;

const SELECT_POSTS = `
  SELECT posts.id, posts.caption, posts.platforms, posts.post_by, posts.note, posts.created_by, posts.sent_at,
         answer.status, answer.link AS answer_link, answer.note AS answer_note, answer.at AS answer_at,
         (SELECT COUNT(*) FROM post_files WHERE post_files.post_id = posts.id AND ${READY_FILES}
            AND post_files.content_type NOT LIKE 'video/%') AS photos,
         (SELECT COUNT(*) FROM post_files WHERE post_files.post_id = posts.id AND ${READY_FILES}
            AND post_files.content_type LIKE 'video/%') AS videos
    FROM posts
    LEFT JOIN post_updates AS answer ON answer.id = (
      SELECT id FROM post_updates WHERE post_id = posts.id AND deleted_at IS NULL ORDER BY at DESC, created_at DESC LIMIT 1
    )
   WHERE posts.deleted_at IS NULL AND posts.sent_at IS NOT NULL`;

function toPost(row: PostRow): Post {
  return { ...row, platforms: row.platforms ? JSON.parse(row.platforms) : [], status: row.status ?? POST_STATUS.waiting };
}

/** Jobs still to post first (soonest "post by" date on top), then the ones already answered, newest first. */
export async function listPosts(db: SqlTx): Promise<Post[]> {
  const rows = await db.all<PostRow>(SELECT_POSTS);
  const posts = rows.map(toPost);
  const waiting = posts
    .filter((post) => post.status === POST_STATUS.waiting)
    .sort((a, b) => (a.post_by ?? '9999').localeCompare(b.post_by ?? '9999') || a.sent_at.localeCompare(b.sent_at));
  const answered = posts
    .filter((post) => post.status !== POST_STATUS.waiting)
    .sort((a, b) => (b.answer_at ?? '').localeCompare(a.answer_at ?? ''));
  return [...waiting, ...answered];
}

export async function getPost(db: SqlTx, id: string): Promise<Post | null> {
  const row = await db.first<PostRow>(`${SELECT_POSTS} AND posts.id = ?`, [id]);
  return row ? toPost(row) : null;
}

/** The files Cody saves to Photos, in the order the agency put them. */
export function postFiles(db: SqlTx, postId: string): Promise<PostFile[]> {
  return db.all<PostFile>(
    `SELECT id, position, file_name, content_type, size_bytes FROM post_files
      WHERE post_id = ? AND ${READY_FILES} ORDER BY position, created_at`,
    [postId],
  );
}

export async function waitingPostsCount(db: SqlTx): Promise<number> {
  return (await listPosts(db)).filter((post) => post.status === POST_STATUS.waiting).length;
}

/** Cody's answer on a job. A new answer replaces the last one, so "posted" can be undone. */
export async function answerPost(
  db: SqlDb,
  postId: string,
  status: PostStatus,
  { link = '', note = '' }: { link?: string; note?: string },
  id: string,
  now: Date,
): Promise<void> {
  if (status === POST_STATUS.cantPost && !note.trim()) throw new Error(MESSAGES.cantPostReasonRequired);
  await db.transaction((tx) =>
    insertRecord(tx, 'post_updates', id, { post_id: postId, status, link: link.trim(), note: note.trim(), at: now.toISOString() }, now),
  );
}
