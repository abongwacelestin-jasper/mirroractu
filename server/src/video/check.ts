/**
 * A check of the Video desk: the list of broadcasters, the parsers (against answers shaped as the
 * YouTube Data API documents them), what is left out, the addresses built for the player, and
 * what an edition is shown.
 *
 *   cd server && npx tsx src/video/check.ts
 *       No network, no database.
 *
 *   CHECK_DATABASE_URL=postgres://… npx tsx src/video/check.ts
 *       Also against a THROWAWAY database (every migration is applied, rows are written): a pass of
 *       the engine against answers of its own, the daily budget, a failing broadcaster keeping its
 *       last good videos, and the thirty-day erasure. Never point it at a real database.
 *
 *   YOUTUBE_API_KEY=… npx tsx src/video/check.ts live
 *       Also asks the real API about three broadcasters (5 units): for a machine that has a key.
 */
import assert from 'node:assert/strict'

const live = process.argv.includes('live')
const realKey = (process.env.YOUTUBE_API_KEY ?? '').trim()
const dbUrl = process.env.CHECK_DATABASE_URL
if (dbUrl) process.env.DATABASE_URL = dbUrl
process.env.REDIS_URL = ''
// The engine is "on" for the check; no request is made with this key.
process.env.YOUTUBE_API_KEY = 'check-key-not-real'
process.env.VIDEO = 'on'
process.env.VIDEO_DAILY_QUOTA = '1000'
process.env.VIDEO_REFRESH_MINUTES = '30'
process.env.VIDEO_PER_CHANNEL = '10'

const A = await import('../../../src/live/videoApi')
const C = await import('./channels')
const Y = await import('./youtube')
const S = await import('./settings')
const { COUNTRIES } = await import('../../../src/data/geo')

/* ---------- Ids and the addresses made from them ---------- */

assert.equal(A.isVideoId('dQw4w9WgXcQ'), true)
for (const bad of ['', 'dQw4w9WgXc', 'dQw4w9WgXcQQ', 'dQw4w9WgXc?', 'dQw4w9 WgXcQ', '../../../etc', 'dQw4w9WgXc"', '<script>abc', null, undefined, 42, ['dQw4w9WgXcQ']]) assert.equal(A.isVideoId(bad), false, String(bad))
assert.equal(A.embedUrl('dQw4w9WgXcQ'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0')
assert.equal(A.embedUrl('dQw4w9WgXcQ', { autoplay: true, lang: 'fr' }), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0&autoplay=1&hl=fr')
assert.equal(A.embedUrl('dQw4w9WgXcQ', { lang: 'fr&autoplay=1' }), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0', 'a language that is not a language code is not sent')
assert.equal(A.embedUrl('x" onload="alert(1)'), null)
assert.equal(A.embedUrl('dQw4w9WgXcQ?autoplay=1'), null)
assert.equal(A.watchUrl('dQw4w9WgXcQ'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
assert.equal(A.watchUrl('javascript:alert(1)'), null)
assert.equal(A.channelUrl('UC16niRr50-MSBwiO3YDb3RA'), 'https://www.youtube.com/channel/UC16niRr50-MSBwiO3YDb3RA')
assert.equal(A.channelUrl('UC16niRr50'), null)
assert.equal(A.durationSeconds('PT4M13S'), 253)
assert.equal(A.durationSeconds('PT1H2M3S'), 3723)
assert.equal(A.durationSeconds('PT45S'), 45)
assert.equal(A.durationSeconds('P1DT1S'), 86401)
for (const none of ['P0D', 'PT0S', '', 'PT', '4:13', 'PT-5S', null, 253]) assert.equal(A.durationSeconds(none), null, String(none))
assert.equal(A.clock(253), '4:13')
assert.equal(A.clock(3723), '1:02:03')
assert.equal(A.clock(59), '0:59')

/* ---------- The desks a video is filed under on the Watch feed (a guess from its title's words) ---------- */

for (const [title, broadcaster, desks] of [
  ['AFCON final: Senegal beat Egypt on penalties', 'BBC News', ['africa', 'sport']],
  ['Premier League: Arsenal v Chelsea', 'Sky News', ['sport']],
  ['Inflation falls as central bank holds rates', 'Reuters', ['business']],
  ['OpenAI unveils new ChatGPT model', 'DW News', ['tech']],
  ['Floods in Kenya displace thousands', 'Al Jazeera English', ['africa', 'climate']],
  ['Cholera vaccine campaign begins', 'Associated Press', ['health']],
  ['Cannes film festival opens', 'France 24 English', ['culture']],
  // French, with accented words inside and at the end of a word that a plain letter closes.
  ['Sénégal : le chômage des jeunes inquiète', 'France 24', ['africa', 'business']],
  ['Inondations : la météo reste menaçante', 'franceinfo', ['climate']],
  ['Ligue des champions : le PSG en finale', 'RFI', ['sport']],
  // None of the words: general news, "africa" for an African place or broadcaster, otherwise "world".
  ['President addresses the nation', 'BBC News', ['world']],
  ['President addresses the nation', 'Citizen TV Kenya', ['africa']],
  ['President addresses the nation', 'eNCA', ['africa']],
  ['Mali junta expels envoy', 'Reuters', ['africa']],
  // An African broadcaster's video keeps its other desks, after "africa".
  ['Tariffs: what they mean for exports', 'Africanews', ['africa', 'business']],
  // Several desks, in the list's order.
  ['Olympic budget doubles', 'BBC News', ['sport', 'business']],
  // Words inside other words are not counted.
  ['Sportswear giant said to be aiming higher', 'BBC News', ['world']],
  ['Whoever wins, the artful dealmaker stays', 'BBC News', ['world']],
] as const) assert.deepEqual(A.videoDesks(title, broadcaster), desks, `${title} (${broadcaster})`)
// Never empty, and only desks the site has (the ids of CATEGORIES in src/data/index.ts).
const DESKS = ['world', 'africa', 'business', 'tech', 'climate', 'health', 'culture', 'sport']
for (const title of ['', '   ', '12345', '🔴 LIVE', 'عاجل', 'Tagesschau in 100 Sekunden']) {
  const desks = A.videoDesks(title, 'tagesschau')
  assert.deepEqual(desks, ['world'], title)
}
for (const c of C.CHANNELS) for (const d of A.videoDesks('Markets, football, AI, floods, hospitals and film in Nairobi', c.name)) assert.ok(DESKS.includes(d), `${d} is not a desk`)

/* ---------- The list of broadcasters ---------- */

assert.deepEqual(C.listProblems(), [])
// A pass reads at most 100 channels that are due, fifty to a channels.list request (engine.ts).
assert.ok(C.CHANNELS.length >= 20 && C.CHANNELS.length <= 100, 'one pass covers the whole list')
// Sport's own channels are never part of an edition's news desk, and every edition has them.
for (const code of ['INT', 'RW', 'CM', 'KE', 'FR', 'US']) {
  assert.ok(C.channelsFor(code).every((c) => c.desk !== 'sport'), `${code}: a sport channel on the news desk`)
  assert.ok(C.sportChannelsFor(code).length >= 20 && C.sportChannelsFor(code).every((c) => c.desk === 'sport'), `${code}: the sport channels`)
}
assert.ok(C.sportChannelsFor('CM')[0].lang === 'fr' && C.sportChannelsFor('KE').every((c) => c.lang !== 'fr'), 'French sport channels only where the edition reads French')
assert.ok(C.CHANNELS.every((c) => (c.desk === 'sport') === c.in.some((g) => g === 'sport' || g === 'sport-fr')), 'a sport channel is in a sport group, and only a sport channel')
const groups = new Set(['world', 'africa', 'fr', 'ar', 'sw', 'sport', 'sport-fr', 'INT', ...COUNTRIES.map((c) => c.code)])
for (const c of C.CHANNELS) {
  for (const g of c.in) assert.ok(groups.has(g), `${c.name}: "${g}" is not an edition or a group`)
  assert.match(c.handle, /^@[\w.-]{3,30}$/, c.name)
  assert.match(c.lang, /^[a-z]{2}$/, c.name)
}
// Every edition has broadcasters, the international ones among them, its own first.
for (const code of ['INT', ...COUNTRIES.map((c) => c.code)]) {
  const list = C.channelsFor(code)
  assert.ok(list.length >= 6, code)
  assert.ok(list.some((c) => c.name === 'BBC News') && list.some((c) => c.name === 'Reuters'), code)
  assert.equal(new Set(list.map((c) => c.id)).size, list.length, code)
}
assert.equal(C.channelsFor('KE')[0].name, 'Citizen TV Kenya')
assert.equal(C.channelsFor('NG')[0].name, 'Channels Television')
assert.equal(C.channelsFor('ZA')[0].name, 'SABC News')
assert.ok(C.channelsFor('RW').some((c) => c.name === 'BBC News Africa') && C.channelsFor('RW').some((c) => c.lang === 'fr') && C.channelsFor('RW').some((c) => c.lang === 'sw'))
assert.ok(C.channelsFor('SN').some((c) => c.name === 'RFI') && !C.channelsFor('SN').some((c) => c.lang === 'ar'))
assert.ok(C.channelsFor('EG').some((c) => c.lang === 'ar') && !C.channelsFor('EG').some((c) => c.lang === 'fr'))
assert.ok(!C.channelsFor('GB').some((c) => c.name === 'BBC News Africa'), 'the pan-African broadcasters are for African editions')
assert.ok(C.channelsFor('INT').some((c) => c.name === 'Africanews'))
assert.deepEqual(C.channelsFor('zz').map((c) => c.id), C.channelsFor('INT').map((c) => c.id), 'an unknown country is the international edition')
assert.deepEqual(C.channelsFor('ke').map((c) => c.id), C.channelsFor('KE').map((c) => c.id))

/* ---------- The parsers, against the documented shapes ---------- */

// channels.list?part=snippet,contentDetails
const channelsBody = {
  kind: 'youtube#channelListResponse',
  pageInfo: { totalResults: 2, resultsPerPage: 50 },
  items: [
    {
      kind: 'youtube#channel', id: 'UC16niRr50-MSBwiO3YDb3RA',
      snippet: { title: 'BBC News', description: 'not kept', customUrl: '@bbcnews', publishedAt: '2006-04-08T07:19:39Z', thumbnails: { default: { url: 'https://yt3.ggpht.com/a=s88-c-k', width: 88, height: 88 }, medium: { url: 'https://yt3.ggpht.com/a=s240-c-k', width: 240, height: 240 } } },
      contentDetails: { relatedPlaylists: { likes: '', uploads: 'UU16niRr50-MSBwiO3YDb3RA' } },
    },
    { kind: 'youtube#channel', id: 'UCNye-wNBqNL5ZzHSJj3l8Bg', snippet: { title: ' Al  Jazeera English ', thumbnails: { default: { url: 'https://evil.example/a.jpg' } } }, contentDetails: { relatedPlaylists: { uploads: 'UUNye-wNBqNL5ZzHSJj3l8Bg' } } },
    { id: 'UChqUTb7kYRX8-EiaN3XFrSQ', snippet: { title: 'No playlist' }, contentDetails: { relatedPlaylists: {} } },
    { id: 'not-a-channel', snippet: { title: 'x' }, contentDetails: { relatedPlaylists: { uploads: 'UU16niRr50-MSBwiO3YDb3RA' } } },
  ],
}
assert.deepEqual(Y.parseChannels(channelsBody), [
  { id: 'UC16niRr50-MSBwiO3YDb3RA', title: 'BBC News', avatar: 'https://yt3.ggpht.com/a=s240-c-k', uploads: 'UU16niRr50-MSBwiO3YDb3RA' },
  { id: 'UCNye-wNBqNL5ZzHSJj3l8Bg', title: 'Al Jazeera English', avatar: null, uploads: 'UUNye-wNBqNL5ZzHSJj3l8Bg' },
])
assert.throws(() => Y.parseChannels({ error: { code: 403 } }))
assert.throws(() => Y.parseChannels(null))

// playlistItems.list?part=contentDetails
const playlistBody = {
  kind: 'youtube#playlistItemListResponse', nextPageToken: 'x',
  items: [
    { kind: 'youtube#playlistItem', id: 'a', contentDetails: { videoId: 'AAAAAAAAAA1', videoPublishedAt: '2026-12-27T01:00:00Z' } },
    { kind: 'youtube#playlistItem', id: 'b', contentDetails: { videoId: 'AAAAAAAAAA2', videoPublishedAt: '2026-12-27T00:30:00Z' } },
    { kind: 'youtube#playlistItem', id: 'c', contentDetails: { videoId: 'AAAAAAAAAA1' } },
    { kind: 'youtube#playlistItem', id: 'd', contentDetails: { videoId: 'bad id' } },
    { kind: 'youtube#playlistItem', id: 'e' },
  ],
}
assert.deepEqual(Y.parsePlaylist(playlistBody), ['AAAAAAAAAA1', 'AAAAAAAAAA2'])
assert.deepEqual(Y.parsePlaylist({ items: [] }), [])
assert.throws(() => Y.parsePlaylist({}))

// videos.list?part=snippet,contentDetails,status,liveStreamingDetails
const NOW = Date.parse('2026-12-27T02:00:00Z')
const BBC = 'UC16niRr50-MSBwiO3YDb3RA'
const pictures = (id: string) => ({
  default: { url: `https://i.ytimg.com/vi/${id}/default.jpg`, width: 120, height: 90 },
  medium: { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, width: 320, height: 180 },
  high: { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, width: 480, height: 360 },
  standard: { url: `https://i.ytimg.com/vi/${id}/sddefault.jpg`, width: 640, height: 480 },
  maxres: { url: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, width: 1280, height: 720 },
})
const good = (id: string, over: Record<string, any> = {}) => ({
  kind: 'youtube#video', id,
  snippet: { publishedAt: '2026-12-27T01:00:00Z', channelId: BBC, title: 'A report  from\n the newsroom', description: 'never kept', thumbnails: pictures(id), channelTitle: 'BBC News', tags: ['never kept'], liveBroadcastContent: 'none', ...(over.snippet ?? {}) },
  contentDetails: { duration: 'PT4M13S', dimension: '2d', definition: 'hd', caption: 'false', licensedContent: true, contentRating: {}, projection: 'rectangular', ...(over.contentDetails ?? {}) },
  status: { uploadStatus: 'processed', privacyStatus: 'public', license: 'youtube', embeddable: true, publicStatsViewable: true, madeForKids: false, ...(over.status ?? {}) },
  ...(over.liveStreamingDetails ? { liveStreamingDetails: over.liveStreamingDetails } : {}),
})
const one = (over: Record<string, any> = {}) => Y.parseVideos({ items: [good('AAAAAAAAAA1', over)] }, NOW)
assert.deepEqual(one(), [{ id: 'AAAAAAAAAA1', channelId: BBC, title: 'A report from the newsroom', publishedAt: '2026-12-27T01:00:00.000Z', durationS: 253, live: false, thumb: 'https://i.ytimg.com/vi/AAAAAAAAAA1/mqdefault.jpg', poster: 'https://i.ytimg.com/vi/AAAAAAAAAA1/maxresdefault.jpg' }])
assert.deepEqual(Object.keys(one()[0]).sort(), ['channelId', 'durationS', 'id', 'live', 'poster', 'publishedAt', 'thumb', 'title'], 'nothing else of the answer is kept: no description, tags or statistics')
// Left out, each for its own reason.
assert.equal(one({ status: { embeddable: false } }).length, 0, 'not embeddable')
assert.equal(one({ status: { embeddable: undefined } }).length, 0, 'embeddable must be said, not assumed')
assert.equal(one({ status: { privacyStatus: 'private' } }).length, 0, 'private')
assert.equal(one({ status: { privacyStatus: 'unlisted' } }).length, 0, 'unlisted')
assert.equal(one({ status: { madeForKids: true } }).length, 0, 'made for children')
assert.equal(one({ status: { uploadStatus: 'uploaded' } }).length, 0, 'still being processed')
assert.equal(one({ status: { uploadStatus: 'rejected' } }).length, 0)
assert.equal(one({ contentDetails: { contentRating: { ytRating: 'ytAgeRestricted' } } }).length, 0, 'age-restricted')
assert.equal(one({ contentDetails: { regionRestriction: { blocked: ['RW', 'KE'] } } }).length, 0, 'blocked in some countries')
assert.equal(one({ contentDetails: { regionRestriction: { allowed: ['GB'] } } }).length, 0, 'allowed in some countries only')
assert.equal(one({ contentDetails: { regionRestriction: { allowed: [] } } }).length, 0, 'allowed nowhere')
assert.equal(one({ contentDetails: { regionRestriction: { blocked: [] } } }).length, 1, 'an empty blocked list blocks nobody')
assert.equal(one({ contentDetails: { duration: 'PT45S' } }).length, 0, 'a Short')
assert.equal(one({ contentDetails: { duration: 'PT1M' } }).length, 0, 'sixty seconds is still a Short')
assert.equal(one({ contentDetails: { duration: 'PT1M1S' } }).length, 1)
assert.equal(one({ contentDetails: { duration: 'P0D' } }).length, 0, 'no length and not live')
assert.equal(one({ snippet: { title: 'Flooding in the capital #shorts' } }).length, 0)
assert.equal(one({ snippet: { title: '   ' } }).length, 0)
assert.equal(one({ snippet: { publishedAt: 'soon' } }).length, 0)
assert.equal(one({ snippet: { publishedAt: '2027-03-01T00:00:00Z' } }).length, 0, 'dated in the future')
assert.equal(one({ snippet: { channelId: 'someone' } }).length, 0)
assert.equal(one({ snippet: { thumbnails: { medium: { url: 'https://evil.example/x.jpg' }, default: { url: 'javascript:alert(1)' } } } }).length, 0, 'a picture anywhere but YouTube\'s picture servers')
assert.equal(one({ snippet: { thumbnails: { medium: { url: 'http://i.ytimg.com/vi/x/mqdefault.jpg' } } } }).length, 0, 'not https')
assert.equal(one({ snippet: { thumbnails: { medium: { url: 'https://i.ytimg.com.evil.example/vi/x/mqdefault.jpg' } } } }).length, 0)
assert.equal(one({ snippet: { thumbnails: { high: { url: 'https://i.ytimg.com/vi/x/hqdefault.jpg' } } } })[0].poster, 'https://i.ytimg.com/vi/x/hqdefault.jpg')
assert.equal(one({ snippet: { title: '<img src=x onerror=alert(1)>' } })[0].title, '<img src=x onerror=alert(1)>', 'kept as text: the site only ever shows it as text')
assert.equal(one({ snippet: { title: 'x'.repeat(500) } })[0].title.length, 200)
// Live: on air only when YouTube says so, it has started and has not ended. Real state only.
const onAir = one({ snippet: { liveBroadcastContent: 'live' }, contentDetails: { duration: 'P0D' }, status: { uploadStatus: 'uploaded' }, liveStreamingDetails: { actualStartTime: '2026-12-27T00:10:00Z', scheduledStartTime: '2026-12-27T00:00:00Z', concurrentViewers: '1200' } })
assert.equal(onAir.length, 1)
assert.deepEqual([onAir[0].live, onAir[0].durationS], [true, null])
assert.equal(one({ snippet: { liveBroadcastContent: 'upcoming' }, contentDetails: { duration: 'P0D' }, liveStreamingDetails: { scheduledStartTime: '2026-12-27T06:00:00Z' } }).length, 0, 'not started yet')
assert.equal(one({ snippet: { liveBroadcastContent: 'live' }, contentDetails: { duration: 'P0D' } }).length, 0, '"live" with no start time is not believed')
assert.equal(one({ snippet: { liveBroadcastContent: 'live' }, liveStreamingDetails: { actualStartTime: '2026-12-26T20:00:00Z', actualEndTime: '2026-12-26T21:00:00Z' } }).length, 0, 'ended')
const replay = one({ snippet: { liveBroadcastContent: 'none' }, contentDetails: { duration: 'PT58M2S' }, liveStreamingDetails: { actualStartTime: '2026-12-26T20:00:00Z', actualEndTime: '2026-12-26T20:58:00Z' } })
assert.deepEqual([replay[0].live, replay[0].durationS], [false, 3482], 'a finished broadcast is an ordinary video')
assert.deepEqual(Y.parseVideos({ items: [null, 5, {}, { id: 'AAAAAAAAAA1' }] }, NOW), [])
assert.throws(() => Y.parseVideos({ error: { code: 403, message: 'quotaExceeded' } }))

assert.equal(Y.isQuotaError({ status: 403, message: 'YouTube Data API answered 403: {"error":{"code":403,"message":"The request cannot be completed because you have exceeded your <a href=\\"/youtube/v3/getting-started#quota\\">quota</a>."' }), true)
assert.equal(Y.isQuotaError({ status: 404, message: 'playlistNotFound' }), false)
assert.equal(Y.isQuotaError({ status: 403, message: 'YouTube Data API answered 403: forbidden' }), false)

assert.equal(S.video.on, true)
assert.equal(S.video.dailyQuota, 1000)

/* ---------- What an edition is shown ---------- */

const E = await import('./engine')
const KE1 = C.channelsFor('KE')[0].id
const mins = (n: number) => new Date(NOW - n * 60000)
const raw = (id: string, channelId: string, minutesAgo: number, over: Record<string, any> = {}) => ({ id, channelId, title: `Report ${id}`, publishedAt: mins(minutesAgo).toISOString(), durationS: 200, live: false, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, poster: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, ...over })
const row = (id: string, items: any[], fetchedMinutesAgo = 5): any => ({ id, title: 'T', avatar: 'https://yt3.ggpht.com/a', uploads: 'UUxxxxxxxxxxxxxxxxxxxxxx', meta_at: mins(60), items, fetched_at: mins(fetchedMinutesAgo), fails: 0 })
{
  const stored = [
    row(BBC, [raw('BBBBBBBBBB1', BBC, 30), raw('BBBBBBBBBB2', BBC, 600), raw('BBBBBBBBBB3', BBC, 60 * 24 * 9), raw('BBBBBBBBBB4', 'UCsomeoneElse0000000000x', 1), raw('bad', BBC, 1)]),
    row(KE1, [raw('KKKKKKKKKK1', KE1, 90), raw('KKKKKKKKKK2', KE1, 4000, { live: true, durationS: null })]),
    row('UCNye-wNBqNL5ZzHSJj3l8Bg', [raw('JJJJJJJJJJ1', 'UCNye-wNBqNL5ZzHSJj3l8Bg', 10)], 7 * 60),
  ]
  const ke = E.compose('KE', stored, NOW, 30)
  assert.deepEqual(ke.items.map((v) => v.id), ['KKKKKKKKKK2', 'BBBBBBBBBB1', 'KKKKKKKKKK1', 'BBBBBBBBBB2'], 'live first, then newest first; too old, another channel\'s, a bad id and a channel read too long ago are left out')
  assert.deepEqual([ke.items[0].live, ke.items[0].durationS], [true, null])
  assert.equal(ke.items[1].url, 'https://www.youtube.com/watch?v=BBBBBBBBBB1')
  assert.deepEqual(ke.channels.map((c) => c.name), ['Citizen TV Kenya', 'BBC News'], 'the edition\'s own broadcaster first; none without a video')
  assert.equal(ke.channels[0].url, `https://www.youtube.com/channel/${KE1}`)
  assert.equal(ke.fetchedAt, mins(5).toISOString())
  // The same store for another edition: Kenya's broadcaster is not in it.
  assert.deepEqual(E.compose('NG', stored, NOW, 30).items.map((v) => v.id), ['BBBBBBBBBB1', 'BBBBBBBBBB2'])
  // A "live" mark is believed for two looks only; after that the stream is left out, not shown as a video with no length.
  const later = [row(KE1, [raw('KKKKKKKKKK1', KE1, 90), raw('KKKKKKKKKK2', KE1, 4000, { live: true, durationS: null })], 70)]
  assert.deepEqual(E.compose('KE', later, NOW, 30).items.map((v) => [v.id, v.live]), [['KKKKKKKKKK1', false]])
  assert.deepEqual(E.compose('KE', [], NOW, 30), { items: [], channels: [], fetchedAt: null })
}

let dbChecked = 'no database (set CHECK_DATABASE_URL to a throwaway database for more)'

/* ---------- The engine, against a throwaway database ---------- */

if (dbUrl) {
  const { migrate, q, one: row1, pool } = await import('../db')
  const { usedToday } = await import('../leads/usage')
  const { budgetsNow } = await import('../security/budgets')
  await migrate()
  await q('TRUNCATE video_channels')
  await q("DELETE FROM leads_usage WHERE provider = 'youtube'")
  const all = C.CHANNELS.map((c) => c.id)
  for (const id of all) await q('INSERT INTO video_channels (id) VALUES ($1)', [id])

  // Answers of our own, shaped by the real parsers' output. One broadcaster's playlist fails.
  const FAILS = C.channelsFor('NG')[0].id
  const calls = { channels: 0, uploads: 0, videos: 0 }
  const vid = (channel: string, n: number) => `${channel.slice(2, 12)}${n}`.replace(/[^\w-]/g, '_').padEnd(11, 'x').slice(0, 11)
  const api = {
    fetchChannels: async (ids: string[]) => {
      calls.channels++
      assert.ok(ids.length <= 50)
      return ids.map((id) => ({ id, title: `Channel ${id.slice(-4)}`, avatar: 'https://yt3.ggpht.com/a=s240', uploads: `UU${id.slice(2)}` }))
    },
    fetchUploads: async (playlist: string, n: number) => {
      calls.uploads++
      const channel = `UC${playlist.slice(2)}`
      if (channel === FAILS) throw Object.assign(new Error('YouTube Data API answered 404: playlistNotFound'), { status: 404 })
      return Array.from({ length: Math.min(n, 3) }, (_, i) => vid(channel, i))
    },
    fetchVideos: async (ids: string[]) => {
      calls.videos++
      assert.ok(ids.length <= 50)
      // The second of each broadcaster's three is not embeddable: the real parser would have dropped it.
      return ids.filter((id) => !id.endsWith('1')).map((id) => {
        const channel = all.find((c) => vid(c, 0).slice(0, 10) === id.slice(0, 10))!
        return { id, channelId: channel, title: `Report ${id}`, publishedAt: new Date(Date.now() - 600000).toISOString(), durationS: 240, live: false, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, poster: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
      })
    },
  }
  const first = await E.pass(api, 'check-key-not-real')
  assert.equal(first.channels, all.length)
  assert.equal(calls.channels, 1, 'every channel in one request')
  assert.equal(calls.uploads, all.length)
  assert.equal(calls.videos, Math.ceil(((all.length - 1) * 3) / 50))
  const spent = calls.channels + calls.uploads + calls.videos
  assert.equal(await usedToday('youtube'), spent, 'every request is counted, one unit each')
  assert.equal(first.stored, (all.length - 1) * 2)
  const failing = await row1<{ fails: number; items: unknown; last_error: string; later: boolean }>('SELECT fails, items, last_error, next_at > now() + interval \'5 minutes\' AS later FROM video_channels WHERE id = $1', [FAILS])
  assert.deepEqual([failing!.fails, failing!.items, failing!.later], [1, null, true])
  assert.match(failing!.last_error, /playlistNotFound/)
  assert.ok(!/check-key/.test(failing!.last_error), 'the key is never written down')
  // Nothing is due straight after a pass.
  assert.deepEqual(await E.pass(api, 'check-key-not-real'), { channels: 0, stored: 0 })
  assert.equal(await usedToday('youtube'), spent)

  // What the site is given.
  const ng = await E.videoFor('NG')
  assert.equal(ng.configured, true)
  assert.ok(ng.items.length >= E.FEWEST)
  assert.ok(!ng.channels.some((c) => c.id === FAILS), 'the failing broadcaster has nothing to show')
  assert.ok(ng.items.every((v) => A.isVideoId(v.id) && v.url === A.watchUrl(v.id) && !v.id.endsWith('1')))
  assert.deepEqual(await E.videoStatus('NG'), { configured: true, ready: true, count: ng.items.length })
  assert.equal(await E.videoListed(), true)
  const budget = (await budgetsNow()).find((b) => b.id === 'youtube')
  assert.deepEqual([budget?.used, budget?.limit, budget?.unit], [spent, 1000, 'units'], 'on the Security page with the other metered services')

  // A later look that fails keeps the last good videos; a broadcaster that removed a video loses it here too.
  await q('UPDATE video_channels SET next_at = now()')
  const KEEP = C.channelsFor('KE')[0].id
  const second = {
    ...api,
    fetchUploads: async (playlist: string, n: number) => {
      if (`UC${playlist.slice(2)}` === KEEP) throw Object.assign(new Error('YouTube Data API answered 500: backendError'), { status: 500 })
      return (await api.fetchUploads(playlist, n)).slice(1)
    },
  }
  await E.pass(second, 'check-key-not-real').catch(() => {})
  const kept = await row1<{ n: number; fails: number }>('SELECT jsonb_array_length(items) AS n, fails FROM video_channels WHERE id = $1', [KEEP])
  assert.deepEqual([kept!.n, kept!.fails], [2, 1], 'a failed look removes nothing')
  const other = await row1<{ ids: string[] }>("SELECT array(SELECT jsonb_array_elements(items)->>'id') AS ids FROM video_channels WHERE id = $1", [BBC])
  assert.deepEqual(other!.ids, [vid(BBC, 2)], 'a video no longer in the broadcaster\'s uploads is gone from the store')

  // The budget: when it is spent nothing is asked, and nothing stored is lost.
  await q('UPDATE video_channels SET next_at = now()')
  await q("UPDATE leads_usage SET requests = 999 WHERE provider = 'youtube' AND day = (now() AT TIME ZONE 'UTC')::date")
  const before = { ...calls }
  await E.pass(api, 'check-key-not-real')
  assert.ok(calls.uploads - before.uploads <= 1, 'one unit was left; after it the pass stops')
  assert.ok((await usedToday('youtube')) <= 1000, 'never past the budget')
  assert.equal((await row1<{ n: number }>('SELECT count(*)::int AS n FROM video_channels WHERE items IS NOT NULL'))!.n, all.length - 1)

  // Thirty days: what YouTube said is erased, the bare row stays for the engine to fill again.
  await q("UPDATE video_channels SET fetched_at = now() - interval '31 days' WHERE id = $1", [BBC])
  await q("UPDATE video_channels SET fetched_at = now() - interval '29 days' WHERE id = $1", [KEEP])
  assert.equal(await E.pruneVideo(), 1)
  const erased = await row1<Record<string, unknown>>('SELECT title, avatar, uploads, meta_at, items, fetched_at FROM video_channels WHERE id = $1', [BBC])
  assert.deepEqual(erased, { title: null, avatar: null, uploads: null, meta_at: null, items: null, fetched_at: null })
  assert.equal((await row1<{ n: number }>('SELECT jsonb_array_length(items) AS n FROM video_channels WHERE id = $1', [KEEP]))!.n, 2)
  const P = await import('../prune')
  assert.equal(typeof (await P.pruneOld()).videoChannels, 'number')

  await q('TRUNCATE video_channels')
  await q("DELETE FROM leads_usage WHERE provider = 'youtube'")
  await pool.end()
  dbChecked = 'the engine against the database passed'
}

/* ---------- The real API, for a machine with a key ---------- */

if (live) {
  assert.ok(realKey, 'set YOUTUBE_API_KEY to ask the real API')
  const three = C.CHANNELS.filter((c) => ['BBC News', 'Al Jazeera English', 'Africanews'].includes(c.name))
  const meta = await Y.fetchChannels(three.map((c) => c.id), realKey)
  assert.equal(meta.length, three.length, 'YouTube lists each of them')
  for (const m of meta) {
    const ids = await Y.fetchUploads(m.uploads, 10, realKey)
    assert.ok(ids.length > 0, m.title)
    console.log(`${m.title}: ${ids.length} uploads; picture ${m.avatar ? 'yes' : 'no'}`)
  }
  const ids = await Y.fetchUploads(meta[0].uploads, 10, realKey)
  const videos = await Y.fetchVideos(ids, realKey)
  for (const v of videos) console.log(`  ${v.live ? 'LIVE' : A.clock(v.durationS ?? 0)}  ${v.publishedAt}  ${v.title}`)
  assert.ok(videos.every((v) => v.channelId === meta[0].id))
}

console.log(`Video checks passed; ${dbChecked}${live ? '; the real API answered' : ''}`)
