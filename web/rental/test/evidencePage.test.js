import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceTabHtml } from '../src/lib/evidencePage.js';

test('the archived page stays inside a sandboxed frame', () => {
  const html = '<p title="a">x & y</p>"></iframe><form action="https://bad.invalid"><input type=password></form><script>1</script>';
  const out = evidenceTabHtml({ html, name: '</title><script>2</script>' });
  assert.equal(out.match(/<iframe/g).length, 1);
  assert.match(out, /<iframe sandbox=""/);
  assert.doesNotMatch(out, /<form|<script|<input/);
  assert.equal(out.match(/<\/iframe>/g).length, 1);
  // Decodes back to exactly the bytes that were archived.
  const srcdoc = out.match(/srcdoc="([^"]*)"/)[1];
  const back = srcdoc.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  assert.equal(back, html);
});
