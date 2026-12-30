import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeListingUrl } from '../src/lib/safeUrl.js';

test('safeListingUrl passes web addresses', () => {
  assert.equal(safeListingUrl('https://www.kijiji.ca/v/1?a=b'), 'https://www.kijiji.ca/v/1?a=b');
  assert.equal(safeListingUrl(' http://example.org/x '), 'http://example.org/x');
});

test('safeListingUrl refuses everything else', () => {
  for (const bad of ['', null, undefined, 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\nscript:alert(1)',
    ' javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///C:/x', 'blob:https://a.b/c', '/login', '//a.b/c', 'http://[']) {
    assert.equal(safeListingUrl(bad), null, String(bad));
  }
});
