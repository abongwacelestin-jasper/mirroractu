/**
 * Links that come from outside the code (an editor's source link, an outlet's address from a
 * news index) are only ever http(s). React 18 renders a "javascript:" href as given, and a click
 * would run it on our site.
 */
export const safeHref = (u: unknown): string | undefined => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : undefined)
