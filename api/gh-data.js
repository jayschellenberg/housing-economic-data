// Vercel Edge Function — same-origin proxy for the shard data repo
// (housing-economic-shards), upstreaming to raw.githubusercontent.com.
//
// Why the shards live in another repo at all: Vercel stores the full build
// output of every retained deployment separately, with no de-duplication
// between deployments (measured 2026-09-07: 36.14 GB across the team against a
// 10 GB tier). The 401 MB of series/ + starts/ shards were committed here and
// copied into dist/ on every build, so each deployment cost ~425 MB while a
// typical commit changed one or two shards. They now live in the data repo and
// the app's build output is ~25 MB.
//
// Why a proxy rather than fetching raw.githubusercontent directly:
// raw.githubusercontent serves per-file with no repo-size limit, but it
// rate-limits per client IP. An office behind one NAT flipping through
// geographies fires a shard fetch each time, and the loaders treat a failed
// fetch as "no data for this geography" — a 429 would show up as a blank chart
// rather than an error. Routing through this function puts Vercel's edge cache
// between users and GitHub: every URL embeds an immutable commit SHA, so each
// file is fetched from GitHub roughly once per edge region per pin and served
// from cache after that. GitHub only ever sees Vercel egress.
//
// This mirrors api/gh-data.js in manitoba-opendata-parcelsearch; keep the two
// in step if either is fixed.
//
// Path contract (see the vercel.json rewrite):
//   /gh-data/<repo>/<sha>/<path...>
// The rewrite also passes the original path as ?p= so the function works
// whether the platform hands it the original or the rewritten URL.
//
// Failures are returned with `no-store` so a transient upstream 429 or 5xx
// cannot get pinned into the edge cache for a year.

import { SHARDS_REVISION } from '../web/src/shards.js';

export const config = {
  runtime: 'edge',
};

const OWNER = 'jayschellenberg';
// Only the commit the app itself is pinned to is ever fetched, read from the
// app's own source so a repin moves both at once and nothing here needs
// editing. Repo name + any SHA is not enough: GitHub also serves commits from
// strangers' forks under the parent repo's address. A request for another
// commit (a tab left open across a repin, an old bookmark) is redirected to
// the same file at the current one.
const PINS = { 'housing-economic-shards': SHARDS_REVISION };

const PATH_RE = /^\/?gh-data\/([^/]+)\/([0-9a-f]{40})\/(.+)$/;

// Allow-list, not a block-list. The old check looked for a literal '..', but
// fetch() also treats '%2e%2e' as a parent folder, so an encoded path climbed
// out of OWNER/repo and served any public GitHub file from this domain. Every
// segment must be a plain name: no '%', no leading dot, no '?', '#' or '\'.
const SEGMENT_RE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

// Also the list of file types this proxy will serve. Keep it to inert data:
// no html, svg or js.
const CONTENT_TYPES = {
  json: 'application/json',
  geojson: 'application/geo+json',
  csv: 'text/csv',
};

export default async function handler(request) {
  const url = new URL(request.url);
  // Prefer the ?p= the rewrite injects; fall back to the pathname for direct
  // hits on /gh-data/... (platform rewrite semantics differ on whether a
  // function sees the original or the destination URL).
  const raw = url.searchParams.get('p') || url.pathname;
  const m = PATH_RE.exec(raw.startsWith('/') ? raw : `/${raw}`);
  if (!m || !Object.hasOwn(PINS, m[1])
    || !m[3].split('/').every((segment) => SEGMENT_RE.test(segment))) {
    return fail(400, 'Bad gh-data path');
  }
  const [, repo, sha, path] = m;
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (!Object.hasOwn(CONTENT_TYPES, ext)) {
    return fail(400, 'Unsupported gh-data file type');
  }

  if (sha !== PINS[repo]) {
    return new Response(null, {
      status: 307,
      headers: {
        Location: `/gh-data/${repo}/${PINS[repo]}/${path}`,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    });
  }

  let upstream;
  try {
    upstream = await fetch(
      `https://raw.githubusercontent.com/${OWNER}/${repo}/${sha}/${path}`,
      // Never follow a redirect to some other address; it fails below.
      { redirect: 'manual' },
    );
  } catch (err) {
    return fail(502, `Upstream fetch failed: ${err.message}`);
  }
  if (!upstream.ok || !upstream.body) {
    return fail(upstream.status >= 400 ? upstream.status : 502,
      `Upstream returned ${upstream.status} ${upstream.statusText}`);
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': CONTENT_TYPES[ext],
      'Access-Control-Allow-Origin': '*',
      // The SHA in the URL makes the content immutable: cache hard, both at the
      // edge (s-maxage) and in the browser. A repin changes every URL, so
      // nothing ever needs purging.
      'Cache-Control': 'public, max-age=86400, s-maxage=31536000, immutable',
    },
  });
}

function fail(status, message) {
  return new Response(message, {
    status,
    headers: {
      'Content-Type': 'text/plain',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  });
}
