// The page behind "Open in tab". A blob: URL shares the dashboard's own
// origin and address, so the archived HTML must not be that page itself:
// it sits in a sandboxed frame (no scripts, forms, popups or same-origin
// access), under a notice saying what it is.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

export function evidenceTabHtml({ html, name }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Archived page: ${esc(name)}</title>
<style>html,body{height:100%;margin:0}body{display:flex;flex-direction:column;font:14px system-ui,sans-serif}
p{margin:0;padding:8px 12px;background:#fff4ce;border-bottom:1px solid #d9c27a}iframe{flex:1;border:0;width:100%}</style>
</head><body><p>Archived copy of a listing page. Do not enter passwords or personal details here. To print the whole page, use Download in the viewer and print the saved file.</p>
<iframe sandbox="" referrerpolicy="no-referrer" title="Archived listing page" srcdoc="${esc(html)}"></iframe></body></html>`;
}
