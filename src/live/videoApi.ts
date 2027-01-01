/**
 * The Video desk: the contract between the API (server/src/video) and the site (src/live/video.ts,
 * src/components/video). Types and a few pure helpers; it imports nothing, so the API image can
 * carry it.
 *
 * Every video is a broadcaster's own upload on YouTube, read through the YouTube Data API and
 * played in YouTube's own embedded player. Nothing here is MirrorActu reporting, and nothing is
 * downloaded or hosted by us.
 *
 * Routes (under /api/v1, from stored data only: a reader never causes a request to YouTube):
 *   GET /video?country=KE          -> VideoAnswer   the edition's broadcasters and their latest videos, newest first
 *   GET /video/status?country=KE   -> VideoStatus   whether the desk has anything to show for that edition
 */

/** A YouTube video id: eleven characters of this alphabet and nothing else. Checked before an id is put into any address. */
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
export const isVideoId = (id: unknown): id is string => typeof id === 'string' && VIDEO_ID.test(id)
/** A YouTube channel id: "UC" and 22 characters. */
export const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/
export const isChannelId = (id: unknown): id is string => typeof id === 'string' && CHANNEL_ID.test(id)

/** The video's page at YouTube. Null for anything that is not a video id. */
export const watchUrl = (id: string) => (isVideoId(id) ? `https://www.youtube.com/watch?v=${id}` : null)
export const channelUrl = (id: string) => (isChannelId(id) ? `https://www.youtube.com/channel/${id}` : null)

/** Where YouTube's embedded player is served from: its privacy-enhanced address. */
export const EMBED_ORIGIN = 'https://www.youtube-nocookie.com'

/**
 * The address of YouTube's embedded player for a video, in privacy-enhanced mode
 * (youtube-nocookie.com). Null for anything that is not a video id. `autoplay` is set only when
 * the reader has just pressed play on this very video, or with `mute` when the video starts by
 * itself, without sound, as it comes into view. `api` lets the page that shows the player
 * send it commands by message (a feed pauses a video the reader has scrolled away from); `origin`
 * is then that page's own address, the only one the player takes them from. `start`: the second
 * the video starts from (whole seconds, above zero), for a video carried on from another player.
 */
export function embedUrl(id: string, opts: { autoplay?: boolean; mute?: boolean; lang?: string; api?: boolean; origin?: string; start?: number } = {}): string | null {
  if (!isVideoId(id)) return null
  const p = new URLSearchParams({ playsinline: '1', rel: '0' })
  if (opts.autoplay) p.set('autoplay', '1')
  if (opts.mute) p.set('mute', '1')
  if (typeof opts.start === 'number' && Number.isFinite(opts.start) && opts.start >= 1) p.set('start', String(Math.floor(opts.start)))
  if (opts.lang && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(opts.lang)) p.set('hl', opts.lang)
  if (opts.api) {
    p.set('enablejsapi', '1')
    if (opts.origin && /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(opts.origin)) p.set('origin', opts.origin)
  }
  return `${EMBED_ORIGIN}/embed/${id}?${p}`
}

export type VideoChannel = {
  /** YouTube's channel id. */
  id: string
  /** The broadcaster's name as we list it: "France 24 English". */
  name: string
  /** The language it broadcasts in: "en", "fr", "ar", "sw"… */
  lang: string
  /** The channel's page at YouTube. */
  url: string
  /** The channel's own picture, from YouTube. Null when YouTube gave none. */
  avatar: string | null
}

export type VideoItem = {
  id: string
  channelId: string
  /** The broadcaster's own title, as YouTube gives it. */
  title: string
  publishedAt: string
  /** Length in seconds. Null for a live stream, which has none yet. */
  durationS: number | null
  /** On air when YouTube was last asked, and asked recently: otherwise false. */
  live: boolean
  /** The video's picture, from YouTube's picture servers: a small one for lists, */
  thumb: string
  /** and the largest YouTube has, for the player's poster. */
  poster: string
  /** The video's page at YouTube. */
  url: string
}

export type VideoCredit = { name: string; url: string; termsUrl: string; privacyUrl: string }

export type VideoAnswer = {
  /** False when the desk is off or has no key: the site shows no video anywhere. */
  configured: boolean
  country: string
  /** The edition's broadcasters that have a video in `items`, in the edition's order. */
  channels: VideoChannel[]
  /** Newest first, live streams ahead of everything. */
  items: VideoItem[]
  /** When YouTube was last asked for the oldest of what is shown. */
  fetchedAt: string | null
  credit: VideoCredit
}

export type VideoStatus = { configured: boolean; ready: boolean; count: number }

/** GET /video/likes?ids=: likes per video, and which of them the caller liked (empty when the caller is not known). */
export type VideoLikes = { counts: Record<string, number>; mine: string[] }
/** POST /video/item/:id/like { on, device }: the video's new count and the caller's own like. */
export type VideoLike = { id: string; count: number; mine: boolean }

/** "PT1H2M3S" in seconds. Null for anything else, and for the zero length a live stream has ("P0D", "PT0S"). */
export function durationSeconds(iso: unknown): number | null {
  if (typeof iso !== 'string') return null
  const m = /^P(?:(\d{1,3})D)?(?:T(?:(\d{1,3})H)?(?:(\d{1,4})M)?(?:(\d{1,6})S)?)?$/.exec(iso)
  if (!m) return null
  const s = Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)
  return s > 0 ? s : null
}

/** 754 -> "12:34", 3723 -> "1:02:03". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/* ---------- Which desks a video belongs to ---------- */

/**
 * YouTube gives a broadcaster's video no subject, so the Watch feed's desk filters go by the words
 * of the broadcaster's own title (English and French): a plain word list, no more. A title with
 * none of these words is general news: "africa" when the title or the broadcaster is African,
 * otherwise "world". A guess, used only to sort and filter; it is never shown as a fact about the
 * video beyond the desk's name on a filter.
 */
/** Whole words only, and a word may begin or end with an accented letter (\b and \w know only ASCII). No lookbehind: old Safari cannot read one. */
const words = (list: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, 'iu')
const DESK_WORDS: [string, RegExp][] = [
  ['sport', words('football|soccer|afcon|world cup|coupe du monde|premier league|champions league|ligue des champions|la liga|serie a|bundesliga|fifa|caf champions|olympi\\p{L}*|paralympi\\p{L}*|tennis|rugby|cricket|nba|basketball|athleti\\p{L}*|marathon(?! (?:talks|session|debate))|formula (?:1|one)|grand prix|goalkeeper|penalty (?:shoot-?out|kick|area|miss|spot)|penalties|boxing(?! day)|golf|wimbledon|super bowl|nfl|tour de france|match (?:report|highlights)|(?:goals|game|extended|all the) highlights')],
  ['business', words('econom\\p{L}*|économ\\p{L}*|(?:stock|financial|bond|oil|housing|labou?r|job) markets?|markets? (?:rally|rallies|slump|slumps|tumble|plunge|crash|crashes|wrap)|marchés? (?:financiers?|boursiers?|du travail)|les marchés|inflation|(?:central|world|commercial|investment) banks?|banks? (?:collapse|bailout|profits?)|banking|bankers?|banques?|trade (?:war|deal|talks|deficit|pact|agreement|tariffs?)|free trade|world trade|tariffs?|oil (?:prices?|markets?|output|exports?|production)|crude|opec|pétrole|stocks|stock exchange|share prices?|shareholders?|invest(?:s|ed|ing|ors?|ments?|ir|isseurs?|issements?)?|budget|debt|dette|imf|fmi|banque mondiale|business|compan(?:y|ies)|entreprises?|jobs|unemployment|chômage|currency|naira|shilling|franc cfa|(?:food|fuel|gas|energy|house|consumer) prices?|price (?:hike|rise|cap)s?|cost of living|coût de la vie|prix (?:du|de la|de l.|des) (?:pétrole|carburants?|essence|pain|riz|gaz|électricité|loyers?)|tax(?:es)?|exports?|startups?|billion|milliards?|recession|récession|wall street')],
  ['tech', words('artificial intelligence|intelligence artificielle|tech|big tech|technolog\\p{L}*|cyber\\p{L}*|hack\\p{L}*|software|microchips?|chipmakers?|semiconductors?|semi-conducteurs?|robots?|internet|smartphones?|iphone|google|openai|chatgpt|tesla|spacex|nasa|social media|réseaux sociaux|tiktok|crypto\\p{L}*|bitcoin|data cent(?:er|re)s?')],
  ['climate', words('climate|climati\\p{L}*|climat(?! (?:de |d.|politique|social|des affaires))|floods?|flooding|inondations?|drought|sécheresse|cyclones?|hurricanes?|(?:tropical|winter|severe|deadly|powerful|major) storms?|snowstorms?|thunderstorms?|sandstorms?|storm (?:surge|warning|damage|hits|batters|lashes|kills)|tempêtes?|wildfires?|heatwaves?|canicule|emissions?|cop\\d{2}|global warming|weather (?:forecast|warning|alert)s?|extreme weather|météo|earthquakes?|séismes?|volcan\\p{L}*|environment\\p{L}*|environnement\\p{L}*|deforestation|pollution|renewable\\p{L}*|solar|landslides?|tsunami')],
  ['health', words('health|santé|hospitals?|hôpita\\p{L}*|virus|vaccin\\p{L}*|ebola|mpox|cholera|choléra|malaria|paludisme|covid|(?:disease|virus|measles|polio|marburg) outbreaks?|outbreaks? of (?:disease|measles|polio|marburg|ebola|cholera|mpox)|épidémies?|disease|maladies?|doctors?|médecins?|cancer|medicine|médicaments?|mental health|hiv|sida|surgery|nurses?|famine|malnutrition')],
  ['culture', words('films?|cinema|cinéma|music|musique|festivals?|artists?|artistes?|fashion|museums?|musées?|books?|oscars|grammys?|netflix|concerts?|cultur(?:e|es|al|el|elle|els|elles)(?! (?:wars?|of|du|de))|heritage|patrimoine|afrobeats|nollywood|hollywood|actress|actrices?|singers?|album|theatre|théâtre|painting|exhibition|exposition')],
]
/** "AI" and French "IA" only as written in capitals: "J'ai" is not artificial intelligence. */
const AI = /(?:^|[^\p{L}\p{N}])(?:AI|IA)(?![\p{L}\p{N}])/u
/** Places that only sound African. Taken out of the title before it is read. */
const NOT_AFRICA = /papua new guinea|papouasie[- ]nouvelle[- ]guinée|guinea[- ]pigs?/giu
const AFRICAN = words('africa\\p{L}*|afri(?:que|cain\\p{L}*)|sahel|ecowas|cedeao|maghreb|algeri\\p{L}*|algéri\\p{L}*|angola\\p{L}*|benin\\p{L}*|bénin\\p{L}*|botswana|burkina|burundi\\p{L}*|camero[ou]n\\p{L}*|cape verde|chad|chadian\\p{L}*|tchad\\p{L}*|comoros|congo\\p{L}*|drc|rdc|c[oô]te d.ivoire|ivory coast|ivoirien\\p{L}*|djibouti|egypt\\p{L}*|égypt\\p{L}*|eritrea\\p{L}*|érythrée|eswatini|ethiopia\\p{L}*|éthiopi\\p{L}*|gabon\\p{L}*|gambia\\p{L}*|ghana\\p{L}*|guin(?:ea|ée)(?:n|ns|nne|nnes)?|kenya\\p{L}*|lesotho|liberia\\p{L}*|libya\\p{L}*|libye\\p{L}*|madagascar|malawi\\p{L}*|mali|malian\\p{L}*|malien\\p{L}*|mauritani\\p{L}*|mauritius|moroc\\p{L}*|maroc\\p{L}*|mozambi\\p{L}*|namibia\\p{L}*|niger(?:ia|ian|ians|ien|iens|ienne|iennes)?|nigéria\\p{L}*|nigérien\\p{L}*|rwanda\\p{L}*|senegal\\p{L}*|sénégal\\p{L}*|sierra leone|somali\\p{L}*|south africa\\p{L}*|afrique du sud|sudan\\p{L}*|soudan\\p{L}*|tanzania\\p{L}*|tanzanie\\p{L}*|togo|togolese|togolais\\p{L}*|tunisi\\p{L}*|uganda\\p{L}*|ouganda\\p{L}*|zambia\\p{L}*|zimbabwe\\p{L}*|nairobi|lagos|abuja|kigali|kinshasa|goma|addis|johannesburg|pretoria|cape town|accra|dakar|bamako|khartoum|kampala|harare|lusaka|cairo|tripoli|tunis|yaound[eé]|douala|abidjan')
const AFRICAN_BROADCASTER = /africa|afrique|kenya|nigeria|uganda|sabc|enca|channels television|swahili/i

/** The desks a video is filed under on the Watch feed, from its title and its broadcaster's name. Never empty. */
export function videoDesks(title: string, broadcaster: string): string[] {
  const desks = DESK_WORDS.filter(([desk, w]) => w.test(title) || (desk === 'tech' && AI.test(title))).map(([desk]) => desk)
  if (AFRICAN.test(title.replace(NOT_AFRICA, ' ')) || AFRICAN_BROADCASTER.test(broadcaster)) desks.unshift('africa')
  else if (!desks.length) desks.push('world')
  return desks
}
