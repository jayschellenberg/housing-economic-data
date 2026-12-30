// Listing URLs come from a CSV in the shared folder, so they are checked
// before they become a link. Only absolute http(s) addresses pass; anything
// else (javascript:, data:, relative paths, junk) returns null and the
// caller shows no link.
export function safeListingUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(String(raw).trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
