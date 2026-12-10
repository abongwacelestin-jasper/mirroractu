/**
 * IndexNow: tells Bing (and Yandex, Seznam, Naver, which share it) that a story's address has
 * changed, so it is crawled within minutes instead of at the next sitemap read. Google does not
 * take IndexNow; it reads the sitemaps. Off unless INDEXNOW_KEY is set; the key file is served at
 * /<key>.txt (routes/public.ts, deploy/nginx.site.conf.template). Never waits, never throws.
 */
import { config } from './config'
import { siteUrl } from './mail/send'

const ENDPOINT = 'https://api.indexnow.org/indexnow'

/** The request body for some story slugs (exported for the check). */
export function indexNowBody(slugs: string[], site = siteUrl(), key = config.seo.indexNowKey) {
  const host = new URL(site).host
  const urlList = [...new Set(slugs.filter(Boolean).map((s) => `${site}/story/${encodeURIComponent(s)}`))].slice(0, 10000)
  return { host, key, keyLocation: `${site}/${key}.txt`, urlList: [...urlList, `${site}/`] }
}

export function notifyStories(slugs: string[]) {
  const key = config.seo.indexNowKey
  if (!key || !config.production || !slugs.length) return
  const body = indexNowBody(slugs)
  fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
    .then((res) => {
      if (res.status >= 400) console.warn(`IndexNow answered ${res.status} for ${body.urlList.length} addresses`)
    })
    .catch((err) => console.warn('IndexNow request failed:', err?.message ?? err))
}
