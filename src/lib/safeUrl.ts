/* Guard external/user-derived URLs before using them as an href. News links,
 * catalyst links etc. come from third-party feeds — only allow http(s) so a
 * `javascript:` / `data:` scheme can't execute on click. Returns "#" otherwise. */
export function safeLinkHref(url: string | null | undefined): string {
  if (!url) return "#";
  try {
    const p = new URL(url);
    return p.protocol === "https:" || p.protocol === "http:" ? url : "#";
  } catch {
    return "#";
  }
}
