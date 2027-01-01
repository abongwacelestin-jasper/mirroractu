# MirrorActu

The MirrorActu website: React 18, React Router 6, Tailwind CSS 4, framer-motion, TypeScript, built with Vite.

## Run it

```
npm install
npm run dev         # http://localhost:5173
npm run build       # production build in dist/
npm run typecheck   # TypeScript check
```

When hosting the build, serve `index.html` for unknown paths so deep links such as
`/story/<slug>` load.

**Before the site goes live**, work through *Going live* at the end of this file.

## The backend

The site has its own API and database. `server/` is a Node (Fastify) API backed by Postgres; the website loads
its edition from it at start-up. In production nothing is invented: an empty database shows empty pages that say
so, and if the API cannot be reached the site shows the last edition saved in the browser, or "Can't reach
MirrorActu". In development (or a build with `VITE_DEMO=true`) a sample edition stands in, labelled "Sample data".

```
docker compose up -d db api      # database + API on http://localhost:4000
npm run dev                      # the site on :5173, with /api forwarded to the API
```

If port 4000 is taken, run the API on another port (`PORT=4411`) and start the site with
`API_PROXY_TARGET=http://localhost:4411 npm run dev`.

The first start creates the tables, loads the sample edition when not in production (`DEMO_CONTENT`), and creates the first administrator
from `ADMIN_EMAIL` / `ADMIN_PASSWORD`. The dashboard is at **`/admin`**.

### Getting in

- **Readers** need no account to read. Saved stories, likes and their edition stay in their browser. To
  **comment** they sign in with a link sent by email (no password) at `/account`. See *Reader accounts and comments*.
- **Staff** sign in at the **dashboard, which is a separate website** with its own address (locally
  `http://localhost:8081`; in development also `http://localhost:5173/admin`). The public site has no dashboard
  and no staff sign-in. See *The dashboard is a separate site* below.
- **Accounts are created for you.** List people in `ADMIN_EMAILS` and `EDITOR_EMAILS` and give a first password
  in `ADMIN_PASSWORD`. Each time the API starts, anyone listed who has no account gets one. At their first
  sign-in the dashboard makes them choose their own password before anything else opens.
- Existing accounts are never changed by a restart: passwords are left alone and nobody is demoted or removed.
- **Locked out?** Set `ADMIN_FORCE_RESET=true`, restart, sign in with `ADMIN_PASSWORD`, then remove the variable.
- **A code by email after the password.** When email is connected, the dashboard asks for a six-digit code sent to
  the member of staff before it opens (`server/src/staffCode.ts`). Inbox unreachable? Set `STAFF_SIGNIN_CODE=off`
  on the API and restart; set it back afterwards.
- **One account by hand**, with a one-time password printed once:
  `docker compose exec api node /opt/mirroractu/api/dist/create-admin.js ada@example.com "Ada Obi" admin`
- **Remove the old sample content** that earlier versions loaded (a dry run unless you add `--yes`; anything an
  editor changed is kept): `docker compose exec api node /opt/mirroractu/api/dist/purge-sample.js --yes`,
  or `cd server && DATABASE_URL=… npm run purge-sample -- --yes`. The dashboard has the same action under **Edition**.
- Administrators can also add staff from the dashboard (**Staff**).

Every API setting is listed with its default in `server/.env.example`.

### The dashboard is a separate site

One codebase builds two websites, chosen by `APP_TARGET` at build time (`src/lib/target.ts`):

| Build | Contains | Server config |
|---|---|---|
| `site` (default) | The public site only. No dashboard route, code or link; `/admin` is "Not found" | `deploy/nginx.site.conf.template`: answers 404 to `/api/v1/auth/*` and `/api/v1/admin/*` and strips any gateway key a visitor sends |
| `admin` | The dashboard only, at the root of its own address | `deploy/nginx.admin.conf.template`: adds `ADMIN_GATEWAY_KEY` to forwarded requests, strict content policy, no framing, no indexing |

The API answers sign-in and dashboard requests only if they carry `ADMIN_GATEWAY_KEY` (otherwise "not found") and,
for changes, only from `ADMIN_ORIGIN`. So the single way in is dashboard address → its server → API.
With no `APP_TARGET` (`npm run dev`) both run together, with the dashboard under `/admin`.

### API (`/api/v1`)

| Endpoint | What it does |
|---|---|
| `GET /bootstrap` | The whole edition in one request: stories, sections, graphics, calendar, trend topics |
| `GET /stories`, `GET /stories/:slug` | Stories, filterable by `desk` and `q` |
| `GET /trends?country=RW` | Today's trends at three levels: the country, its region, global. Ranked by stories about the place, wire activity and what measured readers there open. Without a country: global only |
| `GET /geo` | The reader's country, when the host or CDN supplies it (`CF-IPCountry`, `x-vercel-ip-country`, `x-country-code`) |
| `GET /place` | The reader's town, when the host or CDN names it (`CF-IPCity` with `CF-IPLatitude`/`CF-IPLongitude`, `x-vercel-ip-city`, or your own `x-city`/`x-latitude`/`x-longitude`); `null` otherwise. Never stored or logged |
| `GET /wire`, `GET /wire/stream` | The live wire; the stream pushes each update the moment it is filed |
| `POST /subscribe`, `/corrections`, `/enquiries` | The three reader forms. Each sends email (see *Email*) |
| `POST /subscribe/confirm`, `/unsubscribe`, `GET /subscription` | Used by the page the email links open; the token in the link is the proof |
| `POST /unsubscribe/one-click` | The mail program's own Unsubscribe button (RFC 8058) |
| `POST /hooks/resend` | Signed webhook from Resend: bounces and spam complaints |
| `GET /rates` | Exchange rates against the US dollar, for prices in the reader's currency |
| `GET /sport` | League tables, fixtures and live scores, from stored data only (`configured: false` when no provider is set) |
| `GET /sport/analytics?comp=`, `GET /sport/match?comp=&id=` | Form, splits, position history, projection, scorers, head to head; one match's centre. Stored data only |
| `GET /video/likes?ids=a,b`, `POST /video/item/:id/like` | Likes on the Watch feed: the count per video (and, with `X-Device-Id` or a signed-in reader, which of them the caller liked); like a video or take the like back with `{ on, device }` (see *Watch*) |
| `POST /account/signin`, `/account/verify`, `/account/signout` | Reader sign-in by emailed link |
| `GET`, `PATCH`, `DELETE /account/me`, `GET /account/export`, `GET /account/comments` | The reader's own account: display name, their data as JSON, their comments and appeals, deletion |
| `GET /stories/:key/comments`, `POST /stories/:key/comments` | Published comments with their replies; post a comment or reply |
| `PATCH`, `DELETE /comments/:id`, `POST /comments/:id/report`, `/appeal` | Edit (10 minutes) or delete your own, report anyone's, appeal a removal |
| `POST /events` | A story view, sent only for readers who allowed measurement |
| `POST /auth/login`, `/auth/logout`, `GET /auth/me`, `POST /auth/password` | Staff sign-in |
| `/admin/…` | Dashboard: overview and analytics, stories, edition settings, wire, corrections, enquiries, comments and readers, subscribers, sport status, staff, audit log, removing sample content |

### Dashboard

Layout: navigation on the left, the page in the middle, and a live **Now** rail on the right (the wire with a
quick-file box, what needs an editor, today's trends, service status). Below 1280px the rail opens from the *Now*
button in the top bar, sliding up from the bottom on phones; below 1024px navigation becomes a bottom bar and a menu.
The code is in `src/admin/`: `AdminApp.tsx` (sign-in, shell, rail), `views.tsx` (the pages), `ui.tsx` (the design kit).

- **Overview**: readers and views, a 14-day chart, most-read stories, readers by country and language, and the trends ranking with its score.
- **Stories**: create, edit, publish and unpublish. A story's address never changes when its headline does.
- **Edition**: the front-page lead, The Brief, the *Coming up* dates, key figures, and trend and search topics.
  Left empty, the site works them out from the newest stories or hides them. Also *Remove sample content*.
- **Live wire**: file an update and it reaches every open page at once.
- **Inbox**: corrections from readers (with a status for each) and offer enquiries.
- **Comments**: the moderation queue (waiting, reported, appeals, published, rejected, removed), readers
  (mute, ban, trust), comments open / closed / off per story, and the filter words.
- **Subscribers**: morning-email sign-ups; administrators can export a CSV.
- **Staff** and **Audit log** (administrators): add or switch off accounts, and see who changed what.

Two roles: **editor** (stories, wire, inbox) and **administrator** (everything).

### Security

- Passwords are hashed with scrypt; sessions are random tokens in an httpOnly cookie and only their hash is stored.
- Five wrong passwords lock an account for fifteen minutes; sign-in and the forms are rate limited.
- Requests that change data must come from the site's own address (`SITE_ORIGIN`), which stops other websites acting for a signed-in editor.
- Every input is validated, every query is parameterised, request bodies are capped at 64 KB, and errors never expose internals.
- The database is not exposed outside the container network. The API and web containers run as non-root on read-only file systems.
- Readership stores no IP address: visitors are a daily hash that cannot be reversed, events are dropped after 90 days, and Global Privacy Control is honoured.
- Every dashboard change is written to the audit log, including every moderation decision.
- Readers sign in with single-use links that last 15 minutes; only hashes of links and sessions are stored, in a
  cookie of their own (`ma_reader`). The sign-in answer is the same whether or not an address has an account.
- Comments are plain text only. Comment text never goes into a shared cache or onto the live connection, and the
  addresses of commenters are never shown. Sport and other provider keys stay on the server.
- **Web server headers** (`deploy/nginx.*.conf.template`). Every response carries a Content-Security-Policy,
  HSTS (one year, subdomains), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy`, `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy`. Set them in the
  `server` block only: nginx drops every server-level `add_header` from a `location` that has one of its own,
  which is why caching is chosen by a `map` and not per location.
- **Content-Security-Policy.** No inline script runs unless it carries the page's nonce. Vite writes the placeholder
  `MA_CSP_NONCE` on every script it emits (`html.cspNonce` in `vite.config.ts`) and nginx swaps it for a fresh
  random value (`$request_id`) per request. On the public site the only other script sources are named one by
  one: Cloudflare's visitor statistics (Cloudflare adds it to each page), Google Translate, and Google's adverts
  and video adverts when a reader allows them. Pictures may come from any https address (outlets' own pictures).
  The dashboard allows no other site's scripts at all. A new third-party
  script, frame or API needs its address added to the policy, or the browser blocks it (the console says which).
- **The reader's address.** Cloudflare, then Railway's edge, then nginx, then the API. nginx takes the address
  from `X-Real-IP` (written by Railway's edge), or from `CF-Connecting-IP` only when the request really came
  from one of Cloudflare's addresses (the list is in the templates: check it against
  https://www.cloudflare.com/ips once a year), and sends the API that single address in `X-Forwarded-For`. The
  API believes `X-Forwarded-For` only from a private-network address (`TRUST_PROXY`), so a caller cannot
  choose its own address to dodge rate limits. Rate limits count an IPv6 caller by its /64.
- **Rate limits** are applied twice: generously by nginx at the door (all API calls, anything that changes data,
  and, more tightly, sign-in, codes and the forms that send email), and per route by the API.
- **Logs** keep no query strings (search words, the one-time `?t=` links in emails), cookies or keys.
- **API answers** are `Cache-Control: no-store` unless a route says otherwise, and always when they set a cookie.
- **Production refuses to start** without `SITE_ORIGIN`, `ADMIN_ORIGIN` (https), a 16+ character
  `ANALYTICS_SALT` and a 32+ character `ADMIN_GATEWAY_KEY` that are not placeholders, or with the development
  database password. Make secrets with `openssl rand -hex 32`.
- Hidden files, source maps and source files answer 404, and the image build fails if a source map is in it.
  `.env` files are never sent to the image build (`.dockerignore`).

Not built yet: password reset for staff by email, two-factor sign-in, and automatic database backups.

## Deploy with Docker

Four containers: `web` (the public site, port 8080), `admin` (the staff dashboard, port 8081), `api` (Node) and `db` (Postgres).

```
cp deploy/env.example .env          # set the passwords and SITE_ORIGIN
docker compose up -d --build        # build and start on http://localhost:8080
docker compose logs -f web          # watch it
docker compose down                 # stop it
```

Or without Compose: `docker build -t mirroractu .` then `docker run -d -p 8080:8080 mirroractu` (add `-e APP_TARGET=admin` or `-e APP_TARGET=api` for the other roles).

| File | What it does |
|---|---|
| `Dockerfile` | One image for the site, the dashboard and the API. `APP_TARGET` (`site`, `admin` or `api`) chooses the role when a container starts; `deploy/start.sh` does the choosing |
| `deploy/nginx.site.conf.template`, `deploy/nginx.admin.conf.template` | Sends every page address (including `/fr/…`) to the app, caches hashed assets for a year and media for a week, never caches `index.html`, adds security headers, answers `/healthz` |
| `docker-compose.yml` | The three services, on read-only file systems with no extra privileges, restarting unless stopped |
| `railway.json` | Tells Railway to build from the Dockerfile and check `/healthz` |
| `deploy/env.example` | The settings, all optional. They are baked in at build time, so rebuild after changing them |

On a server:

1. Install Docker, clone the repository, `cp deploy/env.example .env`, then `docker compose up -d --build`.
2. Put HTTPS in front of port 8080: a managed load balancer, Cloudflare, or a reverse proxy such as Caddy or Traefik
   on the same machine. The container itself speaks plain HTTP.
3. To update: `git pull && docker compose up -d --build`.

### Railway

**The complete Railway guide is in [`RAILWAY.md`](RAILWAY.md)**: five services (Postgres, Redis, `api`, `web`, `admin`),
every variable, how the services connect, custom domains, a check that the dashboard is locked, and troubleshooting.

Railway does not tell the app which country a reader is in, so editions use the device time zone there. For
IP-accurate editions put Cloudflare in front of the Railway domain (it sends `CF-IPCountry`), or set `VITE_GEO_ENDPOINT`.

**Reader's country**: if Cloudflare in front sends `CF-IPCountry`, nginx passes it to the app and editions become
IP-accurate (`X-Vercel-IP-Country` and `X-Country-Code` are blanked by nginx: a caller could send them itself). Without it, the device time zone is used.

**Reader's town**: the weather is for the reader's town when it is known (`src/lib/place.ts`, towns in `src/data/towns.ts`).
Railway does not name a town either. With Cloudflare in front, turn on the managed transform "Add visitor location
headers" (Rules → Transform Rules → Managed Transforms) and the API reads `CF-IPCity`, `CF-IPLatitude` and
`CF-IPLongitude` (`server/src/place.ts`). Without it no town is guessed: readers see the edition's city until they
pick a town or press "Use my location" in the top bar. The town is kept in the reader's browser only.

## Folder structure

```
index.html                 page shell and the first-load splash (logo, wordmark, progress bar)
public/                    favicon, manifest, service worker, offline page; brand/ (logo), icons/ (app icons), media/ (photos, video)
Dockerfile, docker-compose.yml, deploy/   container build, web server config, settings template
server/                    the API: Fastify + Postgres (routes, sign-in, migrations, first-run content)
  src/sport/               live sport: providers, the fetching engine (budgets, live push), the board, analytics, routes
  src/readers/, comments/  reader accounts and sessions; comments, the filter and moderation
  src/purge-sample.ts      removes old sample content from the command line
src/
  main.tsx                 entry: router + render
  App.tsx                  route table; every page except the front page is code-split
  styles/index.css         Tailwind import and theme tokens (colours, fonts, easing)
  pages/                   one file per route
    HomePage  SectionPage  StoryPage  BriefPage  AgendaPage
    LivePage  SavedPage  StandardsPage  LegalPage  NotFoundPage
    AccountPage (reader account, /account/verify)  CommunityPage (community guidelines)
  components/
    layout/                Layout (owns every modal and popup), Masthead, LanguageMenu, TabBar (phones), Footer, SearchDialog
    brand/                 Logo, AnimatedLogo
    loading/               BrandSplash, PageSkeleton, Bone
    ads/                   AdSlot, AnchorAd, AdInfoModal, AdTag
    live/                  LiveFeed (LiveBar, LiveWire, MarketTicker, LiveAlert), LiveHub (data modules)
    overlays/              Modal, Popups (cookies, welcome, newsletter, correction), HousePromo, Toast, CorrectionForm
    search/                SearchPanel (shared by the search dialog and /search)
    media/                 VideoPlayer (poster, play, optional Google pre-roll)
    feed/                  Feed (For you / Following / Latest, new-updates prompt, endless scroll),
                           FeedCard, Rails (your edition, desks to follow, happening now)
    sport/                 SportHub (live scoreboard, league table, match centre, team view, analytics, SVG charts)
    comments/              Comments (thread, composer, report, block), SignInDialog
    story/                 StoryParts (cards, rows, Confirmed / Still open ledger), Viz (charts),
                           StoryImage (photos and video with credits)
    ui/                    Container, Button, TextLink, Pill, PageHeader and other basics
  admin/                   the staff dashboard at /admin (edition.tsx: Edition; moderation.tsx: Comments)
  data/
    index.ts               typed data access and helpers: the seam to swap for a CMS / API
    snapshot.ts            the sample edition (demo mode only; production builds swap in snapshot.empty.ts)
    sample.ts              loads the sample edition in demo mode
    trends.ts              trending subjects and trending videos
    countries.ts           editions, time-zone map, which countries each story is about
    offers.ts              advertisers and their offers, by category (flights, stays, events, banking)
    media.ts               photos and videos per story; media.generated.ts holds the credit list
  live/
    feed.ts                live feed store: the wire from the API (simulated wire and quotes in demo mode only)
    sport.ts               useSport(): the scoreboard, refreshed by the live connection
  lib/
    search.ts              search index, scoring, filters and search URLs
    demo.ts                DEMO: development, or a build with VITE_DEMO=true
    features.ts            HOUSE_ADS, OFFERS, PARTNER_PROMO switches
    reader.ts              useReader(): the signed-in reader, if any
    consent.ts             the reader's privacy choice and what it gates
    google.ts              Google AdSense and IMA video adverts, switched on by env variables
    edition.ts             the reader's country edition (choice, geo lookup, time zone)
    translate.ts           language in the address (/fr/…), hreflang links, Google translation
    store.ts               saved stories, followed desks, read history, text size, consent (localStorage)
    share.ts               share sheet or copy link
    api.ts                 client for the MirrorActu API (/api/v1)
    meta.ts                page title and share tags for each route
    pwa.ts                 service worker registration, install and update state
    actions.ts             useSiteActions(): open search, newsletter, cookie settings, advert info, corrections
    reveal.ts              scroll-reveal observer for `data-reveal` elements
    boot.ts                fades out the index.html splash once the app has mounted
    preview.ts             pins a UI state (splash, skeleton, popup) for tests
```

Imports use the `@/` alias for `src/`, e.g. `import { AdSlot } from '@/components/ads/AdSlot'`.

## Routes

Every route below also exists under a language prefix: `/fr/trends`, `/sw/story/…`, `/en/brief`.
An address with no prefix is English. See *Language in the address*.

| URL | Page |
|---|---|
| `/` | Front page |
| `/:sectionId` | Section: `world`, `africa`, `business`, `tech`, `climate`, `health`, `culture`, `sport` |
| `/story/:slug` | Story, e.g. `/story/cop31-opens-in-antalya-as-scientists-warn-of-a-1-5-c-overshoot`. Old id links (`/story/s-cop31`) redirect to the slug |
| `/brief` | The Brief |
| `/coming-up` | Calendar |
| `/live` | Live data |
| `/saved` | Saved stories (stored in localStorage) |
| `/how-we-work` | Standards: `#about`, `#pipeline`, `#tiers`, `#sources`, `#ai`, `#corrections`, `#advertising`, `#live-data`, `#faq`, `#status` |
| `/trends` | Today's trends and video trends. `?v=<video id>#video` opens on a video |
| `/watch` | Watch: broadcasters' news videos one to a screen (only while the edition has videos). `?show=latest`, `live`, `following` or a desk (`sport`); `?by=<channel id>` one broadcaster; `?v=<video id>` opens on a video |
| `/news/:id` | A headline from another outlet: its summary, picture and a link to the original (not indexed; see *Headlines from around the web*) |
| `/search` | Search results. The address is the search: `?q=cop31&desk=climate&type=videos&from=2026-11-01&sort=newest&open=1` |
| `/account`, `/account/verify` | The reader's account; the page the sign-in link opens |
| `/community` | Community guidelines for comments |
| `/offers`, `/offers/:category` | Advertiser offers (only with `VITE_HOUSE_ADS=true`): `flights`, `stays`, `events`, `banking` |
| `/offers/:category/:offer` | One offer: photo, details, what is included, enquiry form |
| `/legal` | Legal notice, privacy and terms, picture credits at `#credits` |

## The feed and the reader's edition

The front page is built to feel personal without accounts. Everything is stored in the browser (a reader account
is only for commenting).

- **Welcome**: first visit, after the cookie choice, readers pick the desks they care about.
- **Feed**: *For you* puts unread stories from followed desks first; *Following* shows only those desks; *Latest* is everything.
- **New updates**: wire items that arrive while reading wait behind a "Show new updates" button.
- **Actions on every story**: Like, Save, Share and Hide. Likes nudge that desk up *For you*; there are no public counts.
- **Our own promo**: after about 35 seconds `HousePromo` rises from the bottom with the animated logo and offers the one thing the reader has not done yet. It rests for a day once closed.
- **Progress**: stories are marked read when opened; The Brief shows "3 of 8 read"; story pages end with *Keep reading*.

## Pictures and video

Photos are freely licensed file photos from Wikimedia Commons (public domain, CC0, CC BY, CC BY-SA),
stored in `public/media`. Each is captioned "File photo" with its credit and licence, and all are
listed at `/legal#credits`. The video is a public-domain NASA visualisation. To add or change one,
edit `src/data/media.generated.ts` (photos) or `VIDEOS` in `src/data/media.ts`.

## Trends, video and Google adverts

- **Trends** (`/trends`, `src/live/trends.ts`): subjects ranked by stories filed plus live wire activity. It is
  coverage, not audience data: there is no analytics behind it yet. A centred popup offers the top five once a day.
- **Video trends**: public-domain and Creative Commons footage in `public/media`, listed in `src/data/trends.ts`.
- **Google video adverts**: `VideoPlayer` runs one pre-roll through Google's IMA SDK when `VITE_IMA_AD_TAG` is set.
  `npm run dev` uses Google's public *sample* tag (`.env.development`) so it can be seen working; it earns nothing.
  For production put your own Google Ad Manager tag in the host's environment settings.
- **Google display adverts**: set `VITE_ADSENSE_CLIENT` and the four `VITE_ADSENSE_SLOT_*` ids (see `.env.example`)
  and every ad slot is filled by AdSense instead of the placeholder creatives.
- **Consent**: Google adverts load only for readers who allowed *Advertising by Google*. Everyone else sees the
  house adverts and videos play with no pre-roll. If Google's script is blocked, the same fallback applies.
- **Flights reference**: `AIRLINES` in `src/data/offers.ts` lists real airlines at Kigali with aircraft photos. It is
  labelled as reference, not advertising, and carries no prices.

## The app (PWA)

MirrorActu installs to a phone or computer like an app, from the browser.

- **Files**: `public/manifest.webmanifest` (name, colours, icons, four shortcuts, two screenshots), `public/sw.js`
  (the service worker), `public/offline.html`, icons in `public/icons/`.
- **Offline**: the last edition, pages already opened, photos and fonts are kept on the device, so the site
  opens and reads without a connection. The dashboard, sign-in, forms and Google services are never cached.
- **Install**: `InstallPrompt` (in `components/overlays/AppPrompts.tsx`) is our own invitation, shown after a
  reader has spent a little time on the site, and from *Get the app* in the footer. iPhone and iPad get the
  two-tap instructions, since they have no install dialog.
- **Updates**: when a new version has downloaded, a bar offers *Refresh now*.
- The service worker only runs in a production build, so test it on the Docker site (port 8080), not `npm run dev`.

## Logo

The symbol is one file, `public/brand/mark.svg`. Replace it and the logo changes across the masthead, footer,
dialogs, dashboard and offline page. `public/brand/` also has `mark-on-light.svg`, `logo.svg` (symbol and
wordmark) and `share.png` (the image shown when a link is shared). The app icons in `public/icons/` and the
animated splash are drawn from the same shape; regenerate them if the shape itself changes.

## Page titles and link previews

`src/lib/meta.ts` gives every route its own browser title, description and share tags (story headline and
photo, section name, search term and so on). The masthead's top links underline the page you are on.

## Search and addresses

- **Search** (`src/lib/search.ts`, `components/search/SearchPanel.tsx`): one index over stories, photos, videos,
  topics, desks, dates and offers, plus live wire matches. Results update on every keystroke, with type tabs,
  desk / date / order filters, voice input where the browser supports it, recent searches and arrow-key navigation.
  The dialog (press `/`) and the `/search` page share the same panel.
- **Slugs**: story addresses come from `slugify()` in `src/data/index.ts`; ids never appear in links.

## Privacy and ethics

- **Consent** (`src/lib/consent.ts`, `ConsentModal`): a centred dialog on first visit that stays until the reader
  chooses. *Deny all* and *Accept all* are identical in size and colour, no purpose is pre-ticked, the choice is
  asked again after six months, and the browser's Global Privacy Control signal is honoured. Reopen it from
  *Cookie settings* in the footer.
- **What it gates**: `ads` (Google AdSense and Google video adverts; denied means house adverts only and no
  pre-roll), `translation` (Google Translate), `measurement` (nothing loads for it yet).
- **Your data** (`/legal#your-data`): lists everything stored in the browser, with *Download a copy* and
  *Erase everything*. Reading needs no account. Readers who comment have an account on our server (email,
  display name, comments; a hashed IP kept 90 days against abuse), which they can download or delete at `/account`.
- **Stated in public**: `/how-we-work#ethics` lists these commitments for readers.

## Language in the address

- `src/lib/translate.ts` reads the language from the first part of the address and `main.tsx` mounts the router
  on it, so every link keeps the reader in their language. Changing language is a move to the same page under
  another prefix.
- Each page carries `hreflang` links for all 26 languages and a canonical link, for search engines.
- Translation is machine translation by Google, and only runs if the reader allowed it. Someone who opens a
  shared `/fr/…` link without having allowed it sees the English page and a bar asking first.
- A one-time bar offers the reader's own language (from their browser language, then their country).
- When real translated editions exist, serve them at these same addresses and drop the widget.

## Country editions and language

- **Edition**: `src/lib/edition.ts` works out the reader's country (their own choice, then an optional
  geo lookup, then the device time zone) and `src/data/countries.ts` curates for it: a *Near you*
  strip, a boost in *For you*, and suggested languages. Readers change it from the masthead or footer.
- **IP-accurate detection** needs hosting: have the host write `<meta name="ma-country" content="RW">`
  from its geo header (Vercel `x-vercel-ip-country`, Cloudflare `CF-IPCountry`), or set
  `VITE_GEO_ENDPOINT` to a URL returning `{ "country_code": "RW" }`.
- **Country trends**: `server/src/trends.ts` ranks topics three times: for the country, for its region,
  and globally. A story counts for a country when an editor tagged it (the **Countries** field in the
  dashboard; existing stories are tagged once at start-up), and readership counts where measured readers
  are. The Trends page shows the three as tabs; the trends popup uses the nearest level.
- **Language is asked, not assumed**: a reader whose country has another main language gets one
  question ("Lire MirrorActu en français ?"). *Yes* is their consent to Google Translate and moves them
  to `/fr`; *Keep English* is remembered and the question is not asked again. The choice
  (`ma-lang-pref`) is honoured on later visits only while translation consent stands.
  `src/lib/translate.ts` never loads Google's translator before that consent.

## Search engines and link previews (SEO)

The site is drawn in the browser, so crawlers would otherwise see one generic page. Instead the web
server asks the API for each page's details and stitches them in before sending it
(`server/src/seo.ts`, the two `include` lines in `index.html`, `/__seo/` in
`deploy/nginx.site.conf.template`). No script has to run for a crawler or a chat app to see them.

- **Per page:** title, description, keywords, canonical address, robots rule, Open Graph and
  Twitter tags (with the story's own picture), and for stories the publish date, section and tags.
- **Structured data:** `NewsArticle` + breadcrumbs on stories; `NewsMediaOrganization`, `WebSite`
  (with site search) and the latest stories on the front page; `CollectionPage` on sections.
- **Readable without scripts:** each page's headline, summary, facts, sources and links are in a
  `<noscript>` block.
- **`/robots.txt`, `/sitemap.xml`** (every page and story, with pictures), **`/news-sitemap.xml`**
  (last two days, for Google News) and **`/feed.xml`** (RSS) are generated from what is published.
- **One address per page.** `/fr/…`, `/en/…` and id-style story links all name the plain English
  address as canonical. Saved stories, search results, the email pages and unknown addresses are
  marked `noindex`. The dashboard refuses all crawlers.
- **Wording** for the front page, fixed pages and sections is in `src/data/seo.ts`. Story keywords
  come from the story's own subject, tags, countries and sections.
- If the API is down the page still loads at once, with the front page's details.
- **As current as the page.** The front page and each desk's copy also lists the newest
  headlines from other outlets the page shows (labelled as not our reporting, linking to their
  `/news/` pages). Reading them never hurries a headline list. In `/sitemap.xml` the front page's and
  each desk's `lastmod` is the later of our newest story and that list's last refresh.
- **Ownership and fast notice.** `GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION` add the
  meta tags Search Console and Bing Webmaster Tools ask for. With `INDEXNOW_KEY` set, publishing,
  editing, unpublishing or deleting a story tells Bing and the other IndexNow engines straight away
  (`server/src/indexnow.ts`); the key file is served at `/<key>.txt`. Google does not take IndexNow:
  it reads the sitemaps.

Links are built from the **first** address in `SITE_ORIGIN`, so put the real domain first. After
going live, add the site in Google Search Console and Bing Webmaster Tools and submit
`/sitemap.xml` and `/news-sitemap.xml`.

## Live globe, visits, devices and time on a page

- **Live globe** (dashboard → Live globe, `src/admin/universe.tsx`). A 3D globe drawn on a plain
  canvas with its own small maths, so there is no 3D library. Each reader request leaves its
  country, arcs over the globe and lands on the server, coloured by kind (page, story, click,
  search). Countries warm up as they get busy. When the site is quiet the last 24 hours are
  replayed, marked as a replay. Drag to turn, scroll to zoom, click a country for its requests.
  By default the globe **follows**: it turns to face wherever requests are coming from now and
  stays there, and a country stays lit for five minutes after its last request. The controls
  panel chooses Follow / Spin / Still, turns and zooms, jumps to Africa, the server or any
  country, switches kinds of request, names, routes and replay on or off, and sets the speed.
  Everything it shows is also in words beside it. The server's position comes from Railway's
  region, or `SERVER_LOCATION="lat,lon,Label"`.
- **Visits** (dashboard → Visits, `src/admin/visits.tsx`). One visit at a time: the page the
  reader arrived on, every page after it, clicks and searches in order, the gap between steps
  and how long each page was on screen. A visit still going on updates by itself.
- **Devices.** Three broad words per request ("phone · Android · Chrome"), with breakdowns on
  Engagement. No versions and no model.
- **Time on a page.** The seconds a page was really on screen (a background tab does not count),
  reported by the reader's browser when they leave it, capped at an hour. Shown as the middle
  value per page and per country, and only once a page has three visits.

How this stays within what readers agreed to:

- A visit is known by a **random code made in the reader's browser** for that visit. It is not
  derived from an IP address (none is stored), it is gone when the tab closes, and the next
  visit gets a new one. Visits are never linked to each other or to a person.
- All of it is sent only by readers who allowed measurement, and never with Global Privacy
  Control. The cookie notice describes it, and the consent version was raised (to 4), so every
  reader is asked again.
- The dashboard is never sent an IP address or the daily reader code used for counting.

## Search on live data

The search box answers at once from what the page already holds, and a moment later adds what
the server finds in live data (`POST /api/v1/search`, `src/live/search.ts`):

- **Just published:** stories as they stand in the database this second, including any
  published since the page was opened.
- **On the wire:** the last two weeks of wire updates, not only the forty on screen.
- **Trending on the web:** matching items from the Google Trends, GDELT and Wikipedia lists,
  the reader's country first, labelled "Not MirrorActu reporting" with the source named.

The words are sent in the request body, so they are not written to the server's request log,
and the endpoint stores nothing. (Search words are recorded for the dashboard only for readers
who allowed measurement, as before.)

## Real time (WebSockets)

Nothing on the site or the dashboard needs refreshing by hand. Each open page holds one
WebSocket to the API (`server/src/live.ts`, client in `src/lib/socket.ts`).

| Connection | Who | What arrives |
|---|---|---|
| `/api/v1/live` | The public site | The live wire, and a nudge when the newsroom's trends, the outside trends, the edition or the sport board change, so the page reloads just that part. A story page also asks to *watch* its story and is told when a comment there is published or taken down |
| `/api/v1/admin/live` | The dashboard: signed-in staff, through the dashboard's own server | All of that, plus reader activity as it happens, readers on the site right now and where, and a nudge when the inbox, subscribers, email, an edition being sent, staff or the trends engine change |

- **Dashboard.** A *Live* mark in the top bar shows the connection. Engagement has a **Right now**
  panel (readers on the site, and each page, click and search as it happens) and its totals, map
  and lists recalculate a moment after activity arrives. Inbox counts, subscribers, the email log,
  an edition's progress, stories, the wire and the trends engine all update by themselves.
- **Between instances.** Changes are announced through Postgres `LISTEN / NOTIFY`
  (`server/src/bus.ts`), so every API instance tells its own browsers. Readers online are summed
  across instances through Redis when it is there.
- **If the connection drops** it retries (1 s, 2 s, 4 s… up to 30 s) and on return every page
  catches up. Slow timers remain as a safety net. Where a network blocks WebSockets, the site
  reads the wire as a plain stream instead.
- **Privacy.** Browsers only listen. The site says one thing: which country edition it shows,
  and only for readers who allowed measurement. A connection is a number in a count; reader
  events sent to the dashboard carry no reader code.

## Dashboard: navigation, bulk actions and resets

- **Top bar.** *Go to…* (also Ctrl/⌘ K) finds any page, action or story from anywhere; *Actions*
  holds the common jobs; the account menu has sign-out. Below 1024px a strip under the top bar
  lists every page.
- **Bulk actions.** Tick rows (or tick all) in Stories, Live wire, Inbox, Subscribers and sent
  editions, then act on them together. Anything that deletes asks once more first.

| Where | Actions | Who |
|---|---|---|
| Stories | Publish, take off the site, delete | Delete: administrators |
| Live wire | Remove | Staff |
| Inbox: reports, enquiries | Delete (with the reader's address) | Administrators |
| Subscribers | Resend confirmation, unsubscribe, delete | Administrators |
| Email → Sent | Use an edition again, reset one stuck on "Sending", delete records, clear the log | Administrators (use again: staff) |
| Staff | New first password (also unlocks), delete account | Administrators |
| Web trends | Sync a source or all, resync from empty, lift a pause, recalculate newsroom trends | Resync and lift: administrators |

Every one of these is written to the audit log. Sync never fetches at once: it queues the lists
and the engine works through them at each source's pace.

## Trending on the web

Beside the newsroom's own trends, the Trends page shows **Trending on the web**: what outside
sources say is trending for the reader's country, its region and the world
(`GET /api/v1/web-trends?country=KE`, `src/components/feed/WebTrends.tsx`). It is labelled "Not
MirrorActu reporting", every list names its source, every link leaves the site, and no pictures
are loaded from those sources.

| Source | What it gives | Notes |
|---|---|---|
| Google Trends | Searches rising fastest today, per country | Free but undocumented. No list for Rwanda and a few others. Remove `google` from `WEB_TRENDS_SOURCES` to stop using it |
| The GDELT Project | Stories the most outlets are reporting in the last 24 hours | Free, credit required (shown). Strict rate limit. We group articles into stories ourselves |
| Wikimedia pageviews | Most-read Wikipedia articles yesterday | Public domain. Worldwide, and countries big enough to have a list |

Regional and worldwide lists are built by combining the country lists: what appears in the most
countries comes first.

**The engine** (`server/src/webtrends/engine.ts`) decides when each list is fetched:

- Lists readers are looking at, and countries with measured readers, refresh at the normal pace
  (Google 30 min, GDELT 45 min, Wikimedia 6 h); lists nobody asks for drift to a third of that.
- A list that comes back unchanged is checked a little less often each time.
- Requests to one source are spaced by a minimum gap, and each source has a daily allowance. If
  use runs ahead of the clock, everything for that source slows; if it is spent, it stops until
  tomorrow.
- If a source answers "too many requests", the whole source pauses, the pause doubles if it
  happens again, and the gap widens. It narrows after a run of clean answers.
- A failed fetch never removes a list. The last good one is served until replaced or too old.
- Only one API instance fetches at a time (a database lock), and all state is in the database.

The dashboard's **Web trends** page shows each source's allowance used, pauses, every list with its
age and next fetch, a switch per source, and a list of words that must never appear (adult and
gambling terms are always removed). Variables are in `server/.env.example`.

## Engagement and the heat map

The dashboard's **Engagement** page (`src/admin/engagement.tsx`, `GET /admin/engagement`) shows, for
24 hours, 7 days or 30 days: pages opened, readers, clicks and searches against the period before;
a heat map of Africa or the world with requests or readers per country; load by hour or day with
the busiest hour; where readers arrive from; the most opened pages; what gets clicked; and what
readers search for, with a mark where a search found nothing.

- **Click anything for the detail.** A country (on the map or in the table), a page, an arrival
  site, a click, a search, a bar on the load chart, or a kind of request opens a panel with that
  slice's totals, when in the day it happens, what it breaks down into, and every request with its
  time, newest first (`GET /admin/engagement/detail`). Rows inside the panel drill further.
  Requests are never tied to a person: the daily reader code is used only for counting and is
  not sent to the dashboard.
- **What is recorded** (`src/lib/track.ts` → `POST /events`): the page path with nothing after `?`;
  on the first page of a visit, the *host name* of the site the reader came from (or `utm_source`);
  a short label for clicks on links leaving the site, offers, promotions and story actions (add
  `data-track="name"` to any element to count it); and search words, up to 60 characters.
- **Only with consent.** Nothing is sent unless the reader allowed "Readership measurement", and
  never when the browser sends Global Privacy Control. No IP address is stored and events are
  deleted after `EVENTS_RETENTION_DAYS`. Because measurement now covers more than story views,
  the consent version was raised: every reader is asked again.
- **Country** comes from the CDN header when there is one (Cloudflare), otherwise from the
  reader's edition. The map counts measured readers, not all traffic.
- Map outlines are Natural Earth (public domain), pre-projected in `src/admin/maps.generated.ts`.

## Email (Resend)

`server/src/mail/`: `send.ts` talks to Resend's HTTP API and logs every attempt (never the body),
`templates.ts` holds every email (newsletter, sign-up, corrections, enquiries, staff, reader sign-in, comment
removed or restored) as HTML plus plain text, `service.ts` runs the sign-up flow and
builds editions, `webhook.ts` verifies Resend's signed bounce and complaint reports.

- **Double opt-in.** A sign-up gets one confirmation email and nothing else until the link is
  followed. Unanswered sign-ups are deleted after 30 days. Every edition carries an unsubscribe link
  and the one-click header mail programs use; bounced and complaining addresses stop automatically.
- **The morning email** is written in the dashboard under **Email**: subject, opening note, up to
  eight stories (the first leads), live preview for desktop and phone, a test to yourself, then send.
  Only administrators can send to readers. Each reader gets the trends block for their own country.
- **No abuse through the forms.** Receipts to an address a stranger typed never repeat what was
  typed, name a story only if it is a real one, and are rate limited.
- **Not tracked.** No open pixels, no click tracking.
- Without `RESEND_API_KEY` nothing is sent; in development the first link of each email is printed
  in the API log so the flow can be followed by hand. Variables: `server/.env.example`.

## Currency

`src/data/currency.ts` maps each country edition to its currency; `src/lib/money.ts` converts the
dollar prices on offers (cards, offer pages, comparison tables, search; shown only with `VITE_HOUSE_ADS=true`) using `GET /rates`, rounds
them, and always shows the dollar price they came from. Readers on the US or international edition
see dollars unchanged.

## iPhone safe area

`--safe-top` in `src/styles/index.css` is the height of the notch and status-bar strip when the app
is installed to the home screen. The page, the sticky header, sticky tab bars, the search sheet and
the dashboard all start below it, and a fixed ink bar fills the strip itself.

## Renewberry promotion

`src/components/overlays/PartnerPromo.tsx` shows a labelled promotion for Renewberry at a random
moment (50 to 150 seconds into a page, about two visits in three, then not again for eight hours),
never over another popup and never on advert-free pages. Its words and link are in
`src/data/partner.ts`. It is off in production unless the site is built with `VITE_PARTNER_PROMO=true`: only for a
real partnership, with the placeholder text replaced.

## Caching (Redis)

`server/src/cache.ts`. With `REDIS_URL` set, the edition (`/bootstrap`, 30 s) and each country's trends
(20 s) are served from Redis, and request limits are counted there. Saving a story or filing a wire
update bumps a version number, so readers see the change at once and old entries expire on their own.
Without `REDIS_URL`, or while Redis is down, each API instance caches in memory and keeps working.
The API's start-up log says which is in use (`Cache: Redis connected` or `Cache: in memory`); the public
health answer does not. Docker Compose starts Redis for you.

## Motion

All motion is switched off for readers who ask their device for reduced motion.

- **Scroll reveal**: put `data-reveal` (or `data-reveal="left"` / `"zoom"`) on any element and it fades in the
  first time it enters the screen, staggered with its neighbours. One observer in `src/lib/reveal.ts` serves every page.
- **Buttons**: every button gives a little when pressed; solid buttons lift and glow on hover (`styles/index.css`, `buttonClass`).
- **Feedback**: the heart pops and bursts on Like, the bookmark pops on Save, the tab-bar marker slides between tabs.
- **Loading**: skeletons shimmer; photos fade in from a blur; page titles rise and the signal axis draws itself.
- **Numbers**: `CountUp` counts any figure up from zero as it scrolls into view ("52%", "$4,074", "+1.75°C"); dates and times are left alone. Sample market quotes (demo mode) flash when they change.
- **Pages** fade in on navigation.

## Phones first

Below 1024px the utility row is replaced by a bottom tab bar (Home, Trends, Brief, Live, Saved),
the front-page stage is shortened, section stats sit in one row, topic filters scroll sideways,
and the anchor advert is a single slim row above the tab bar. Checked from 320px to 768px.

## Loading states

1. **Splash**: `index.html` draws the logo in plain HTML and CSS, so it shows before JavaScript arrives. `lib/boot.ts` removes it after mount.
2. **Route skeleton**: `Layout` shows `PageSkeleton` shaped like the incoming page while it loads.
3. **Live skeleton**: the wire, live bar and ticker show placeholder rows until the feed connects.
4. **Advert skeleton**: each slot reserves its space and loads its creative only when scrolled near.

## Advertising rules built in

Every slot has a solid "Advertisement" (or "Sponsored") tag, names who paid, and has an
"About this advert" modal with a hide button. `/how-we-work` and `/legal` carry no adverts
(`AD_FREE` in `components/layout/Layout.tsx`); the standards page shows one labelled specimen.

## Live sport

`server/src/sport/`. One background job (one API instance at a time) fetches league tables, fixtures and live scores
into Postgres; readers are served from there (`GET /api/v1/sport`, 30-second cache) and never cause a call to a
provider. The scoreboard (`SportHub`) and the *Live data* tiles show when the data was fetched and credit the provider.

| Setting | What it does |
|---|---|
| `APISPORTS_KEY` | API-Sports key (dashboard.api-football.com). Football and basketball; AFCON and African leagues |
| `FOOTBALL_DATA_TOKEN` | football-data.org token. Premier League and other top leagues |
| `THESPORTSDB_KEY` | TheSportsDB key. Many team sports (football, NBA, NFL, MLB, NHL, rugby…); live scores every 2 minutes with a premium key. The live site needs the Small Business plan (ads count as commercial use); the public test key `123` is for development only |
| `SPORT_FOOTBALL_PROVIDER` | `apisports`, `football-data` or `thesportsdb` (default: football-data when its token is set, then apisports, then thesportsdb) |
| `SPORT_FOOTBALL_LEAGUES`, `SPORT_BASKETBALL_LEAGUES` | League ids, comma separated (defaults `39`, the Premier League, and `12`, the NBA) |
| `SPORT_THESPORTSDB_LEAGUES` | TheSportsDB league ids, any team sport (default `4387`, the NBA; `4391` NFL, `4424` MLB, `4380` NHL) |
| `SPORT_THESPORTSDB_LIVE=off` | Tables and fixtures only from TheSportsDB |
| `SPORT_BUDGET_THESPORTSDB_PER_MINUTE` | Most TheSportsDB requests a minute (100 of the plan's 120) |
| `SPORT_BUDGET_APISPORTS_FOOTBALL` / `_BASKETBALL` | Most requests a day to each (92 of the free 100) |
| `SPORT=off` | Stop fetching |
| `SPORT_ANALYTICS=off` | Skip the analytics requests: football-data.org's whole season and top scorers (each every 6 hours per league), API-Football's top scorers (once a day) |
| `SPORT_THESPORTSDB_DETAILS=off` | No match stats, timelines or line-ups from TheSportsDB v2 |

- **TheSportsDB**: v2 (premium) for season schedules and live scores, v1 for league tables. A key v2 refuses is used
  through v1 only, with live scores marked unavailable. Its badges are never shown: most are fan-made and its terms
  allow public use only where an image is marked Creative Commons.

- **Free plans**: API-Sports gives 100 requests a day per sport and may not cover the current season; the board then
  says that league is not covered. Live matchdays and commercial use need a paid plan (about $19–29 a month).
- **Polling**: tables a few times a day, fixtures every few hours, live scores only while a match is on, spread over
  what is left of the day's budget. A provider that reports its limit is paused until it resets.
- **Wired live**: each answer about matches is compared with the last (`sport/changes.ts`); the changed matches and
  the moments in them (kick-off, goal, half time, full time, postponed) go out at once over the live connection as
  `sport.live`, and open pages patch the score in place (it flashes; screen readers hear "Goal for…"). Live scores are
  asked for every minute from football-data.org and every 2 minutes from TheSportsDB while a match is on (the engine
  runs every 15 seconds). If the connection drops, pages fetch the board every 30 seconds during play.
- **Analytics** (`sport/analytics.ts`, `store.ts`, `stats.ts`): every match seen is kept in `sport_results` and each
  day's table in `sport_table_snapshots`, so form, home and away splits, goals per game, clean sheets, biggest wins,
  head to head, position history (rebuilt by matchday when the stored results account for every game, else from the
  daily snapshots), the points race and a plainly labelled "on current points per game" projection cost no extra
  requests. `GET /api/v1/sport/analytics?comp=` and `/sport/match?comp=&id=` (match centre) are public and cached.
  Leagues with no table from the provider (TheSportsDB's NBA) get one worked out from the results, labelled as such.
- **Match detail**: TheSportsDB v2 stats, timeline and line-ups, only for matches in play or just finished in the
  leagues followed, at most 60% of the per-minute allowance (`sport/details.ts`).
- **No key**: no sport data is shown, only "Live sports data is not connected yet". `npx tsx src/sport/check.ts`
  (in `server/`) checks the parsers offline. Dashboard status: `GET /api/v1/admin/sport`.

## Weather

`server/src/weather/`. Forecasts from MET Norway's free Locationforecast 2.0 (compact) for one city per country
edition (the capital, or the main city: `locations.ts`). One background job (one API instance at a time) stores them
in Postgres (`weather_locations`); readers get `GET /api/v1/weather?country=RW` (5-minute cache) and never call MET.
The masthead shows a small "Kigali 24°" chip and *Live data* a *Weather* tile (now, three days, credit, age).

- **MET's terms, kept**: an identifying `WEATHER_USER_AGENT` (name and contact); coordinates to 4 decimals; each city
  asked again only after MET's `Expires` (and at least 30 minutes apart) with `If-Modified-Since`; one request at a
  time; credit "Weather data: MET Norway" linked, CC BY 4.0. A 429 or 403 pauses all fetching; errors back off.
- **International edition**: no city, so no weather is shown (`location: null`).
- **Settings**: `WEATHER_USER_AGENT` (required in production, e.g. `MirrorActu/1.0 https://mirroractu.net`; without it
  nothing is fetched and nothing shown), `WEATHER=off` to stop. Older than three hours is marked stale; the last good
  forecast is kept. In demo mode only, a labelled sample stands in. `npx tsx src/weather/check.ts` (in `server/`)
  checks the parser offline.

## Lifestyle, Fashion and Beauty: open-data sections

`server/src/style/`, `src/live/style.ts`, `src/components/style/`. What these three desks have beyond their headlines,
each from an open source, under its credit. Nothing is written by us, and a section with nothing real to show is left out.

- **From the archive** (all three desks): about ten objects from [The Met's Open Access collection](https://metmuseum.github.io/)
  (data and public-domain pictures are CC0, no key), drawn afresh every six hours from a different part of the
  collection: the Costume Institute for Fashion, things for the home and table for Lifestyle, scent bottles, combs and
  mirrors for Beauty. Each plate carries the museum's own record and credit line and opens the museum's page. Only
  objects whose own record says public domain, with a picture, are kept (`met.ts`).
- **In the bottle** (Beauty): eight of the ingredients most listed on labels in [Open Beauty Facts](https://world.openbeautyfacts.org)
  (Open Database License), a different set each day: the label name, its CosIng functions, how many products list it,
  and Wikipedia's summary (CC BY-SA 4.0), quoted only when the article is checkably the same substance (same CAS
  number, or the ingredient's own name: `obf.ts`, `sameSubstance`).
- **Check a label** (Beauty): a reader's look-up by product name or barcode, answered from Open Beauty Facts. Sent only
  on submit, on a budget under the source's limit, each answer kept six hours (`lookup.ts`). No product photographs.
- **How it runs**: one background job (one API instance at a time) stores the shelves in Postgres (`style_shelves`);
  readers get `GET /api/v1/style/archive?desk=fashion`, `/style/ingredients` and `/style/products?q=` and never call
  the sources. A failed fetch keeps the last good shelf. Pictures load from the museum's own addresses.
- **Settings**: `STYLE=off` to stop, `STYLE_USER_AGENT`, `STYLE_ARCHIVE_HOURS`, `STYLE_LOOKUP_PER_MINUTE` (all optional;
  no key needed). `npx tsx src/style/check.ts` (in `server/`) checks the parsers offline; add `live` to ask the sources.
- **On the page**: `<StyleDesk desk={id} slot="top" />` and `slot="foot"` in `src/pages/SectionPage.tsx`.

## Video desk: broadcasters' videos, on YouTube

`server/src/video/`, `src/live/video.ts`, `src/pages/VideoPage.tsx`, `src/components/video/`. The latest uploads of news
broadcasters' own, verified YouTube channels, chosen per edition, played in YouTube's own embedded player. Not our
reporting, and labelled so. Nothing is downloaded, re-hosted or altered.

- **The list**: `channels.ts`, by channel id, each read from the channel's own page and kept only with YouTube's
  verification mark. An edition gets its country's broadcasters, then the pan-African ones, then those in its other
  languages (French, Arabic, Swahili), then the international ones.
- **How it runs**: one background job (one API instance at a time) reads each broadcaster's uploads playlist every
  `VIDEO_REFRESH_MINUTES` (`playlistItems.list`, 1 unit), then looks the videos up fifty to a request (`videos.list`,
  1 unit) for length, live state and whether they may be embedded; `search.list` (100 units) is never used. About
  2,000 units a day against Google's default 10,000, capped by `VIDEO_DAILY_QUOTA`, counted in `leads_usage` and shown
  on the dashboard's Security page. Readers get `GET /api/v1/video?country=KE` and `/video/status` from stored data.
- **Left out**: anything not public, not embeddable, age-restricted, made for children, limited to some countries, not
  yet started, shorter than a minute or marked #shorts, older than seven days. "Live" is YouTube's own state, believed
  for two looks only.
- **Stored**: title, time, length, live state and picture address only (`video_channels`). Each look replaces a
  broadcaster's videos; anything not refreshed for 30 days is erased (`prune.ts`), as YouTube's terms require.
- **On the site**: `/video`, the "Watch" strip on the front page, and entries in the More menu, the phone desk menu and
  the footer, all only while the API has videos for the edition. The player is a picture until the reader presses play
  and has allowed "Video by YouTube" (asked in place); it then loads from `youtube-nocookie.com`.
- **Among the headlines, and autoplay**: a video card after every few headline cards in the feeds (`FeedVideos.tsx`:
  Every desk, Keep reading, More to read) and in the For you timeline. For a reader who has allowed "Video by YouTube",
  a card's video starts by itself once more than half of it has been on screen for a moment; one at a time, paused
  when scrolled away or the tab is hidden, never over a video playing in view. **With its sound** (the owner's choice)
  where the browser allows it: browsers allow sound only after the reader has pressed something on the page, so before
  that it starts silent and gets its sound at the first press anywhere; if sound is still refused it plays silent.
  "Mute" takes the sound away for this video and the ones after (`ma-video-sound`); "Sound on" gives it back. Silent
  while the listening player speaks. The "Autoplay" switch on every card turns this off (`ma-video-autoplay`, this browser); it is always off for
  reduced motion and data saving. A reader who has not allowed YouTube gets the picture and the question, as before.
  The consent notice says so (version 6: everyone is asked once again). No adverts of ours on
  `/video`, and never our pre-roll on a YouTube video. The service worker keeps none of it.
- **Settings**: `YOUTUBE_API_KEY` (without it there is no Video desk at all), `VIDEO=off`, `VIDEO_DAILY_QUOTA`,
  `VIDEO_REFRESH_MINUTES`, `VIDEO_PER_CHANNEL`. `npx tsx src/video/check.ts` (in `server/`) checks the parsers and the
  list offline; with `CHECK_DATABASE_URL` the engine too; with a key, add `live` to ask the real API (5 units).

## Watch: the videos one to a screen

`src/pages/WatchPage.tsx`, `src/live/watch.ts`, `videoDesks` in `src/live/videoApi.ts`, the like routes in
`server/src/video/routes.ts`, `server/migrations/045_video_likes.sql`. The Video desk's videos (above) as a feed at
`/watch`: one video fills the screen, and the reader swipes, scrolls or presses the arrow keys (also `j` and `k`) to the
next. Same videos, same player, same rules as the Video desk: not our reporting and said so on every screen, YouTube's
own player with nothing drawn over it, nothing hosted by us.

- **The page**: it covers the whole window, over the masthead; the phone's tab bar stays below it. Each screen is the
  player, the broadcaster, the broadcaster's own title, its desks, and the controls: like, follow the broadcaster,
  share (`/watch?v=<id>`), sound, open on YouTube. A video starts as it arrives, by the same rules as videos among the
  headlines (only for a reader who allowed "Video by YouTube" and kept autoplay on), and when it plays to its end the
  feed moves on to the next. Only the video on screen and its two neighbours carry a player. After the last video the
  page says so.
- **The order ("For you")**: made in the browser by `forYou`. Live streams first, then newest first, with a video moved
  up (past a dozen newer ones at most) for a broadcaster the reader follows, a desk they follow or have been watching,
  and the edition's own broadcasters; what the reader has already watched comes after everything they have not. An
  order is made once per choice and then left alone; videos that arrive later (the list is asked for again every three
  minutes) join at the end.
- **Filters**: For you, Latest (the API's order), Live (only while something is live), Following (only while a followed
  broadcaster has videos), one per desk that has videos, and a "From" menu for one broadcaster. The choice is in the
  address (`?show=`, `?by=`).
- **Desks are a guess**: YouTube gives a video no subject, so `videoDesks` files each one by the words of its title
  (English and French word lists) and marks it Africa when the title names an African place or the broadcaster is
  African; a title with none of the words is World. Used only to filter and to order. Titles in other languages fall
  under World, and a word list gets some titles wrong.
- **Kept in the browser**: `ma-watch-seen` (ids of the videos watched, 300 at most), `ma-watch-follow` (ids of the
  broadcasters followed, 60 at most), and the choices shared with the other video cards, `ma-video-autoplay` and
  `ma-video-sound`. Watching a video for a while, liking and sharing one also count for its desks and broadcaster in
  `ma-affinity`, the same scores the For you timeline keeps (sent to the account only for a signed-in reader, as
  before). All are listed on the Legal page and erased with the rest.
- **Likes (the one thing kept on the server)**: `video_likes`: the video's YouTube id, the reader (a signed-in
  reader's id, otherwise a salted hash of the random id in their browser), and for readers who are not signed in a
  salted hash of their network address and the day, so that their likes count once per origin, exactly as headline
  likes do. `GET /api/v1/video/likes?ids=a,b` gives the counts (cached 15 seconds; at most 100 ids) and, with
  `X-Device-Id` or a reader's session, the caller's own likes (then never cached). `POST /api/v1/video/item/:id/like`
  with `{ on: true | false, device }` likes or takes the like back: from the site only, 40 a minute, and only for a
  video a broadcaster's row holds now (anything else is 404). **Likes are erased after 30 days** (`pruneVideo`, with the
  nightly prune): videos are shown for seven.
- **Where it is linked from**: a sixth tab in the phone's tab bar, "Watch" in the masthead and the footer, "More
  videos" on every video card, and the Watch strip (`WatchStrip.tsx`), whose cards now open the feed at that video. The
  strip is on the front page, at the foot of Trends, stories and headline pages, and on each desk's page with only that
  desk's videos (not shown with fewer than four). All only while the API has videos for the edition; without them
  `/watch` is "not found" and is left out of the sitemap.
- **No adverts** on `/watch` (`AD_FREE` in `Layout.tsx`), as on `/video`: the page is made of YouTube's data and player.
- **Limits**: nothing new is asked of YouTube, so the feed is as long as the Video desk's list (72 videos at most, seven
  days). Likes are not shown to YouTube and are no part of YouTube's own count. The order is per browser; followed
  broadcasters and the watched list are not kept with the account.
- **Settings**: none of its own; it is there whenever the Video desk is (`YOUTUBE_API_KEY`, `VIDEO`). The offline check
  (`npx tsx src/video/check.ts` in `server/`) also checks `videoDesks`.

## TV listings

`server/src/tv/`, `src/live/tv.ts`, `src/components/tv/TvTonight.tsx`. **Off by default.** With `TV_LISTINGS=on`
one background job (one API instance at a time) fetches today's and tomorrow's schedule from
[TVmaze](https://www.tvmaze.com/api) (no key) for each country edition, broadcast and streaming, into Postgres
(`tv_listings`). Readers are served from there (`GET /api/v1/tv?country=GB`, 10-minute cache) and never call TVmaze.
The Culture section shows *On TV tonight*: programmes from 18:00 to 23:59 local time (news bulletins left out, each show
once, at most 12), then a few of today's streaming releases. Each show links to its TVmaze page.

| Setting | What it does |
|---|---|
| `TV_LISTINGS` | `on` fetches and shows listings. Anything else: nothing fetched, nothing shown |
| `TV_COUNTRIES` | Editions to fetch, comma separated (default: every edition) |

- **Licence**: TVmaze data is CC BY-SA 4.0; the block always says "TV data: TVmaze" with links. Whether the free API
  may be used on an ad-supported site is not clear (TVmaze sells a premium tier): **confirm TVmaze's terms for
  commercial use before switching it on.**
- **Pace**: every row about every 6 hours, empty ones every 12, one request at a time 1.5 s apart (TVmaze allows
  about 20 per 10 s). "Too many requests" pauses fetching; errors back off; stored listings are never wiped by a
  failed or empty answer.
- **Coverage** (checked November 2026): GB, US, DE and FR have listings (FR and DE only a few); ZA, NG and KE had none.
  An edition with nothing is simply hidden. `npx tsx src/tv/check.ts` (in `server/`) checks the parser offline.

## Reader accounts and comments

Every story has comments with one level of replies. Code: `server/src/readers/`, `server/src/comments/`,
`server/src/routes/readers.ts` and `moderation.ts`, `src/components/comments/`, `src/admin/moderation.tsx`.

- **Signing in**: an email address, "I am 18 or over", and acceptance of the terms and community guidelines (the
  accepted `TERMS_VERSION` is stored). A link arrives by email; it works once, for 15 minutes. Then the reader chooses
  a public display name; their email address is never shown. Optional box: the morning email.
- **Staying signed in**: a session is a random key in an httpOnly cookie (`ma_reader`); the server keeps only its
  hash. It lasts `READER_SESSION_DAYS` (90) and each visit moves that forward again (at most once a day), so regular
  readers stay signed in; it ends on sign-out (that device), account deletion or a ban (every device). Each browser
  signs in once, with the emailed link or the 6-digit code from the same email.
- **Subscribers**: readers whose address confirmed the morning email get a *Subscriber* badge and are trusted sooner.
  `COMMENTS_POSTING=subscribers` lets only them post.
- **Moderation**: a new reader's comments wait for a moderator until three are approved (one for a subscriber); every
  comment on a high-risk story waits. Links, email addresses, phone numbers and shouting are held; filter words are
  held or refused (Dashboard > Comments > Filter words). Three reports send a published comment back to the queue.
- **Limits**: one comment per 30 seconds, 10 an hour, 40 a day (5 a day for new readers); no repeats within a day.
- **Removals**: rejecting or removing needs a reason, which is emailed to the author with a link to appeal once.
  Every decision is in the audit log.
- **Readers' own controls** at `/account`: display name, their comments and appeals, download their data, sign out,
  delete the account (comments with replies stay as "[deleted]"). Readers can block other readers.
- **Housekeeping**: hashed IPs are cleared after 90 days, expired links and sessions are deleted, and deleted
  comments are emptied after 30 days.
- **Live**: a comment appears on open story pages as soon as it is published.
- Settings: `COMMENTS` (`off` hides them everywhere), `COMMENTS_POSTING`, `COMMENTS_TRUST_AFTER`,
  `COMMENTS_TRUST_AFTER_SUBSCRIBER`, `COMMENTS_REPORTS_TO_HIDE`, `READER_SESSION_DAYS`, `TERMS_VERSION`.
  Keep `TERMS_VERSION` and `GUIDELINES_VERSION` in `src/pages/CommunityPage.tsx` in step.

## News leads (dashboard)

`server/src/leads/`, `src/admin/leads.tsx`. **Staff only.** Dashboard > Newsroom > *Leads* lists what other outlets
are reporting in our countries, from NewsData.io and/or GNews (either alone, or both), so editors can decide what to report themselves. Leads are never
shown to readers, never published automatically and never copied into stories. The page says so at the top:
*"Leads from other outlets. Check and report them yourself; do not copy their text."*

- **Stored**: title, a description cut to 300 characters, source name and address, link, published time, countries,
  categories, language and which provider it came from. Never the article's text or images. The same article seen
  twice (by id or by link, from either provider) is one lead.
- **Editors**: filter by desk, country, status and words; *Follow up* (claims the lead), *Dismiss*, notes.
  *Start a story* opens the new-story form with only the lead's link as the first source, and the suggested desk and
  countries; never its title or text. Every change is in the audit log.
- **Engine**: one API instance at a time, looping over the connected providers (`server/src/leads/providers.ts`),
  each with its own budget, pauses and status on the page. A round of queries every `LEADS_INTERVAL_MIN` minutes, in
  rotation: NewsData by countries in groups of five and several category sets; GNews by top headlines per country
  where it has them, and a search by name elsewhere (Rwanda, Burundi, DR Congo…). Each day stays inside its budget.
  "Too many requests" pauses a provider (doubling), "credits used up" until 00:00 UTC, a refused key for six hours. Dismissed and untouched leads
  go after 14 days, followed ones 30 days after their last change. The page updates by itself (live topic `leads`).
- **Routes** (behind the admin gateway and staff sign-in): `GET /api/v1/admin/leads?status=&desk=&country=&q=`,
  `PATCH /api/v1/admin/leads/:id`, `POST /api/v1/admin/leads/refresh`, `GET /api/v1/admin/leads/status`.

| Setting | What it does |
|---|---|
| `NEWSDATA_API_KEY` | Key from newsdata.io. Unset: the page says *Not connected* and nothing is fetched |
| `LEADS_BUDGET` | Most NewsData requests a day (default 150, under the free plan's ~200 credits) |
| `GNEWS_API_KEY` | Key from gnews.io. The live site needs a paid plan: the Free plan is non-commercial and 12 hours late |
| `GNEWS_DAILY_QUOTA` | The GNews account's requests a day, shared by leads and *Headlines from around the web* (default 1000, Essential) |
| `GNEWS_BUDGET` | The leads' share of that quota (default 300) |
| `GNEWS_MAX` | Articles per GNews request (default 25, Essential; 10 on Free) |
| `LEADS_COUNTRIES` | ISO codes, comma separated (default: the African editions) |
| `LEADS_LANGUAGES` | Language codes (default `en,fr`) |
| `LEADS_INTERVAL_MIN` | Minutes between rounds (default 30, at least 5) |

The free plan is for development: articles are delayed by hours and commercial use needs a paid plan; check
NewsData's terms before relying on it. GNews's code (`server/src/leads/gnews.ts`) depends on nothing in the leads
engine, so other features can reuse it; they count their requests as `gnews:<feature>` (`usage.ts`) to share the
quota. `npx tsx src/leads/check.ts` (in `server/`) checks both parsers offline.

## Headlines from around the web

`server/src/headlines/`, `src/components/feed/Headlines.tsx`, `src/pages/NewsPage.tsx`. **Public.** Other outlets'
headlines from GNews, so the site is always current between our own stories. Every block says *"Not MirrorActu
reporting"* and *"Headlines via GNews"*.

- **Where**: the front page (the reader's edition; it *leads* the page when our newest story is older than 36 hours,
  see *Newest first* below), each desk's full feed in its main column (Africa merges its own list with every African
  edition's, with country filters), the *Every desk* grid, The Brief (when we have too few stories), Coming up and
  Live (when they are empty), Trends, search, the side of an older story, and a desk you follow that has no stories.
- **A page for each headline**: `/news/<id>` (the id is a hash of the link, so it is stable). The outlet's headline,
  its own short description as published (trimmed to about 400 characters on a sentence), its picture, the outlet's
  name, icon and address, when it was published and last seen, the desk and country, a *Read the full story at
  {outlet}* button, the same event from other outlets (titles that share telling words, within three days), more from
  the desk and the country, and our own stories on the desk. Cards link to this page; a small arrow beside each goes
  straight to the outlet (`rel="noopener noreferrer nofollow"`, new tab).
- **Search engines**: `/news/` pages are `noindex, follow`, with `rel=canonical` on the outlet's original article, no
  structured data, and they are in no sitemap or feed. They are not our reporting and must not pass for copies.
- **Stored** (`headline_items`, kept 14 days after a headline was last in a list): title, link, outlet name and
  address, time, language, country, the description (at most ~400 characters), the picture's address and a short
  **excerpt** of the article's opening for the headline's own page: at most 800 characters, four paragraphs and half
  the article, cut at a sentence, never when it only repeats the description (`excerptOf` in `lists.ts`; shown quoted,
  credited to the outlet, directly above the link to the full story; never in a list). It comes in the same GNews
  answer (`content`), so it costs no extra request. **Never the article's full text**: it has no column and is never
  sent (`check.ts` enforces it).
- **More on a trend** (`GET /api/v1/web-trends/detail`, `webtrends/detail.ts`): what a trend's source returned about
  it, asked for when a reader opens it: each country's own figure, the articles Google or GDELT list for it, other
  outlets' headlines kept here about it and, for a Wikipedia reading, Wikipedia's summary and daily views (two
  Wikipedia requests per article at most, inside `NEWS_WIKIPEDIA_BUDGET`). `npx tsx src/webtrends/check.ts`.
- **Pictures**: the outlet's own, shown from the outlet's address (never downloaded or copied), lazy-loaded, in a fixed
  shape, with no referrer, credited *"Image: {outlet}"* and linked to the original; the outlet's initials on its colour
  when there is none or it fails to load. `HEADLINES_IMAGES=off` hides them all at once.
- **Lists**: one per edition (GNews top headlines where it has the country, a search for the country's name
  elsewhere, e.g. Rwanda; International is GNews's top headlines in English) and one per desk. Each request asks for
  `GNEWS_MAX` (25 on Essential) and the whole answer is kept.
- **Filtered**: the same words as *Trending on the web* (adult and gambling terms, and the editors' list in Dashboard >
  Web trends), the same link twice, and near-identical titles. Applied again when a list or a headline page is served.
- **Engine**: one API instance at a time; lists readers are looking at are refreshed about every 30 minutes, desk lists
  every 2 hours otherwise, edition lists every 4; slower when the day is running ahead of the budget. A failed fetch
  keeps the last good list, served with its age (marked as possibly out of date after 3 hours, gone after 36).
- **Budget**: `GNEWS_HEADLINES_BUDGET` a day, and the leads and the headlines together never pass `GNEWS_DAILY_QUOTA`
  (both count in `leads_usage`: `gnews` and `gnews:headlines`). With nobody reading, the 41 lists take 294 requests a
  day (33 editions every 4 hours, 8 desks every 2); each list readers keep open adds about 42. Past the budget's pace
  everything slows down. The desk grid, The Brief, the Africa merge, headline pages and search only read what is
  stored: they never cost a request.
- **Routes** (public, cached a minute): `GET /api/v1/headlines?country=RW&cat=business&limit=25`,
  `GET /api/v1/headlines/desks`, `GET /api/v1/headlines/item/:id`, `GET /api/v1/headlines/search?q=`; staff:
  `GET /api/v1/admin/headlines` (Dashboard > Web trends).

| Setting | What it does |
|---|---|
| `HEADLINES` | `off` stops fetching and hides every headline block. Otherwise on whenever `GNEWS_API_KEY` is set |
| `GNEWS_HEADLINES_BUDGET` | The headlines' share of the GNews quota (default 650) |
| `GNEWS_SEARCH_BUDGET` | GNews searches a day for reader searches with few results in our database; what they find is kept and searchable (default 150) |
| `HEADLINES_IMAGES` | `off` hides the outlets' pictures (default on) |
| `VITE_STALE_AFTER_HOURS` | Build time: after how many hours our newest story stops leading (default 36) |

Public display is commercial use: GNews's Free plan does not allow it. `npx tsx src/headlines/check.ts` (in
`server/`) checks the lists, filters, descriptions, ids, the "never the text" rule and the budget split offline.

### A headline's page, complete (never the article's text)

`server/src/headlines/publisher.ts`, `wiki.ts`, `details.ts`, `src/components/news/`. A `/news/<id>` page shows,
beyond the headline and the outlet's summary: **At a glance** (outlet, bylines, published/updated, section, read time,
language, country, desk, a paywall notice when the outlet declares one, tags, when we found it, how many outlets report
it), **Why this is in the news** (matching Google/Wikipedia trends, and the country's exchange rate or weather when the
headline is about money or weather), **Coverage** (the same story across outlets as a timeline) and **Background**
(Wikipedia summaries, CC BY-SA 4.0, credited and linked).

- **Publisher metadata**: the first time a page is opened (then at most daily), the API reads the publisher's article
  page for its `<head>` and JSON-LD only: bylines, section, tags, site name, times, picture (used when GNews had none),
  its own preview summary (shown when clearly fuller than GNews's; at most 500 characters), canonical link, language,
  `isAccessibleForFree`, and a word count. **The article's text is never stored, returned or logged**; there is no column
  for it and every text column is capped (`headline_meta`, migration 018). Only http(s) on ports 80/443; every address a
  name resolves to must be public, checked at connection time and after each of at most 3 redirects; 5 s, 1.5 MB;
  `robots.txt` obeyed (kept a day per site; unreadable means "do not fetch"); one request a second, one per site every
  10 s, `NEWS_DETAILS_BUDGET` (2000) a day. A failure leaves GNews's data.
- **Wikipedia**: the country, plus runs of two to four capitalised words in the title, used only when they are an
  exact article title (no redirects, no disambiguation pages); at most three per page, each answer kept a week,
  `NEWS_WIKIPEDIA_BUDGET` (300) a day.
- **Reader actions**: like/dislike with public counts (one per reader: the signed-in reader, or a salted hash of a random
  id kept in the browser; switch or take back any time), save (listed on `/saved`), share (the device's sheet on
  phones; otherwise link, WhatsApp, X, Facebook, LinkedIn, Telegram, email and a QR code), listen (the browser's own
  voice), cite (the original article; see below), follow the desk, switch to the country's edition, more from the
  outlet, hide the outlet (everywhere, with undo; shown again from `/saved`), larger text, report a problem (staff see it
  in Dashboard > Inbox > Headline reports). Cards have a small menu (save, share, hide). *Most liked on MirrorActu*
  appears on headline pages and in the front page's right-hand column.
- **Comments are not on `/news` pages**: `comments.story_id` is a foreign key to `stories`, so they would need a schema
  change.
- **Routes**: `GET /api/v1/headlines/item/:id/details`, `GET /api/v1/headlines/reactions?ids=`,
  `GET|POST /api/v1/headlines/item/:id/reaction` (the caller's own, never cached), `GET /api/v1/headlines/most-liked`,
  `POST /api/v1/headlines/item/:id/report`; staff: `GET /api/v1/admin/headlines/reports`,
  `PATCH /api/v1/admin/headlines/reports/:id`.

| Setting | What it does |
|---|---|
| `NEWS_DETAILS` | `off` stops reading publishers' pages and Wikipedia (default on) |
| `NEWS_DETAILS_USER_AGENT` | How the fetcher names itself (default `MirrorActu/1.0 (+https://mirroractu.net/how-we-work)`) |
| `NEWS_DETAILS_BUDGET` | Requests a day to publishers, robots.txt included (default 2000) |
| `NEWS_WIKIPEDIA_BUDGET` | Requests a day to Wikipedia's summary API (default 300) |
| `NEWS_PREVIEW_IMAGE` | `outlet` puts the outlet's picture in link previews of `/news` pages (default: our own card) |

### Citing

`src/lib/cite.ts`, `src/components/news/CiteDialog.tsx`. Every story and every `/news` page has **Cite**: APA 7, MLA 9,
Chicago (notes-bibliography and author-date), Harvard, IEEE, Vancouver, BibTeX (`@online` with `url`/`urldate`), RIS
and CSL-JSON, each one click to copy, `.bib`/`.ris` downloads, and an access date (today by default). A `/news` page
cites the **original article** (the outlet's bylines when known, else the outlet as group author), with an optional
"Found via MirrorActu" note. Our stories cite MirrorActu as author and publisher, the permanent address, dates and
version (versions do not have addresses of their own). Pages carry Highwire Press (`citation_*`) and Dublin Core
(`DC.*`) tags in `<head>` (`server/src/seo.ts`; for `/news` pages they describe the outlet's article) and a COinS span
for Zotero. `/how-we-work#cite` explains it to readers.

### Newest first

When our newest story is older than `VITE_STALE_AFTER_HOURS` (36), nothing of ours is presented as current: the front
page leads with the edition's freshest headlines (the top one large, with its description and picture), and our
stories follow under *Earlier from MirrorActu* with the date of the newest. The stage's story counts, a desk's counts
and key figures are hidden, desk pages lead with their feed, and any story chart says *As of {date}*. Live blocks show
"updated X minutes ago". The wire hides itself while nothing has been filed.

## Real content only (demo mode)

In production the site shows only what the newsroom publishes and what connected providers send. Nothing is invented:

- **No sample content**: no sample stories, wire, market quotes, commodity or temperature figures, advertisers or
  "preview" text. A production build swaps the sample edition for an empty module, so it is not even in the bundle.
- **Empty states**: blocks with nothing to show are hidden, and live content (other outlets' headlines, labelled, and
  live data) takes their place. Only a page with nothing at all, not even headlines, says "No stories yet".
- **When the API is down**: the reader gets the last edition their browser saved, with an *Offline* banner, or a
  *Can't reach MirrorActu* page with Retry.

**Demo mode** is development (`npm run dev`) or a build with `VITE_DEMO=true`. The API loads the sample edition into an
empty database when `DEMO_CONTENT` is on (the default outside production; `SEED_CONTENT` is the old name). With
`NODE_ENV=production` both are ignored and only `SEED_SAMPLE=true` loads it, so it can never refill the live site.
Everything is labelled *Sample data*. Migration `020_remove_sample_stories.sql` removed the last sample stories from the
live database.

**Removing sample content** that an earlier version loaded into a database: Dashboard > Edition > *Remove sample
content*, or from the command line (a dry run unless you add `--yes`):

```
docker compose exec api node /opt/mirroractu/api/dist/purge-sample.js --yes
cd server && DATABASE_URL=… npm run purge-sample -- --yes        # without Docker
```

It removes sample stories, wire items, edition settings and graphics, keeps anything a person changed (and lists it),
and writes the removal to the audit log.

**Switches** (build time): `VITE_HOUSE_ADS` (house adverts and `/offers`), `VITE_PARTNER_PROMO` (the partner popup);
on the API, `OFFERS_ENABLED` (offer enquiries and offers in the sitemap). All off in production. Only switch them on
once `src/data/offers.ts` and `src/data/partner.ts` hold real, signed partners.

## Going live

1. **Settings**: `NODE_ENV=production` on the API; do **not** set `SEED_SAMPLE` or `VITE_DEMO`
   (`DEMO_CONTENT` and `SEED_CONTENT` are ignored in production).
2. **Old sample content**: run the cleanup above once, then review anything it kept.
3. **Legal**: fill in every `[ … ]` on `/legal` (company, address, registration, privacy contact, hosting, retention,
   transfers) and have it reviewed. Register with the data-protection authorities where you have readers (for example
   Kenya ODPC, Nigeria NDPC, Rwanda NCSA; South Africa needs an Information Officer).
4. **Email**: `RESEND_API_KEY` and `MAIL_FROM`, so sign-in links and moderation emails are sent.
5. **Content**: publish real stories and set up Dashboard > Edition. Until then the site says it has no stories yet.
6. **Optional**: news leads (`NEWSDATA_API_KEY` and/or `GNEWS_API_KEY`), TV listings (`TV_LISTINGS=on`, after checking TVmaze's terms), sport keys (*Live sport*), `WEATHER_USER_AGENT` (*Weather*), real adverts (`VITE_ADSENSE_*`), `MAIL_POSTAL_ADDRESS`.

## Not connected yet

- **Market quotes and commodities**: no provider; nothing is shown in production.
- **Ad server and offers**: advertisers, fares, schedules and prices in `src/data/offers.ts` are placeholders (the
  airports, time zones and places are real), so offers are off in production. Replace with the ad server and partner feeds.
- **TV listings**: built, but off until TVmaze's commercial-use terms are confirmed (`TV_LISTINGS=on`).
- **News leads**: built; needs `NEWSDATA_API_KEY` and/or `GNEWS_API_KEY` (see *News leads (dashboard)*).
- **Legal pages**: the text is written; the company details and a legal review are still needed.
