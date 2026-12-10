/**
 * The sign-in link (/account/verify?t=<token>, or with a language in front) carries a live token.
 * Imported first by main.tsx, this takes it out of the address bar before anything else runs: no
 * analytics, translation or advertising script, no language redirect and no outbound link ever
 * sees it in location.href or a Referer. The verify page then asks for it here.
 */
let pending: string | null = null

try {
  if (/^(\/[A-Za-z-]{2,12})?\/account\/verify\/?$/.test(location.pathname)) {
    const url = new URL(location.href)
    const t = url.searchParams.get('t')
    if (t) {
      pending = t
      url.searchParams.delete('t')
      history.replaceState(history.state, '', url.pathname + url.search + url.hash)
    }
  }
} catch {
  /* no history API: the verify page still reads the address itself */
}

/** The token taken from the address at start-up, once. */
export function takeSignInToken(): string | null {
  const t = pending
  pending = null
  return t
}
