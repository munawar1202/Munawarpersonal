import { HTTP_UNAUTHORIZED, REQUEST_TIMEOUT_MS } from './constants';
import { MESSAGES } from './messages';

export type ServerRecord = { [field: string]: unknown };
export type Changes = { [table: string]: ServerRecord[] };

export type PushResponse = {
  applied: { [table: string]: string[] };
  unchanged: { [table: string]: string[] };
  rejected: { table: string; id: string | null; reason: string }[];
};

export type PullResponse = { changes: Changes; cursor: number; has_more: boolean };

export type SyncApi = {
  push(changes: Changes): Promise<PushResponse>;
  pull(cursor: number, limit: number): Promise<PullResponse>;
};

export type MediaApi = {
  /** A short-lived private link the photo's file can be sent to. */
  uploadUrl(mediaId: string): Promise<{ url: string }>;
  /** Asks the server to re-read the stored file and confirm it matches. Fails if it does not. */
  complete(mediaId: string): Promise<void>;
};

export type PostApi = {
  /** A short-lived link to download one file of a post job. */
  postFileUrl(fileId: string): Promise<{ url: string }>;
};

/** `status` 0 means the server could not be reached at all. */
export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }

  get lockedOut() {
    return this.status === HTTP_UNAUTHORIZED;
  }
}

/** Accepts what a person might type: spaces, a trailing slash, or no "http://". */
export function normalizeServerUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

async function request<T>(fetcher: typeof fetch, url: string, init: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetcher(url, { ...init, signal: controller.signal });
  } catch {
    throw new ApiError(0, controller.signal.aborted ? MESSAGES.timeout : MESSAGES.unreachable);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, typeof body?.detail === 'string' ? body.detail : MESSAGES.genericFailure);
  }
  return response.json() as Promise<T>;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** Trades the user ID and password the owner set up for a token this phone keeps. The password is not stored. */
export function signIn(serverUrl: string, username: string, password: string, deviceName: string, fetcher: typeof fetch = fetch) {
  return request<{ device_id: string; device_token: string }>(fetcher, `${normalizeServerUrl(serverUrl)}/devices/login`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ username: username.trim(), password, device_name: deviceName.trim() }),
  });
}

export function createApi(serverUrl: string, deviceToken: string, fetcher: typeof fetch = fetch): SyncApi & MediaApi & PostApi {
  const base = normalizeServerUrl(serverUrl);
  const auth = { Authorization: `Bearer ${deviceToken}` };
  return {
    push: (changes) =>
      request<PushResponse>(fetcher, `${base}/sync/push`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, ...auth },
        body: JSON.stringify({ changes }),
      }),
    pull: (cursor, limit) => request<PullResponse>(fetcher, `${base}/sync/pull?cursor=${cursor}&limit=${limit}`, { headers: auth }),
    uploadUrl: (mediaId) => request<{ url: string }>(fetcher, `${base}/media/${mediaId}/upload-url`, { method: 'POST', headers: auth }),
    complete: async (mediaId) => {
      await request<unknown>(fetcher, `${base}/media/${mediaId}/complete`, { method: 'POST', headers: auth });
    },
    postFileUrl: (fileId) => request<{ url: string }>(fetcher, `${base}/post-files/${fileId}/download-url`, { method: 'POST', headers: auth }),
  };
}
