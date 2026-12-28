/**
 * Settings, all from environment variables. Nothing secret is written in the code.
 * `server/.env.example` lists every one with an explanation.
 *
 * Required
 *   DATABASE_URL          Postgres connection string
 *   SITE_ORIGIN           public address of the website (required in production). Requests that
 *                         change data must come from here. Several may be given, comma separated.
 *   ANALYTICS_SALT        long random string that anonymises readers (required in production)
 *   ADMIN_ORIGIN          public address of the staff dashboard, which is a separate website
 *                         (required in production). Sign-in and dashboard changes must come from here.
 *   ADMIN_GATEWAY_KEY     long random string shared only with the dashboard's web server (required
 *                         in production). Sign-in and dashboard requests without it get "not found",
 *                         so they cannot be reached through the public site or any other route.
 *
 * Caching
 *   REDIS_URL             Redis connection string. Optional: without it each API instance caches in
 *                         its own memory. With it, the cache and rate limits are shared.
 *
 * Email, sent through Resend (resend.com). Without RESEND_API_KEY nothing is sent: each email is
 * recorded as "not configured" and, outside production, its links are printed in the log.
 *   RESEND_API_KEY        API key from the Resend dashboard
 *   MAIL_FROM             sender, on a domain verified in Resend: "MirrorActu <news@mirroractu.net>"
 *   MAIL_REPLY_TO         where replies go (optional; defaults to the sender)
 *   MAIL_NEWSROOM_TO      who is told about new corrections and enquiries, comma separated
 *                         (optional; defaults to every administrator)
 *   MAIL_POSTAL_ADDRESS   the publisher's postal address, printed in the footer of the newsletter.
 *                         Anti-spam law in several countries requires one in marketing email.
 *   RESEND_WEBHOOK_SECRET signing secret of a Resend webhook pointed at /api/v1/hooks/resend.
 *                         With it, bounced addresses and spam complaints stop receiving email.
 *   MORNING_EDITION       "true" sends the morning email by itself, every day at about 06:30 in each
 *                         edition's time zone (server/src/mail/schedule.ts). Default: off, and the
 *                         morning email goes out only when an editor sends it from the dashboard.
 *
 * Money
 *   RATES_URL             where exchange rates come from (JSON with a "rates" object, base USD).
 *                         Defaults to open.er-api.com. Set to "off" to use the built-in table only.
 *
 * Trending on the web (server/src/webtrends): Google Trends, GDELT and Wikimedia
 *   WEB_TRENDS            "off" stops all fetching. Lists already fetched stay until they age out.
 *   WEB_TRENDS_SOURCES    which sources to use, comma separated   (google,gdelt,wikimedia)
 *   WEB_TRENDS_USER_AGENT how the fetcher names itself to those services. Wikimedia asks for a
 *                         name with a way to reach you, e.g. "MirrorActu/1.0 (https://yourdomain)".
 *   WEB_TRENDS_BUDGET_GOOGLE / _GDELT / _WIKIMEDIA   most requests per day to each source
 *
 * Live sport (server/src/sport): league tables, fixtures and live scores. Keys stay on the server;
 * readers never cause a request to a provider. With no key set, the site shows no sport data.
 *   SPORT                 "off" stops all fetching
 *   APISPORTS_KEY         key from dashboard.api-football.com. One key covers API-Football and
 *                         API-Basketball (the free plan allows 100 requests a day to each)
 *   FOOTBALL_DATA_TOKEN   token from football-data.org (free plan: 10 requests a minute, no daily cap)
 *   THESPORTSDB_KEY       key from thesportsdb.com. Many sports: tables, fixtures, results, and live
 *                         scores (every 2 minutes; football, NFL, NBA, MLB, NHL) with a premium key.
 *                         The live site needs the Small Business plan: TheSportsDB counts
 *                         advertising as commercial use. The public test key "123" is for development
 *                         only (tiny answers, no live scores). Its badges are never shown: most are
 *                         fan-made and not cleared for public use.
 *   SPORT_FOOTBALL_PROVIDER  apisports | football-data | thesportsdb. Default: football-data if its
 *                         token is set, then apisports, then thesportsdb
 *   SPORT_FOOTBALL_LEAGUES   comma separated. API-Football ids (39) or football-data codes (PL);
 *                         common ids are translated when football-data or thesportsdb is used (39)
 *   SPORT_BASKETBALL_LEAGUES API-Basketball ids, needs APISPORTS_KEY                   (12, the NBA)
 *   SPORT_THESPORTSDB_LEAGUES TheSportsDB league ids, any team sport, needs THESPORTSDB_KEY. E.g.
 *                         4387 NBA, 4391 NFL, 4424 MLB, 4380 NHL, 4328 Premier League   (4387)
 *   SPORT_THESPORTSDB_LIVE   "off" fetches no live scores from TheSportsDB              (on)
 *   SPORT_BUDGET_THESPORTSDB_PER_MINUTE   most requests a minute, under the plan's 120  (100)
 *   SPORT_BUDGET_APISPORTS_FOOTBALL / _BASKETBALL   most requests a day to each      (92)
 *   SPORT_SEASON_FOOTBALL / _BASKETBALL   force a season ("2026", "2026-2027"). Default: worked out from the date
 *   SPORT_ANALYTICS       "off" skips the extra analytics requests: football-data.org's whole season and
 *                         top scorers (4 + 4 a day per league), API-Football's top scorers (1 a day)   (on)
 *   SPORT_THESPORTSDB_DETAILS  "off" fetches no match stats, timelines or line-ups from TheSportsDB v2 (on)
 *   SPORT_BUDGET_THESPORTSDB_SQUADS_PER_DAY   most squad requests to TheSportsDB per UTC day, for the club
 *                         pages (one request per team, each team about once a week). 0 fetches none.
 *                         Never more than 30, whatever is set here                                  (30)
 *
 * Weather (server/src/weather): MET Norway's Locationforecast, for the city of each country edition.
 * Readers never cause a request to MET; the site reads only what the engine stored.
 *   WEATHER               "off" stops all fetching and hides weather                       (on)
 *   WEATHER_USER_AGENT    how the fetcher names itself to MET, with a contact, as MET requires:
 *                         "MirrorActu/1.0 https://mirroractu.net". Required in production: without
 *                         it nothing is fetched (MET blocks generic agents). Outside production a
 *                         development name is used.
 *
 * TV listings (server/src/tv): "On TV tonight" in the Culture section, from TVmaze (no key).
 * OFF by default. TVmaze's data is CC BY-SA 4.0, but whether its free API may be used on an
 * ad-supported, commercial site is not clear (TVmaze sells a premium tier). The site owner must
 * confirm TVmaze's terms for commercial use (https://www.tvmaze.com/api) before turning it on.
 *   TV_LISTINGS           "on" fetches listings and shows them. Anything else: nothing fetched or shown
 *   TV_COUNTRIES          editions to fetch, comma separated, e.g. "GB,US,ZA". Default: every edition
 *
 * Flights (server/src/flights): the live Flights page. Positions and flights from OpenSky Network
 * (opensky-network.org), fetched by the API only, for Kigali always and other airports while
 * readers look at them. Works without an account (400 credits a day per bucket, per IP address);
 * a free account gives 4,000.
 *   FLIGHTS               "off" stops all fetching (boards then show what is stored)    (on)
 *   OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET   an OpenSky API client (Account page, OAuth2
 *                         client credentials). Optional: without them requests are anonymous
 *   OPENSKY_STATES_BUDGET   credits a day for live positions        (380 anonymous, 3800 with an account)
 *   OPENSKY_FLIGHTS_BUDGET  credits a day for departures/arrivals   (360 anonymous, 3800 with an account)
 *   ADSBLOL               "off" stops using adsb.lol (open tracking data, ODbL, no key needed):
 *                         the stand-in for positions when OpenSky cannot be reached, and where a
 *                         single flight is now on its own page                           (on)
 *   ADSBLOL_API_KEY       an adsb.lol key (free on request; raises the daily limit). Optional
 *   ADSBLOL_BUDGET        requests a day to adsb.lol        (450 without a key, 900 with one)
 *   AERODATABOX_KEY       AeroDataBox key bought directly (aerodatabox.com, sent as X-Api-Key).
 *                         With it each board also shows the airport's timetable: flight numbers,
 *                         scheduled and revised times, status, gate and terminal where AeroDataBox
 *                         has them. Without a key the page is the tracking boards alone
 *   AERODATABOX_RAPIDAPI_KEY  the same, for a key bought through RapidAPI instead (one of the two)
 *   AERODATABOX_BUDGET    API units a day (an airport's timetable costs 2)   (1200 direct, 150 RapidAPI)
 *   AERODATABOX_TTL_MIN   minutes before a watched airport's timetable is asked again     (10)
 *   TRAVELPAYOUTS_TOKEN   Travelpayouts (Aviasales Data API) token. Without it no fares are shown
 *   TRAVELPAYOUTS_MARKER  our Travelpayouts partner id, added to booking links
 *   FARES_CURRENCY        currency for fares, e.g. usd, eur                               (usd)
 *   FARES_TTL_H           hours before fares from an airport are asked again              (6)
 *
 * Hotels (server/src/hotels): hotel search with real rates from Nuitée's LiteAPI. Commercial: a
 * booking earns the site a commission, and the site labels it. Without LITEAPI_KEY there is no
 * hotel search anywhere on the site.
 *   LITEAPI_KEY           LiteAPI key (Nuitée Connect dashboard, Developer tools). "sand_…" is a
 *                         free sandbox key, "prod_…" a production one
 *   LITEAPI_WHITELABEL    the address of our hosted booking pages at Nuitée, e.g.
 *                         mirroractu.nuitee.link or stays.mirroractu.net (no https://). Results
 *                         link there to book. Without it rates are shown with no booking link
 *   HOTELS_CURRENCY       currency for hotel prices, e.g. USD, EUR                        (USD)
 *   HOTELS_NATIONALITY    guest nationality sent with a search, ISO country code           (US)
 *   HOTELS_DAILY_SEARCHES   most rate searches a day at the provider (counted in the database)  (400)
 *   HOTELS_DAILY_DETAILS    most hotel-detail requests a day at the provider                    (600)
 *   LITEAPI_MARGIN        our commission, percent, sent with each search. Empty: the account's
 *                         own default (set in the Nuitée dashboard)
 *
 * Reader accounts and comments (server/src/readers, server/src/comments)
 *   COMMENTS              "off" hides comments everywhere and stops new ones            (on)
 *   COMMENTS_POSTING      who may post: "readers" (any signed-in reader) or "subscribers"
 *                         (only readers whose address confirmed the morning email)      (readers)
 *   COMMENTS_TRUST_AFTER  approved comments before a reader's comments skip the queue   (3)
 *   COMMENTS_TRUST_AFTER_SUBSCRIBER  the same, for a confirmed subscriber              (1)
 *   COMMENTS_REPORTS_TO_HIDE  reports from different people that send a published
 *                         comment back to the queue                                     (3)
 *   READER_SESSION_DAYS   how long a reader stays signed in                             (90)
 *   TERMS_VERSION         the version of the terms and community guidelines readers accept
 *                         at sign-in, e.g. "2026-11-27". Change it when the text changes.
 *
 * News leads for editors (server/src/leads), from NewsData.io and/or GNews. Staff only: never shown
 * to readers, never published, never copied into stories. Each provider runs only with its key;
 * with neither key nothing is fetched and the dashboard's Leads page says "Not connected".
 *   NEWSDATA_API_KEY      key from newsdata.io (the free plan is about 200 credits a day, delayed)
 *   LEADS_BUDGET          most NewsData requests a day, kept under the plan's allowance  (150)
 *   GNEWS_API_KEY         key from gnews.io. The live site is on a paid plan (Essential: 1,000
 *                         requests a day, real time, commercial use). The Free plan (100 a
 *                         day, 12 hours late) is non-commercial only.
 *   GNEWS_DAILY_QUOTA     the account's requests a day, shared by everything that uses
 *                         the key: leads and the public headlines below                 (1000)
 *   GNEWS_BUDGET          the leads' share of that quota                                 (300)
 *   GNEWS_MAX             articles asked for per GNews request: 10 on Free, 25 on
 *                         Essential, at most 100                                         (25)
 *   LEADS_COUNTRIES       ISO codes, comma separated                (the African editions)
 *   LEADS_LANGUAGES       language codes, comma separated                             (en,fr)
 *   LEADS_INTERVAL_MIN    minutes between rounds of queries, at least 5                 (30)
 *
 * Headlines from around the web (server/src/headlines): a public panel of other outlets'
 * headlines from GNews, each linking to the original, labelled as not our reporting. On whenever
 * GNEWS_API_KEY is set (the plan is paid, so commercial use is allowed).
 *   HEADLINES             "off" stops fetching and hides the panel                         (on)
 *   GNEWS_HEADLINES_BUDGET  the headlines' share of GNEWS_DAILY_QUOTA. With GNEWS_BUDGET it
 *                         should add up to no more than the quota; the quota is enforced
 *                         across both either way                                       (650)
 *   HEADLINES_IMAGES      "off" hides the publishers' pictures (hotlinked from the outlet,
 *                         credited, never copied to our servers)                          (on)
 *   HEADLINES_FULL_TEXT_SOURCES  domains of the outlets that have given MirrorActu permission to
 *                         show their articles in full (comma separated: "example.com,
 *                         news.example.org"; subdomains are included). Their articles are then
 *                         kept and shown whole on /news/<id>, credited and linked, and read aloud
 *                         in full. GNews's terms give no rights in the articles it sends, so
 *                         there is no "all outlets" setting: list only outlets whose permission
 *                         or licence you hold. Empty: excerpts only, as before          (empty)
 *   HEADLINES_FULL_TEXT_DAYS  days a full text is kept after its headline was last seen     (30)
 *   NEWS_DETAILS          "off" stops reading publishers' metadata and Wikipedia for /news
 *                         pages (they then show GNews's data only)                        (on)
 *   NEWS_DETAILS_USER_AGENT  how the fetcher names itself to publishers and Wikipedia
 *                         (MirrorActu/1.0 (+https://mirroractu.net/how-we-work))
 *   NEWS_DETAILS_BUDGET   requests a day to publishers' sites, robots.txt included       (2000)
 *   NEWS_WIKIPEDIA_BUDGET requests a day to Wikipedia's summary API                        (300)
 *   NEWS_PREVIEW_IMAGE    "outlet" puts the outlet's picture in link previews of /news
 *                         pages; otherwise our own card                                  (ours)
 *
 * The 3D view
 *   SERVER_LOCATION       where the API runs, as "lat,lon,Label", e.g. "52.37,4.90,Amsterdam". On
 *                         Railway it is worked out from the region, so this is only needed elsewhere.
 *
 * Staff accounts, created automatically on every start (see auth.ts → syncStaff)
 *   ADMIN_EMAILS          administrators, comma separated: "Ada Obi <ada@x.com>, sam@x.com"
 *   EDITOR_EMAILS         editors, same format
 *   ADMIN_PASSWORD        first password given to accounts created this way (12+ characters).
 *                         Each person must choose their own at first sign-in.
 *   ADMIN_EMAIL           older single-administrator form; still honoured
 *   ADMIN_FORCE_RESET     "true" resets the listed accounts to ADMIN_PASSWORD on the next start.
 *                         For recovery when someone is locked out. Remove it afterwards.
 *
 * Tuning (all optional)
 *   PORT                  port to listen on                                   (4000)
 *   NODE_ENV              "production" turns on HTTPS-only cookies
 *   SESSION_DAYS          how long a sign-in lasts                            (7)
 *   LOGIN_MAX_FAILS       wrong passwords from one network before its sign-ins to that account
 *                         pause; six times as many, from anywhere, pause the account          (5)
 *   LOGIN_LOCK_MINUTES    how long the pause lasts                            (15)
 *   RATE_LIMIT_PER_MINUTE requests allowed per address per minute             (300)
 *   TRUST_PROXY           which connecting addresses may tell the API who the caller is with
 *                         X-Forwarded-For: comma separated ranges, or loopback / linklocal /
 *                         uniquelocal. The site's and dashboard's nginx (deploy/) reach the API over
 *                         a private network and replace X-Forwarded-For with the one address they
 *                         worked out; a caller anywhere else is taken at its own address.
 *                         "none" believes no header.       (loopback,linklocal,uniquelocal,100.64.0.0/10)
 *   EVENTS_RETENTION_DAYS how long readership events are kept                 (90)
 *   CORRECTIONS_RETENTION_DAYS how long a correction request is kept once handled   (365)
 *   DEMO_CONTENT          "true" loads the sample edition into an empty database, outside production
 *                         only. Old name SEED_CONTENT still honoured.  (true; ignored in production)
 *   SEED_SAMPLE           with NODE_ENV=production, the only way to load the sample edition: "true"
 *                         and an empty stories table. Never on the live site.            (false)
 *   GOOGLE_SITE_VERIFICATION  the code from Google Search Console's "HTML tag" method (only the content="..." value).
 *   BING_SITE_VERIFICATION    the code from Bing Webmaster Tools' meta tag method (msvalidate.01).
 *   INDEXNOW_KEY          8-128 letters, digits or dashes. When set, publishing, editing or removing a story
 *                         tells Bing and the other IndexNow engines at once; the key file is served at /<key>.txt.
 *   OFFERS_ENABLED        "true" accepts advertiser enquiries and lists /offers in the sitemap. Only
 *                         with real advertisers.                         (true, false in production)
 *   SECURITY_ALERTS, SECURITY_ALERT_TO, SECURITY_DIGEST, SECURITY_DIGEST_HOUR
 *                         security alert emails to administrators: read in security/settings.ts
 *   LOG_LEVEL             fatal | error | warn | info | debug                 (info in production, warn otherwise)
 */
import { fullTextDomains } from './headlines/fulltext'

const env = process.env

const int = (name: string, fallback: number, min = 1) => {
  const n = Number(env[name])
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback
}
const flag = (name: string, fallback: boolean) => (env[name] === undefined || env[name] === '' ? fallback : /^(1|true|yes|on)$/i.test(env[name]!))

export type StaffEntry = { email: string; name: string; role: 'admin' | 'editor' }

/** "Ada Obi <ada@x.com>, sam@x.com" → [{ name: 'Ada Obi', email: 'ada@x.com' }, { name: 'Sam', email: 'sam@x.com' }] */
function staffList(value: string | undefined, role: StaffEntry['role']): StaffEntry[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = entry.match(/^(.*)<([^>]+)>$/)
      const email = (m ? m[2] : entry).trim().toLowerCase()
      const local = email.split('@')[0].replace(/[._-]+/g, ' ')
      const name = (m ? m[1].trim() : '') || local.replace(/\b\w/g, (c) => c.toUpperCase())
      return { email, name, role }
    })
    .filter((s) => /^\S+@\S+\.\S+$/.test(s.email))
}

/** name@domain.tld, or "Name <name@domain.tld>" */
const validEmail = (v: string | undefined) => /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test((v?.match(/<([^>]+)>/)?.[1] ?? v ?? '').trim())

const production = env.NODE_ENV === 'production'

export const config = {
  databaseUrl: env.DATABASE_URL ?? '',
  port: int('PORT', 4000),
  production,
  siteOrigins: (env.SITE_ORIGIN ?? 'http://localhost:5173,http://localhost:8080').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
  analyticsSalt: env.ANALYTICS_SALT ?? '',
  redisUrl: env.REDIS_URL ?? '',

  resendApiKey: env.RESEND_API_KEY ?? '',
  /** The morning email sends itself each day (mail/schedule.ts). Off unless MORNING_EDITION=true. */
  morningEdition: /^(true|on|1|yes)$/i.test((env.MORNING_EDITION ?? '').trim()),
  /** Resend's shared test sender only delivers to the Resend account's own address. */
  mailFrom: env.MAIL_FROM || 'MirrorActu <onboarding@resend.dev>',
  mailFromSet: !!env.MAIL_FROM,
  // A reply address that is not a real address makes Resend refuse every email, so one that
  // does not look right is left out (replies then go to the sender) and reported instead.
  mailReplyTo: validEmail(env.MAIL_REPLY_TO) ? env.MAIL_REPLY_TO!.trim() : '',
  mailReplyToRejected: env.MAIL_REPLY_TO && !validEmail(env.MAIL_REPLY_TO) ? env.MAIL_REPLY_TO.trim() : '',
  mailNewsroomTo: (env.MAIL_NEWSROOM_TO ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^\S+@\S+\.\S+$/.test(s)),
  mailPostalAddress: (env.MAIL_POSTAL_ADDRESS ?? '').trim(),
  resendWebhookSecret: env.RESEND_WEBHOOK_SECRET ?? '',
  webTrends: !/^(off|false|0|no)$/i.test(env.WEB_TRENDS ?? ''),
  webTrendsSources: (env.WEB_TRENDS_SOURCES || 'google,gdelt,wikimedia').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  webTrendsUserAgent: env.WEB_TRENDS_USER_AGENT || 'news-trends-fetcher/1.0',
  webTrendsBudget: { google: int('WEB_TRENDS_BUDGET_GOOGLE', 1500), gdelt: int('WEB_TRENDS_BUDGET_GDELT', 1200), wikimedia: int('WEB_TRENDS_BUDGET_WIKIMEDIA', 200) } as Record<string, number>,
  /** Live sport. `football`/`basketball` are null when nothing is set up for that sport. */
  sport: (() => {
    const off = /^(off|false|0|no)$/i.test(env.SPORT ?? '')
    const apisportsKey = (env.APISPORTS_KEY ?? '').trim()
    const footballDataToken = (env.FOOTBALL_DATA_TOKEN ?? '').trim()
    // No default key: the public test key "123" is for development only and must be set on purpose.
    const thesportsdbKey = (env.THESPORTSDB_KEY ?? '').trim()
    const chosen = (env.SPORT_FOOTBALL_PROVIDER ?? '').trim().toLowerCase()
    const footballProvider =
      chosen === 'apisports' && apisportsKey ? 'apisports' : chosen === 'football-data' && footballDataToken ? 'football-data' : chosen === 'thesportsdb' && thesportsdbKey ? 'thesportsdb'
        : footballDataToken ? 'football-data' : apisportsKey ? 'apisports' : thesportsdbKey ? 'thesportsdb' : null
    const list = (v: string | undefined, fallback: string) => (v || fallback).split(',').map((s) => s.trim()).filter((s) => /^[A-Za-z0-9]{1,10}$/.test(s))
    return {
      on: !off,
      apisportsKey,
      footballDataToken,
      thesportsdbKey,
      thesportsdbLeagues: off || !thesportsdbKey ? [] : list(env.SPORT_THESPORTSDB_LEAGUES, '4387'),
      thesportsdbLive: !/^(off|false|0|no)$/i.test(env.SPORT_THESPORTSDB_LIVE ?? ''),
      thesportsdbPerMinute: int('SPORT_BUDGET_THESPORTSDB_PER_MINUTE', 100),
      footballProvider: off ? null : (footballProvider as 'apisports' | 'football-data' | 'thesportsdb' | null),
      footballLeagues: list(env.SPORT_FOOTBALL_LEAGUES, '39'),
      basketballLeagues: off || !apisportsKey ? [] : list(env.SPORT_BASKETBALL_LEAGUES, '12'),
      budget: { 'apisports-football': int('SPORT_BUDGET_APISPORTS_FOOTBALL', 92), 'apisports-basketball': int('SPORT_BUDGET_APISPORTS_BASKETBALL', 92) } as Record<string, number>,
      seasonFootball: (env.SPORT_SEASON_FOOTBALL ?? '').trim(),
      seasonBasketball: (env.SPORT_SEASON_BASKETBALL ?? '').trim(),
      analytics: !/^(off|false|0|no)$/i.test(env.SPORT_ANALYTICS ?? ''),
      thesportsdbDetails: !/^(off|false|0|no)$/i.test(env.SPORT_THESPORTSDB_DETAILS ?? ''),
      /** As set; sport/squads.ts holds it between 0 and 30 whatever is written here. */
      squadsPerDay: int('SPORT_BUDGET_THESPORTSDB_SQUADS_PER_DAY', 30, 0),
    }
  })(),
  /** Weather from MET Norway. `ready` is false when off, or in production without a User-Agent. */
  weather: (() => {
    const on = !/^(off|false|0|no)$/i.test(env.WEATHER ?? '')
    const set = (env.WEATHER_USER_AGENT ?? '').trim()
    const userAgent = set || (production ? '' : 'MirrorActu-dev/1.0 https://mirroractu.net')
    return { on, userAgent, userAgentSet: !!set, ready: on && !!userAgent }
  })(),
  /** TV listings from TVmaze. Off unless TV_LISTINGS=on: confirm TVmaze's commercial-use terms first. */
  tv: {
    on: /^(on|true|1|yes)$/i.test((env.TV_LISTINGS ?? '').trim()),
    countries: (env.TV_COUNTRIES ?? '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s)),
  },
  /** The live Flights page (server/src/flights): OpenSky Network, and fares when a provider is configured. */
  flights: (() => {
    const clientId = (env.OPENSKY_CLIENT_ID ?? '').trim()
    const clientSecret = (env.OPENSKY_CLIENT_SECRET ?? '').trim()
    const account = !!(clientId && clientSecret)
    return {
      on: !/^(off|false|0|no)$/i.test((env.FLIGHTS ?? '').trim()),
      clientId,
      clientSecret,
      statesBudget: int('OPENSKY_STATES_BUDGET', account ? 3800 : 380),
      flightsBudget: int('OPENSKY_FLIGHTS_BUDGET', account ? 3800 : 360),
      adsblol: !/^(off|false|0|no)$/i.test((env.ADSBLOL ?? '').trim()),
      adsblolKey: (env.ADSBLOL_API_KEY ?? '').trim(),
      adsblolBudget: int('ADSBLOL_BUDGET', (env.ADSBLOL_API_KEY ?? '').trim() ? 900 : 450),
      aerodataboxKey: (env.AERODATABOX_KEY ?? '').trim(),
      aerodataboxRapidKey: (env.AERODATABOX_RAPIDAPI_KEY ?? '').trim(),
      aerodataboxBudget: int('AERODATABOX_BUDGET', (env.AERODATABOX_KEY ?? '').trim() ? 1200 : 150),
      aerodataboxTtlMin: Math.max(2, int('AERODATABOX_TTL_MIN', 10)),
      travelpayoutsToken: (env.TRAVELPAYOUTS_TOKEN ?? '').trim(),
      travelpayoutsMarker: (env.TRAVELPAYOUTS_MARKER ?? '').trim(),
      faresCurrency: /^[a-z]{3}$/i.test((env.FARES_CURRENCY ?? '').trim()) ? env.FARES_CURRENCY!.trim().toLowerCase() : 'usd',
      faresTtlH: int('FARES_TTL_H', 6),
    }
  })(),
  /** Hotel search (server/src/hotels): Nuitée's LiteAPI. Off without a key. */
  hotels: {
    key: (env.LITEAPI_KEY ?? '').trim(),
    whitelabel: /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test((env.LITEAPI_WHITELABEL ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')) ? env.LITEAPI_WHITELABEL!.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase() : '',
    currency: /^[a-z]{3}$/i.test((env.HOTELS_CURRENCY ?? '').trim()) ? env.HOTELS_CURRENCY!.trim().toUpperCase() : 'USD',
    dailySearches: int('HOTELS_DAILY_SEARCHES', 400),
    dailyDetails: int('HOTELS_DAILY_DETAILS', 600),
    nationality: /^[a-z]{2}$/i.test((env.HOTELS_NATIONALITY ?? '').trim()) ? env.HOTELS_NATIONALITY!.trim().toUpperCase() : 'US',
    margin: (env.LITEAPI_MARGIN ?? '').trim() && Number.isFinite(Number(env.LITEAPI_MARGIN)) && Number(env.LITEAPI_MARGIN) >= 0 && Number(env.LITEAPI_MARGIN) <= 50 ? Number(env.LITEAPI_MARGIN) : null,
  },
  /** News leads for the dashboard (server/src/leads). Each provider is off without its key. */
  leads: {
    /** NewsData.io. */
    apiKey: (env.NEWSDATA_API_KEY ?? '').trim(),
    budget: int('LEADS_BUDGET', 150),
    /** GNews (gnews.io). */
    gnews: {
      apiKey: (env.GNEWS_API_KEY ?? '').trim(),
      /** The whole account's requests a day, whoever makes them (see leads/usage.ts). */
      quota: int('GNEWS_DAILY_QUOTA', 1000),
      /** The leads engine's share of the quota. */
      budget: int('GNEWS_BUDGET', 300),
      max: Math.min(100, int('GNEWS_MAX', 25)),
    },
    /** Empty means the African country editions (see leads/providers.ts). */
    countries: (env.LEADS_COUNTRIES ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^[a-z]{2}$/.test(s)),
    languages: (env.LEADS_LANGUAGES || 'en,fr').split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^[a-z]{2,3}$/.test(s)).slice(0, 5),
    intervalMin: int('LEADS_INTERVAL_MIN', 30, 5),
  },
  /** Headlines from around the web (server/src/headlines), from GNews. Uses the GNews key above. */
  headlines: {
    on: !/^(off|false|0|no)$/i.test((env.HEADLINES ?? '').trim()),
    budget: int('GNEWS_HEADLINES_BUDGET', 650),
    /** GNews searches a day for reader searches our own database cannot answer well (results are then kept). */
    searchBudget: int('GNEWS_SEARCH_BUDGET', 150),
    /** The publisher's picture with each headline (a link to the outlet's own file, credited). "off" hides them. */
    images: !/^(off|false|0|no)$/i.test((env.HEADLINES_IMAGES ?? '').trim()),
    /**
     * Outlets whose articles may be shown in full on /news/<id>: their domains, lower case, without
     * www. Empty (the default): no article's text is kept or shown, only the short excerpt.
     */
    fullText: fullTextDomains(env.HEADLINES_FULL_TEXT_SOURCES).allowed,
    /** Entries of HEADLINES_FULL_TEXT_SOURCES that were refused (a public suffix, a shared platform, not a domain), with why. Logged at start. */
    fullTextRefused: fullTextDomains(env.HEADLINES_FULL_TEXT_SOURCES).refused,
    /** Days an article's full text is kept after its headline was last seen in a list. */
    fullTextDays: int('HEADLINES_FULL_TEXT_DAYS', 30, 1),
  },
  /**
   * A headline's page made complete (server/src/headlines/publisher.ts, wiki.ts): the publisher's own
   * metadata about its article (never its text), and Wikipedia's summaries for context.
   */
  newsDetails: {
    on: !/^(off|false|0|no)$/i.test((env.NEWS_DETAILS ?? '').trim()),
    userAgent: (env.NEWS_DETAILS_USER_AGENT ?? '').trim() || 'MirrorActu/1.0 (+https://mirroractu.net/how-we-work)',
    /** Requests a day to publishers' sites (article pages and robots.txt together). */
    budget: int('NEWS_DETAILS_BUDGET', 2000),
    /** Requests a day to Wikipedia's summary API. */
    wikiBudget: int('NEWS_WIKIPEDIA_BUDGET', 300),
    /** Link previews of /news pages: our own card (default) or the outlet's picture ("outlet"). */
    previewImage: (env.NEWS_PREVIEW_IMAGE ?? '').trim().toLowerCase() === 'outlet' ? 'outlet' : 'ours',
  },
  /** Where the API runs, for the dashboard's 3D view: "lat,lon,Label". Worked out from Railway's region if not set. */
  serverLocation: env.SERVER_LOCATION ?? '',
  serverRegion: env.RAILWAY_REPLICA_REGION ?? '',
  // Reader accounts and comments.
  comments: !/^(off|false|0|no)$/i.test(env.COMMENTS ?? ''),
  commentsPosting: (env.COMMENTS_POSTING === 'subscribers' ? 'subscribers' : 'readers') as 'readers' | 'subscribers',
  /**
   * Off (the default): a comment is published at once unless the automatic filter flags it (a word
   * list, links, addresses, shouting, threats, spam), and only flagged comments wait for a person.
   * COMMENTS_PREMODERATION=on brings back the earlier rule on top: every comment from a reader who is
   * not yet trusted, and every comment on a high-risk story, waits for a moderator.
   */
  commentsPremoderation: /^(on|true|1|yes)$/i.test((env.COMMENTS_PREMODERATION ?? '').trim()),
  commentsTrustAfter: int('COMMENTS_TRUST_AFTER', 3),
  commentsTrustAfterSubscriber: int('COMMENTS_TRUST_AFTER_SUBSCRIBER', 1),
  commentsReportsToHide: int('COMMENTS_REPORTS_TO_HIDE', 3),
  readerSessionDays: int('READER_SESSION_DAYS', 90),
  termsVersion: (env.TERMS_VERSION || '2026-11-27').trim().slice(0, 40),
  ratesUrl: env.RATES_URL || 'https://open.er-api.com/v6/latest/USD',
  adminOrigins: (env.ADMIN_ORIGIN ?? 'http://localhost:8081,http://localhost:5173').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
  adminGatewayKey: env.ADMIN_GATEWAY_KEY ?? '',

  /** Everyone who should have an account. Administrators win if an address is in both lists. */
  staff: [...staffList([env.ADMIN_EMAILS, env.ADMIN_EMAIL].filter(Boolean).join(','), 'admin'), ...staffList(env.EDITOR_EMAILS, 'editor')].filter(
    (s, i, all) => all.findIndex((x) => x.email === s.email) === i
  ),
  adminPassword: env.ADMIN_PASSWORD ?? '',
  adminForceReset: flag('ADMIN_FORCE_RESET', false),

  sessionDays: int('SESSION_DAYS', 7),
  loginMaxFails: int('LOGIN_MAX_FAILS', 5),
  loginLockMinutes: int('LOGIN_LOCK_MINUTES', 15),
  rateLimitPerMinute: int('RATE_LIMIT_PER_MINUTE', 300, 10),
  trustProxy: (() => {
    const v = (env.TRUST_PROXY ?? '').trim()
    if (/^(none|off|false|0)$/i.test(v)) return false
    return v || 'loopback,linklocal,uniquelocal,100.64.0.0/10'
  })() as string | false,
  eventsRetentionDays: int('EVENTS_RETENTION_DAYS', 90),
  correctionsRetentionDays: int('CORRECTIONS_RETENTION_DAYS', 365, 30),
  /**
   * Sample content. Outside production DEMO_CONTENT (old name SEED_CONTENT) decides, on by default.
   * In production DEMO_CONTENT and SEED_CONTENT are ignored: only an explicit SEED_SAMPLE=true loads
   * it, so a leftover variable can never refill the live site's empty stories table with the sample.
   */
  demoContent: production ? flag('SEED_SAMPLE', false) : flag('DEMO_CONTENT', flag('SEED_CONTENT', true)),
  /** Advertiser offers and enquiries: off in production until there are real advertisers. */
  offersEnabled: flag('OFFERS_ENABLED', !production),
  /** Search engines: site-ownership codes for <head>, and the IndexNow key (Bing, Yandex, Seznam, Naver). */
  seo: {
    googleVerification: (env.GOOGLE_SITE_VERIFICATION ?? '').trim().replace(/[^A-Za-z0-9_-]/g, ''),
    bingVerification: (env.BING_SITE_VERIFICATION ?? '').trim().replace(/[^A-Za-z0-9_-]/g, ''),
    indexNowKey: /^[A-Za-z0-9-]{8,128}$/.test((env.INDEXNOW_KEY ?? '').trim()) ? env.INDEXNOW_KEY!.trim() : '',
  },
  logLevel: env.LOG_LEVEL || (production ? 'info' : 'warn'),
}

export function checkConfig() {
  const problems: string[] = []
  // Never fatal: a refused entry only means that outlet's articles stay as excerpts.
  for (const r of config.headlines.fullTextRefused) console.warn(`HEADLINES_FULL_TEXT_SOURCES: "${r.entry}" is ignored: ${r.why}.`)
  if (config.headlines.fullText.length) console.log(`Headlines: articles shown in full for ${config.headlines.fullText.length} listed outlet domain(s): ${config.headlines.fullText.join(', ')}`)
  if (!config.databaseUrl) problems.push('DATABASE_URL is not set')
  if (config.production && !env.SITE_ORIGIN) problems.push('SITE_ORIGIN must be set in production')
  if (config.production && config.analyticsSalt.length < 16) problems.push('ANALYTICS_SALT must be set (16+ characters) in production')
  if (config.production && !env.ADMIN_ORIGIN) problems.push('ADMIN_ORIGIN must be set in production (the address of the staff dashboard)')
  if (config.production && config.adminGatewayKey.length < 32) problems.push('ADMIN_GATEWAY_KEY must be set (32+ characters) in production')
  if (config.production && config.adminOrigins.some((o) => config.siteOrigins.includes(o))) problems.push('ADMIN_ORIGIN must be a different address from SITE_ORIGIN')
  if (config.staff.length && config.adminPassword.length < 12) problems.push('ADMIN_PASSWORD needs at least 12 characters when ADMIN_EMAILS or EDITOR_EMAILS is set')
  if (config.production && /^(password|changeme|admin)/i.test(config.adminPassword)) problems.push('ADMIN_PASSWORD is too easy to guess')
  // Placeholder values from docker-compose.yml and the example files never protect a live site.
  // Logged loudly for now rather than refusing to start (STRICT_CONFIG=true makes them fatal), so a
  // weak value already in Railway cannot take the site down on deploy.
  const weak: string[] = []
  const placeholder = /change-?me|dev-only|example|^(.)\1+$/i
  if (config.production && placeholder.test(config.analyticsSalt)) weak.push('ANALYTICS_SALT is a placeholder: set a long random value (openssl rand -hex 32)')
  if (config.production && placeholder.test(config.adminGatewayKey)) weak.push('ADMIN_GATEWAY_KEY is a placeholder: set a long random value (openssl rand -hex 32)')
  if (config.production && config.adminGatewayKey && config.adminGatewayKey === config.analyticsSalt) weak.push('ADMIN_GATEWAY_KEY and ANALYTICS_SALT must be different values')
  if (config.production && /:(mirroractu-dev-only|password|postgres)@/.test(config.databaseUrl)) weak.push('DATABASE_URL uses a development or default password')
  if (config.production && [...config.siteOrigins, ...config.adminOrigins].some((o) => /^http:\/\/(?!localhost|127\.)/.test(o))) weak.push('SITE_ORIGIN and ADMIN_ORIGIN must be https:// addresses in production')
  if (weak.length) {
    if (/^(1|true|yes|on)$/i.test((process.env.STRICT_CONFIG ?? '').trim())) problems.push(...weak)
    else for (const w of weak) console.warn(`SECURITY WARNING: ${w}`)
  }
  if (config.production && !config.redisUrl) console.warn('REDIS_URL is not set: rate limits are counted per API instance, not shared.')
  if (config.production && !config.demoContent && (flag('DEMO_CONTENT', false) || flag('SEED_CONTENT', false))) console.warn('DEMO_CONTENT / SEED_CONTENT is set but ignored in production: the sample edition is never loaded on the live site (SEED_SAMPLE=true is the only override). Remove the variable.')
  if (config.production && config.demoContent) console.warn('SEED_SAMPLE=true: the SAMPLE edition will be loaded if the stories table is empty. Never on the live site.')
  if (config.production && config.resendApiKey && !env.MAIL_FROM) console.warn('MAIL_FROM is not set: email is going out from Resend\'s test sender, which only reaches your own Resend address.')
  if (config.mailReplyToRejected) console.warn(`MAIL_REPLY_TO ("${config.mailReplyToRejected}") is not a valid email address and is being ignored. Replies will go to MAIL_FROM.`)
  if (config.resendApiKey && env.MAIL_FROM && !validEmail(env.MAIL_FROM)) console.warn(`MAIL_FROM ("${env.MAIL_FROM}") does not contain a valid email address. Resend will refuse to send.`)
  if (problems.length) {
    console.error('Cannot start:\n - ' + problems.join('\n - '))
    process.exit(1)
  }
}
