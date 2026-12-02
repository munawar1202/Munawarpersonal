import { describe, expect, it } from 'vitest';

import { ApiError, createApi, signIn } from '@/core/api';

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { fetcher: fetcher as typeof fetch, calls };
}

describe('talking to the server', () => {
  it('signing in trades the user ID and password for a device token', async () => {
    const { fetcher, calls } = fakeFetch(200, { device_id: 'd1', device_token: 'ccd_secret' });

    const result = await signIn('http://192.168.1.20:8060/', ' cody ', ' pass word ', "Cody's iPhone", fetcher);

    expect(result.device_token).toBe('ccd_secret');
    expect(calls[0].url).toBe('http://192.168.1.20:8060/devices/login');
    // Spaces around the user ID are tidied; a password is sent exactly as typed.
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ username: 'cody', password: ' pass word ', device_name: "Cody's iPhone" });
  });

  it('a wrong user ID or password surfaces the server\'s own explanation', async () => {
    const { fetcher } = fakeFetch(401, { detail: 'That user ID or password is not right.' });

    await expect(signIn('http://x', 'cody', 'nope', 'Phone', fetcher)).rejects.toThrow('user ID or password is not right');
  });

  it('every sync call carries the device token', async () => {
    const { fetcher, calls } = fakeFetch(200, { changes: {}, cursor: 0, has_more: false });
    const api = createApi('http://x', 'ccd_secret', fetcher);

    await api.pull(12, 500);

    expect(calls[0].url).toBe('http://x/sync/pull?cursor=12&limit=500');
    expect(new Headers(calls[0].init.headers).get('Authorization')).toBe('Bearer ccd_secret');
  });

  it('a locked-out phone gets a recognizable error', async () => {
    const { fetcher } = fakeFetch(401, { detail: 'Not authorized' });
    const api = createApi('http://x', 'ccd_revoked', fetcher);

    await expect(api.push({})).rejects.toMatchObject({ status: 401 });
    await expect(api.push({})).rejects.toBeInstanceOf(ApiError);
  });
});
