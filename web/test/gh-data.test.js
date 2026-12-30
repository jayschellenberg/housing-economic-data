// Path rules for the /gh-data edge proxy (api/gh-data.js). An encoded '..'
// once let it serve any public GitHub file from this domain; these cases keep
// that closed. fetch is stubbed, so nothing here touches the network.

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import handler from '../../api/gh-data.js';
import { shardUrl, SHARDS_REVISION } from '../src/shards.js';

const REPO = 'housing-economic-shards';
const SHA = SHARDS_REVISION;
const BASE = `/gh-data/${REPO}/${SHA}`;

const BAD = {
  'plain parent folder': `${BASE}/../../../octocat/x/main/a.json`,
  'encoded parent folder': `${BASE}/%2e%2e/%2e%2e/%2e%2e/octocat/x/main/a.json`,
  'upper-case encoding': `${BASE}/%2E%2E/a.json`,
  'half-encoded': `${BASE}/.%2e/a.json`,
  'double-encoded': `${BASE}/%252e%252e/a.json`,
  'encoded slash': `${BASE}/data%2fa.json`,
  'backslash': `${BASE}/..\\..\\a.json`,
  'single dot': `${BASE}/./a.json`,
  'empty segment': `${BASE}/data//a.json`,
  'dotfile': `${BASE}/.github/a.json`,
  'query string': `${BASE}/a.json?x=.json`,
  'fragment': `${BASE}/a.json#x.json`,
  'line break': `${BASE}/a.json\n`,
  'html': `${BASE}/a.html`,
  'svg': `${BASE}/a.svg`,
  'no extension': `${BASE}/README`,
  'inherited object key as extension': `${BASE}/a.constructor`,
  'short commit': `/gh-data/${REPO}/${SHA.slice(0, 7)}/a.json`,
  'branch name': `/gh-data/${REPO}/main/a.json`,
  'other repo': `/gh-data/some-other-repo/${SHA}/a.json`,
};

const realFetch = globalThis.fetch;
let calls = [];
let reply = () => new Response('{}', { status: 200 });
globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return reply(); };

beforeEach(() => { calls = []; reply = () => new Response('{}', { status: 200 }); });
afterAll(() => { globalThis.fetch = realFetch; });

const viaParam = (p) => handler(new Request(`https://site.test/api/gh-data?p=${encodeURIComponent(p)}`));

describe('gh-data proxy', () => {
  it.each(Object.entries(BAD))('refuses %s without calling GitHub', async (_name, p) => {
    const res = await viaParam(p);
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(calls).toHaveLength(0);
  });

  it('refuses the exact form that worked on the live site', async () => {
    const res = await handler(new Request(
      `https://site.test/api/gh-data?p=${BASE}/%252e%252e/%252e%252e/%252e%252e/octocat/x/main/a.json`,
    ));
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it.each([shardUrl('series', 'a_b-c.1'), shardUrl('starts', 'x')])('still serves %s', async (p) => {
    for (const res of [await viaParam(p), await handler(new Request(`https://site.test${p}`))]) {
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/json');
      expect(res.headers.get('cache-control')).toMatch(/immutable/);
    }
    const { url, init } = calls.at(-1);
    expect(url).toBe(`https://raw.githubusercontent.com/jayschellenberg/${p.slice('/gh-data/'.length)}`);
    expect(new URL(url).href).toBe(url);
    expect(init.redirect).toBe('manual');
  });

  // GitHub serves commits from strangers' forks under the parent repo's address.
  it('sends any other commit to the pinned one without calling GitHub', async () => {
    const res = await viaParam(`/gh-data/${REPO}/${'a'.repeat(40)}/data/series/x.json`);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(shardUrl('series', 'x'));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(calls).toHaveLength(0);
    expect((await viaParam(res.headers.get('location'))).status).toBe(200);
  });

  it.each([[302, 502], [404, 404], [429, 429]])('upstream %i becomes an uncached %i', async (upstream, expected) => {
    reply = () => new Response(null, { status: upstream, headers: { location: 'https://example.com/' } });
    const res = await viaParam(`${BASE}/a.json`);
    expect(res.status).toBe(expected);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('location')).toBeNull();
  });
});
