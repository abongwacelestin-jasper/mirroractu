/**
 * A check of what is tidied in other outlets' headlines before a reader sees them: summaries
 * (tidyDescription), titles cut mid-word (wholeTitle), desks (the Climate and Sport guards, the
 * outlet's own section, the Africa desk's titles), sites that are not news outlets (sourceBlocked)
 * and bylines (publisher.ts, parseMeta). Every "real" case is a headline as the live site served it
 * on 28 December 2026; the counter-examples prove good data is left alone. No network, no database.
 *
 *   cd server && npx tsx src/headlines/check-quality.ts        (also run by check.ts)
 */
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

import { answer, merge } from './engine'
import { ALL_GUARDED_DESKS, GUARDED_DESKS, NEWS_GUARDS, deskAccepts, deskVerdict, guardItems } from './guard'
import { DESCRIPTION_MAX, DESK_CATEGORY, DESK_SEARCH, INDEX_TITLE_CUT, NOT_NEWS_SOURCES, blockedSources, cleanItems, cutTitle, describe, onAfricaDesk, publicItem, sourceBlocked, tidyDescription, titleCut, toItems, wholeTitle } from './lists'
import { byline, parseMeta } from './publisher'

export function checkQuality(): string {
  let cases = 0
  const same = (got: unknown, want: unknown, what: string) => {
    cases++
    assert.deepEqual(got, want, what)
  }

  /* ---------- Summaries ---------- */

  const LOKMAT = 'Lokmat Times'
  // Real: a template key where the summary should be (two Real Madrid cards on the Sport desk).
  same(tidyDescription('web.meta:description:home', { title: 'Mbappé: 25 goals in 24 matches', source: 'Real Madrid CF | Web Oficial' }), null, 'a template key is not a summary')
  for (const placeholder of ['{{ article.description }}', 'Read about {{title}} here on our site today', '${description}', '%s', 'Latest on %s from our reporters', 'undefined', 'null', 'N/A', '[object Object]', 'Description', 'No description available.', 'seo.article.default_description', 'page-description', 'https://www.example.com/news/story-1', 'Lorem ipsum dolor sit amet'])
    same(tidyDescription(placeholder, { title: 'A headline about something else' }), null, `placeholder: ${placeholder}`)
  // Real: Lokmat Times repeats the headline, then the summary, then an advertisement for itself.
  same(
    describe("No Power Connections for New Borewells, Drinking Water to Get Priority: K'taka Govt on Drought Situation - Karnataka Chief Minister D.K. Shivakumar on Monday said drinking water would be given the highest priority amid the worsening ... Get Latest News on National only on lokmattimes.com", {
      title: "No Power Connections for New Borewells, Drinking Water to Get Priority: K'taka Govt on Drought Situation",
      source: LOKMAT,
    }),
    'Karnataka Chief Minister D.K. Shivakumar on Monday said drinking water would be given the highest priority amid the worsening…',
    'the headline in front and the promotional tail go; the outlet’s own words stay as written'
  )
  same(
    describe('South Africa, Iran Condemn US Military Strikes Against Cuba - Johannesburg, Dec 28: South Africa on Monday strongly condemned the recent United States military strikes against Cuba, describing them ... Get Latest News on International only on lokmattimes.com', {
      title: 'South Africa, Iran Condemn US Military Strikes Against Cuba',
      source: LOKMAT,
    }),
    'Johannesburg, Dec 28: South Africa on Monday strongly condemned the recent United States military strikes against Cuba, describing them…',
    'the same, with a dateline'
  )
  // Real: Hindustan Times sends the headline and its section as the summary.
  same(tidyDescription('Drinking water first: K’taka CM signals curbs on farm use, new borewells amid drought | Bengaluru News', { title: 'Drinking water first: K’taka CM signals curbs on farm use, new borewells amid drought', source: 'Hindustan Times' }), null, 'only the headline and a section label: nothing')
  same(
    tidyDescription('The sharp nudge came during last week’s state BJP meetings in Nagpur where party leaders warned the lawmakers of strict action if they did not step up their outreach | Mumbai news', { title: 'Spend time in constituency, not secretariat: Maharashtra BJP tells MLAs, MPs on drought outreach', source: 'Hindustan Times' }),
    'The sharp nudge came during last week’s state BJP meetings in Nagpur where party leaders warned the lawmakers of strict action if they did not step up their outreach',
    'a section label after a bar goes'
  )
  // Real: Times Now appends its section and its own name.
  same(
    tidyDescription('The FAA has temporarily prohibited US airlines from flying in Cuban airspace until 2 pm EST due to safety concerns linked to military activities. , World News, Times Now', { title: 'US Bars American Airlines From Cuban Airspace Amid Military Tensions With Havana, Flights Diverted', source: 'Times Now' }),
    'The FAA has temporarily prohibited US airlines from flying in Cuban airspace until 2 pm EST due to safety concerns linked to military activities.',
    'the section and the outlet’s name after the last sentence go'
  )
  // Real: Pulse Kenya ends on "Read more."; Yahoo Sports opens with the photo's credit.
  same(tidyDescription('A viral video of Uganda’s Hoima City Stadium has ignited a heated debate on X between Kenyan and Ugandan fans over aesthetics, cost, and Nairobi’s Talanta Stadium. Read more.', {}), 'A viral video of Uganda’s Hoima City Stadium has ignited a heated debate on X between Kenyan and Ugandan fans over aesthetics, cost, and Nairobi’s Talanta Stadium.', '"Read more." goes')
  same(tidyDescription('[Getty Images] Arsenal manager Mikel Arteta has been able to call on William Saliba again in recent weeks.', {}), 'Arsenal manager Mikel Arteta has been able to call on William Saliba again in recent weeks.', 'a photo credit in front goes')
  // Real: The Star (Reuters) scatters word joiners through the text.
  same(tidyDescription('PRETORIA, Dec 28 (Reuters) - \u2060England have added veteran spinner Jack Leach \u2060to their squad.', {}), 'PRETORIA, Dec 28 (Reuters) - England have added veteran spinner Jack Leach to their squad.', 'invisible characters go')
  // The other tails the rule knows, each after a real sentence.
  const real = 'The central bank held its main rate at 9 percent on Tuesday.'
  for (const tail of ['Read more on example.com', 'Read more at The Example', 'Read the full story here', 'Click here to read the full report.', 'Subscribe to our newsletter for daily updates.', 'Follow us on X and Facebook for more', 'Get the latest news on Business only on example.co.ke', 'Read more »'])
    same(tidyDescription(`${real} ${tail}`, { title: 'Central bank holds rate' }), real, `tail: ${tail}`)
  same(tidyDescription(`${real} | The Example`, { source: 'The Example' }), real, 'the site’s name after a bar')
  same(tidyDescription(`${real} - The Example`, { source: 'The Example' }), real, 'the site’s name after a dash')
  // Nothing real remains: nothing is shown, rather than an advertisement.
  for (const hollow of ['Subscribe to our newsletter.', 'Click here to read more.', 'Read more', 'Follow us on Facebook', 'The Example', 'theexample.com', 'Watch live.', 'Bengaluru News', 'VIDEO'])
    same(tidyDescription(hollow, { title: 'Central bank holds rate', source: 'The Example', url: 'https://www.theexample.com/a/central-bank' }), null, `hollow: ${hollow}`)
  // The headline again, in any dress.
  same(tidyDescription('Central bank holds rate!', { title: 'Central Bank holds rate' }), null, 'the headline again')
  same(tidyDescription('Central bank holds rate at 9 percent', { title: 'Central bank holds rate at 9 percent as inflation cools, governor says' }), null, 'the beginning of the headline')
  same(tidyDescription('Central bank holds rate as inflation cools | VIDEO', { title: 'Central bank holds rate as inflation cools' }), null, 'the headline and a label')

  /* Good summaries are left exactly as they are. */
  const untouched: [string, { title?: string; source?: string; url?: string }][] = [
    // Legitimately short (real: London Evening Standard, Simple Flying, Yahoo Sports).
    ['More controversy following Sunday’s London derby', { title: 'Arsenal FC: New footage reveals ‘foul on William Saliba’ before Crystal Palace goal', source: 'London Evening Standard' }],
    ['Cyberattacks are on the rise, so should ticket sales be more protected?', { title: "What Would Happen To $242 Billion In Airline Ticket Sales If IATA's Settlement System Was Hacked?", source: 'Simple Flying' }],
    ['A round-up of the latest Barcelona news and rumors', { title: 'FC Barcelona News: 28 December 2026', source: 'Yahoo Sports' }],
    ['Rates held at 9%.', { title: 'Central bank decision due today' }],
    // The outlet's name, or another's, in the middle of a sentence (real: Yahoo Sports quoting BBC Radio Nottingham).
    ['Hodge told BBC Radio Nottingham that players like Ola Aina, Callum Hudson-Odoi and Ryan Yates could be loaned out or sold after barely featuring this season.', { title: "'There will be quite a lot of movement this January' - Hodge", source: 'Yahoo Sports' }],
    ['Speaking to Lokmat Times on Monday, the minister said drinking water would come first.', { title: 'Water first, says minister', source: LOKMAT }],
    ['The minister said so in an interview with Times Now', { title: 'Minister rules out a fare rise', source: 'Times Now' }],
    // The words of a promotion inside a real sentence, not as a tail.
    ['Readers who subscribe to the paper will get the supplement free, the publisher said on Monday.', { title: 'Paper launches weekend supplement' }],
    ['Critics say the plan lets users click here and there without ever reading the terms they agree to.', { title: 'New consent rules proposed' }],
    ['England face South Africa in the second Test in Centurion - follow live scores and updates.', { title: 'South Africa vs England LIVE: Second Test, day three, Centurion', source: 'BBC' }],
    // A dateline, a bar inside the text, a figure in brackets.
    ['PRETORIA, Dec 28 (Reuters) - England have added veteran spinner Jack Leach to their squad for the third test against South Africa.', { title: 'Cricket-England call up Leach for third test in Cape Town', source: 'The Star' }],
    ['In 2026 | Andhra goes from drought to deluge, and the year tested the State’s water security in ways few had planned for.', { title: 'A year of water' }],
    // French, Portuguese, Arabic, and scripts written without spaces.
    ['Au moins vingt et une personnes ont perdu la vie dans une bousculade à Yaoundé, au Cameroun, avant le concert du rappeur français samedi. Ses futures dates en Afrique sont annulées.', { title: 'Après le drame de Yaoundé, le rappeur Tiakola annule le reste de sa tournée africaine', source: 'Télérama' }],
    ['Le Sénégal renoue avec les financements du FMI après deux ans de crise.', { title: 'Après l’accord du FMI, le Sénégal doit négocier un allègement massif de sa dette', source: 'La Tribune' }],
    ['Le taux reste inchangé.', { title: 'La banque centrale se réunit aujourd’hui' }],
    ['O governo anunciou esta segunda-feira um novo pacote de apoio às famílias afetadas pelas cheias no sul do país.', { title: 'Cheias: governo aprova apoio de emergência', source: 'Público' }],
    ['أعلنت وزارة الصحة المصرية اليوم عن خطة جديدة لتطوير المستشفيات في المحافظات.', { title: 'مصر تعلن خطة لتطوير المستشفيات', source: 'الأهرام' }],
    ['مصر تفوز باللقب', { title: 'نهائي كأس الأمم الأفريقية' }],
    ['日本銀行は政策金利を据え置いた。', { title: '日銀、金利据え置き' }],
    ['ธนาคารกลางคงอัตราดอกเบี้ย', { title: 'ผลการประชุมวันนี้' }],
  ]
  for (const [text, ctx] of untouched) same(tidyDescription(text, ctx), text, `left alone: ${text.slice(0, 50)}`)
  // Never longer than before, never a word that was not there (only a final "..." becomes "…").
  for (const [text, ctx] of untouched) assert.ok(text.includes(String(describe(text, ctx)).replace(/…$/, '')), `describe only trims: ${text.slice(0, 40)}`)
  same(describe(`${'A long sentence about the budget. '.repeat(40)}`, {})!.length <= DESCRIPTION_MAX, true, 'still cut to length')
  same(describe(null), null, 'no summary stays none')
  same(tidyDescription(tidyDescription(`${real} Read more.`)!), real, 'run twice, nothing more is taken')

  /* ---------- Titles cut mid-word ---------- */

  const PUNCH = 'https://punchng.com/cuba-attack-us-history-of-military-interventions-in-latin-america/'
  const ICT = 'https://www.ictworks.org/apply-now-e200000-grants-for-african-e-waste-ventures/'
  // Real: Punch's page title stops at "Latin A" (its og:title says "…Latin America"); the index sent it on.
  same(titleCut('US history of military interventions in Latin A', PUNCH), 'word', 'cut in the middle of "America"')
  same(wholeTitle('US history of military interventions in Latin A', PUNCH), 'US history of military interventions in Latin…', 'cut back to the last whole word, and said so')
  // Real: ICTworks' "…African E-Waste Ventures - ICTworks", cut by the index at the hyphen.
  same(titleCut('Apply Now: €200,000 Grants for African E', ICT), 'compound', 'cut at the hyphen of "E-Waste"')
  same(wholeTitle('Apply Now: €200,000 Grants for African E', ICT), 'Apply Now: €200,000 Grants for African E…', 'kept, and said so')
  // Real: a 200-character title with no ellipsis, ending inside a bracket.
  const long = 'Transforming a BMW R90 into an all-chrome bobber with a custom springer fork and 1000cc upgrade! The "BMW R Springer “Chrome”" custom by Lord Drake Kustoms in Vélez-Málaga, Spain [World Custom Machine'
  same(long.length, INDEX_TITLE_CUT, 'the sample is the index’s cut length')
  same(wholeTitle(long, 'https://japan.webike.net/moto_news/x'), `${long.slice(0, long.lastIndexOf(' '))}…`, 'the index’s cut at 200 characters is said so')
  for (const t of ['US history of military interventions in Latin A', 'Apply Now: €200,000 Grants for African E', long]) {
    const once = wholeTitle(t, t.startsWith('US') ? PUNCH : ICT)
    same(wholeTitle(once, t.startsWith('US') ? PUNCH : ICT), once, 'run twice, the same')
    assert.ok(once.endsWith('…') && once.length <= t.length + 1 && t.startsWith(once.slice(0, -1)), 'only a cut and an ellipsis: no word added')
  }
  // Whole titles, left alone: a capital or an abbreviation at the end, single letters that are words, other scripts.
  const wholeTitles: [string, string][] = [
    ['Why doctors now recommend more Vitamin D', 'https://x.example/health/why-doctors-now-recommend-more-vitamin-d/'],
    ['Inter go top of Serie A', 'https://x.example/sport/inter-go-top-of-serie-a'],
    ['Opposition unveils its Plan B', 'https://x.example/politics/opposition-unveils-its-plan-b.html'],
    ['Spike Lee to remake Malcolm X', 'https://x.example/film/2026/dec/28/spike-lee-to-remake-malcolm-x'],
    ['Trump says tariffs will protect the US', 'https://x.example/world/trump-says-tariffs-will-protect-the-usa'],
    ['Minister rejects claims by the IMF', 'https://x.example/minister-rejects-claims-by-the-imf-and-world-bank'],
    ['Kenya signs trade deal with the EU', 'https://x.example/kenya-signs-trade-deal-with-the-european-union'],
    ['Rwanda beats Benin 2-1 in Kigali', 'https://x.example/rwanda-beats-benin-in-kigali'],
    ['OPEC Monthly Oil Market Report, December 2026', 'https://seekingalpha.com/article/4980528-opec-monthly-oil-market-report-december-2026'],
    ['Startup closes its Series A', 'https://x.example/12345'],
    ['Meet Mr X', 'https://x.example/meet-mr-xavier-the-man-behind-the-mask'], // under four words: too little to line up with the address
    ['Après le drame de Yaoundé, le rappeur Tiakola annule le reste de sa tournée africaine', 'https://www.telerama.fr/musique/apres-le-drame-de-yaounde-le-rappeur-tiakola-annule-le-reste-de-sa-tournee-africaine-7029876.php'],
    ['Cheias em Moçambique: o que se sabe até agora', 'https://x.example/cheias-em-mocambique-o-que-se-sabe-ate-agora'],
    ['Le Sénégal doit négocier un allègement massif de sa dette', 'https://www.latribune.fr/article/afrique/45496877326727/apres-l-accord-du-fmi-le-senegal-doit-negocier-un-allegement-massif-de-sa-dette'],
    ['مصر تعلن خطة جديدة لتطوير المستشفيات', 'https://x.example/news/2026/12/28/123456'],
    ['Markets close higher…', 'https://x.example/markets-close-higher-as-oil-falls'],
    ['What next for the BBC?', 'https://x.example/what-next-for-the-bbc-after-the-review'],
  ]
  for (const [t, u] of wholeTitles) {
    same(titleCut(t, u), null, `not cut: ${t}`)
    same(wholeTitle(t, u), t, `left alone: ${t}`)
  }
  // A single letter that IS the end of the address's title: whole ("…Vitamin D" above). The same title at a longer address cannot be told from a cut:
  // it keeps every letter and gains an ellipsis, which is the cautious side.
  same(wholeTitle('Inter go top of Serie A', 'https://x.example/inter-go-top-of-serie-a-after-derby-win'), 'Inter go top of Serie A…', 'ambiguous: nothing is removed')
  same(wholeTitle('No address to compare with in Latin A', null), 'No address to compare with in Latin A', 'without an address, nothing is judged')
  // The beginning cut off inside brackets (real: Sports Illustrated's WWE Raw preview): not a headline, not shown.
  same(cutTitle('26): Special Start Time, Match Card, How to Watch & Live Stream'), true, 'a first word that closes a bracket it never opened')
  for (const t of ['(Video) Minister speaks', '[Updated] Flood warnings', '26 dead in Kashmir storm', 'iPhone sales rise', '2026: the year in review', 'Mbappé: 25 goals in 24 matches']) same(cutTitle(t), false, `a whole beginning: ${t}`)

  /* ---------- Stored and served ---------- */

  const gnews = (title: string, url: string, description: string | null, source = { id: 's', name: 'Outlet', url: 'https://outlet.example', country: 'ng' }) => ({ id: url, title, description, url, publishedAt: '2026-12-28T10:00:00.000Z', lang: 'en', source })
  const stored = toItems([gnews('US history of military interventions in Latin A', PUNCH, 'After Trump announced an attack on Cuba, a look at US military interventions in Latin America, from Guatemala in 1954 to Venezuela in 2026.', { id: 'p', name: 'Punch Newspapers', url: 'https://punchng.com', country: 'ng' })], [])
  same(stored[0].title, 'US history of military interventions in Latin…', 'a new headline is stored already repaired')
  same(stored[0].description, 'After Trump announced an attack on Cuba, a look at US military interventions in Latin America, from Guatemala in 1954 to Venezuela in 2026.', 'and its good summary untouched')
  // A row stored before the rules existed leaves through publicItem, repaired on the way out.
  const old = { title: 'Safe Evacuation of Tourists from Sonamarg Major Challenge for Administration: Omar Abdullah', url: 'https://www.lokmattimes.com/national/safe-evacuation-of-tourists-from-sonamarg/', source: { name: LOKMAT, url: 'https://www.lokmattimes.com/' }, description: 'Safe Evacuation of Tourists from Sonamarg Major Challenge for Administration: Omar Abdullah - Srinagar, Dec 28: Jammu and Kashmir Chief Minister Omar Abdullah on Monday termed the safe evacuation of stranded tourists ... Get Latest News on National only on lokmattimes.com' }
  same(publicItem(old, false).description, 'Srinagar, Dec 28: Jammu and Kashmir Chief Minister Omar Abdullah on Monday termed the safe evacuation of stranded tourists…', 'an old row is tidied as it is served')
  same(publicItem({ title: 'Apply Now: €200,000 Grants for African E', url: ICT, source: { name: 'ICTworks', url: null } }, false).title, 'Apply Now: €200,000 Grants for African E…', 'and its title')
  same(publicItem(publicItem(old, false), false), publicItem(old, false), 'served twice, the same')

  /* ---------- Sites that are not news outlets ---------- */

  const madrid = { title: 'Mbappé: 25 goals in 24 matches', url: 'https://www.realmadrid.com/en-US/news/football/first-team/latest-news/mbappe-25-goals', source: { name: 'Real Madrid CF | Web Oficial', url: 'https://www.realmadrid.com/' }, description: 'web.meta:description:home' }
  same(sourceBlocked(madrid), true, 'the club’s own site is not a news outlet')
  same(sourceBlocked({ url: 'https://www.arsenal.com/news/every-alessia-russo-goal-in-2026', source: { url: 'https://www.arsenal.com/' } }), true, 'nor is this one')
  same(sourceBlocked({ url: 'https://shop.realmadrid.com/x' }), true, 'subdomains included')
  same(sourceBlocked({ url: 'https://news.example/x', source: { url: 'https://www.realmadrid.com/' } }), true, 'the outlet’s address counts too')
  for (const u of ['https://www.bbc.com/sport/football/articles/real-madrid-win', 'https://notrealmadrid.com/x', 'https://realmadrid.com.example.org/x', 'https://sports.yahoo.com/soccer/articles/arsenal.com-says', 'https://www.goal.com/en/news/arsenal']) same(sourceBlocked({ url: u }), false, `an outlet writing about the club stays: ${u}`)
  same(cleanItems([madrid, { title: 'Real Madrid beat Sevilla to go top', url: 'https://www.bbc.com/sport/football/articles/abc', source: { name: 'BBC', url: 'https://www.bbc.com/' } }], []).map((i) => i.source.name), ['BBC'], 'never listed, when stored or served')
  same(answer('desk:sport', 'sport', { items: [madrid as any], fetched_at: new Date(), age_s: 60 }, []).items.length, 0, 'a stored one is not served')
  // The setting: more hosts, in any spelling; "-host" takes a built-in one off; nonsense is ignored.
  same(blockedSources(''), NOT_NEWS_SOURCES, 'no setting: the built-in ones')
  same(blockedSources('Example-FC.com, https://www.press.example.org/news  -arsenal.com, not a host, .com, *'), ['realmadrid.com', 'example-fc.com', 'press.example.org'], 'the setting is read')
  same(sourceBlocked({ url: 'https://www.arsenal.com/news/x' }, blockedSources('-arsenal.com')), false, 'a built-in one can be taken off')
  same(sourceBlocked({ url: 'https://example-fc.com/news/x' }, blockedSources('example-fc.com')), true, 'an added one is refused')
  same(NOT_NEWS_SOURCES.length <= 5, true, 'the built-in list stays short: only sites seen misbehaving')

  /* ---------- Desks ---------- */

  same(GUARDED_DESKS.slice().sort(), ['beauty', 'fashion', 'hotels', 'lifestyle', 'travel'], 'the living desks keep their full guard')
  same(Object.keys(NEWS_GUARDS).sort(), ['climate', 'sport'], 'two news desks have the lighter one')
  same(ALL_GUARDED_DESKS.length, 7, 'and the engine puts all seven through it')
  // Every word Climate searches for is a word its guard knows: nothing it asks for is thrown away for being asked.
  for (const term of DESK_SEARCH.climate.split(' OR ').map((t) => t.replace(/"/g, ''))) same(deskAccepts('climate', { title: `Report: ${term} in 2027` }), true, `climate knows "${term}"`)
  same(DESK_CATEGORY.sport, 'sports', 'Sport is the index’s category: only the outlet’s own section can refuse')

  // Real: an NFL story on the Climate desk, matched on "Drought".
  const cowboys = { title: '“Get Off My Back”: Cowboys Legend Tired of “Carrying” Dak Prescott & Co With His Legacy Amid Super Bowl Drought', url: 'https://www.essentiallysports.com/nfl-active-news-cowboys-get-off-my-back', description: 'Former Dallas Cowboys player gave Dak Prescott and his team a reality check after appearing during the Jacksonville face-off.' }
  same(deskVerdict('climate', cowboys), { ok: false, why: 'off-topic' }, 'a Super Bowl drought is not a drought')
  for (const t of ['Arsenal end 22-year title drought with win at Anfield', 'India’s ICC trophy drought goes on after final defeat', 'Striker ends goal drought in cup tie', 'Hollywood’s box office drought deepens', 'Lakers snap 5-game drought', 'Rory McIlroy ends major drought', 'Tennis: Murray ends long drought with Doha win'])
    same(deskAccepts('climate', { title: t }), false, `climate must refuse: ${t}`)
  // Real: the rest of that day's Climate desk stays, deaths included (this desk has no crime-and-death rule).
  for (const t of [
    'Death toll rises after extreme weather in India Kashmir',
    'Pamba river water levels plummet to record low as early drought fears grip Keralam',
    'The making of this Ontario wine tells the story of trade upheaval and climate change',
    'K’taka CM Shivakumar Seeks Ashoka’s Support On Drought Relief, BJP Leader Says State Must Pay More',
    'Over 50 farmers ‘seek euthanasia’ in Maharashtra, cite drought and mounting debt',
    'Choking fires, deadly heat and devastating floods: 2026 in extreme weather',
    'Suzlon Energy share price jumps 7%; renewable energy stock down 40% in 2026: Should you buy or sell? Outlook for 2027',
    'Exam Fees Waived, But Drought-Hit Maharashtra Students In Mumbai Battle Hunger, Rising Rents',
    'Climate change putting pressure on Switzerland’s wildlife: WWF',
    "India's free trade ambitions could face challenges unless it addresses its carbon emissions",
    'Land of fire and drought: how extreme weather affected UK wildlife in 2026',
    'Dorset wildlife faced drought, storms and coastal erosion',
    'Paisalo Digital addresses Maharashtra drought concern; asset quality stays resilient',
    'In 2026 |Andhra goes from drought to deluge, tiger trails to turtle nests',
    'World Cup hosts told to cut emissions from stadiums', // a subject word that means nothing else outweighs the sports pages
    'Global warming is shortening ski seasons, study finds',
  ])
    same(deskAccepts('climate', { title: t, description: 'Two people were killed, police said.' }), true, `climate must keep: ${t}`)

  // Real: a Bollywood story led Travel on the word "Safari"; its outlet files it under /entertainment-news/bollywood/.
  const kohli = { title: 'Naseeruddin Shah Offers Support To Virat Kohli-Anushka Sharma After Kabini Safari Incident: It Is Terrifying...', url: 'https://www.timesnownews.com/entertainment-news/bollywood/naseeruddin-shah-offers-support-article-1', description: 'Actor Naseeruddin Shah has expressed sympathy for Virat Kohli and Anushka Sharma following the recent Kabini safari incident.' }
  same(deskVerdict('travel', kohli), { ok: false, why: 'excluded', term: '/entertainment-news/' }, 'the outlet’s own section says it is not a travel story')
  same(deskAccepts('travel', { ...kohli, url: undefined }), true, 'without the address, that rule is skipped (as before)')
  // Real travel headlines of that day stay, whatever their outlet's folders are called.
  for (const [t, u] of [
    ['Govt in Parliament: Cleared over ₹615 crore for west coast projects to boost tourism', 'https://www.cnbctv18.com/travel/govt-in-parliament-cleared-over-rs615-crore-123.htm'],
    ['Winter Travel Alert: 7 Avalanche-Prone Areas In India Travellers Should Know About', 'https://www.news18.com/photogallery/lifestyle/travel/avalanche-prone-areas-123.html'],
    ['South Korea eases visa paperwork for Indians with three premium cards from 2027', 'https://economictimes.indiatimes.com/nri/migrate/south-korea-eases-visa-paperwork/articleshow/1.cms'],
    ['Indian yard launches river cruise ship Viking Brahmaputra', 'https://news.calypso.com.ua/en/hcsl-launches-viking-brahmaputra-howrah'],
    // The word is in the article's own name, not a folder: it is not a section.
    ['Tourism board hires a Bollywood director for its new campaign', 'https://x.example/travel/bollywood'],
    ['Safari bookings rise as entertainment tax is cut', 'https://x.example/news/entertainment-tax-cut-lifts-safari-bookings/'],
  ])
    same(deskAccepts('travel', { title: t, url: u }), true, `travel must keep: ${t}`)
  // Real: a celebrity engagement on the Sport desk, filed by Yahoo under /entertainment/celebrity/.
  const dunne = { title: 'Suni Lee, Harper Murray, Eileen Gu, Jutta Leerdam And More React to Livvy Dunne’s Engagement to Paul Skenes', url: 'https://www.yahoo.com/entertainment/celebrity/articles/suni-lee-harper-murray-123.html' }
  same(deskVerdict('sport', dunne), { ok: false, why: 'excluded', term: '/entertainment/' }, 'not a sport story by its outlet’s own filing')
  for (const u of ['https://www.bbc.com/sport/football/articles/cm5yyez7eq1qo', 'https://sports.yahoo.com/soccer/articles/courtois-three-four-years-left', 'https://www.theguardian.com/sport/2026/dec/28/stadiums-clean-renewable-energy', 'https://www.pulse.co.ke/story/konshens-sparks-kenya-uganda-debate'])
    same(deskAccepts('sport', { title: 'Any sport headline: police, death and crashes are sport news too', url: u, description: 'He died aged 25.' }), true, `sport keeps: ${u}`)
  same(guardItems('sport', [dunne, { title: 'Callum Ferris: Former Portadown player dies aged 25', url: 'https://www.bbc.com/sport/football/articles/x' }]).length, 1, 'guardItems covers the news desks')
  same(answer('desk:climate', 'climate', { items: [{ ...cowboys, source: { name: 'Essentially Sports', url: null } } as any, { title: 'Climate change putting pressure on Switzerland’s wildlife: WWF', url: 'https://www.swissinfo.ch/eng/climate-adaptation/x', source: { name: 'Swissinfo', url: null } } as any], fetched_at: new Date(), age_s: 60 }, []).items.map((i) => i.source.name), ['Swissinfo'], 'a stored off-desk headline is not served on the desk')
  same(deskVerdict('world', cowboys).why, 'unguarded', 'other desks are untouched')
  same(deskVerdict('africa', kohli).why, 'unguarded', 'Africa’s own list is not guarded by words')

  // The Africa desk merges the African editions' lists, which are searches in titles AND descriptions.
  // Real, off the desk: the country is only in the description.
  for (const [list, t] of [
    ['ed:NG', 'OPEC Monthly Oil Market Report, December 2026'],
    ['ed:EG', "World’s oldest pyramid' built 25,000 years ago was not made by humans, archaeologists claim"],
    ['ed:ZA', "‘Law of the jungle’, ‘gunboat diplomacy’: How the world reacted to Trump's Cuba attack"],
  ])
    same(onAfricaDesk(list, { title: t }), false, `not on the Africa desk: ${t}`)
  // Real, on the desk: the title names the country, its people, its capital, or another African country; in English or French.
  for (const [list, t] of [
    ['ed:ZA', 'South Africa, Iran Condemn US Military Strikes Against Cuba'],
    ['ed:ZA', 'SA condemns US strikes on Cuba as ‘act of aggression’, demands special UN session'],
    ['ed:ZA', 'Cricket-England call up Leach for third test in Cape Town'],
    ['ed:EG', 'Egyptian foreign minister arrives in Syria on 1st visit since Assad regime’s fall'],
    ['ed:EG', '6 Arab, Muslim countries express concern over Sudan'],
    ['ed:NG', 'Nok head: A 2,500-year-old sculpture from Nigeria made by a lost African culture'],
    ['ed:CI', 'En Côte d’Ivoire, premier pays producteur au monde, l’avenir du cacao menacé par le réchauffement climatique'],
    ['ed:CM', 'Après le drame de Yaoundé, le rappeur Tiakola annule le reste de sa tournée africaine'],
    ['ed:SN', 'Après l’accord du FMI, le Sénégal doit négocier un allègement massif de sa dette'],
    ['ed:MA', 'Maroc-Sénégal : la fraternité spirituelle au cœur de la 46e édition des Journées culturelles islamiques'],
    ['ed:CD', 'RDC : Kinshasa annonce un nouveau gouvernement'],
    ['ed:KE', 'Kenyan runners sweep the podium in Valencia'],
    ['desk:africa', 'Field Museum renovations will bring Egypt back into Africa'],
    ['desk:africa', 'Anything its own title search brought'],
    ['ed:GB', 'An edition outside Africa is not judged here'],
  ])
    same(onAfricaDesk(list, { title: t }), true, `on the Africa desk: ${t}`)
  same(onAfricaDesk('ed:NG', { title: 'Niger junta expels envoy' }), false, 'Niger is not Nigeria')
  same(onAfricaDesk('ed:ZA', { title: 'Visa delays hit students' }), false, '"SA" only in capitals, as a word')
  const row = (key: string, title: string, id: string) => ({ key, items: [publicItem({ title, url: `https://${id}.example/a`, source: { name: id, url: null }, publishedAt: '2026-12-28T10:00:00.000Z' }, false)], fetched_at: new Date(), age_s: 60 })
  same(
    merge('desk:africa', 'africa', [row('desk:africa', 'African Union calls for end to hostilities between Sudan and Ethiopia', 'a'), row('ed:NG', 'OPEC Monthly Oil Market Report, December 2026', 'b'), row('ed:NG', 'Lagos port reopens after strike', 'c')], []).items.map((i) => i.source.name).sort(),
    ['a', 'c'],
    'the merged desk leaves the passing mention out'
  )
  same(merge('x', 'x', [row('ed:NG', 'OPEC Monthly Oil Market Report, December 2026', 'b')], []).items.length, 1, 'merging for anything else is unchanged')
  same(answer('ed:NG', 'Nigeria', row('ed:NG', 'OPEC Monthly Oil Market Report, December 2026', 'b'), []).items.length, 1, 'and the edition itself keeps it: its search is the edition’s business')

  /* ---------- Bylines ---------- */

  // Real: a publisher's page gave "/author/ians/" as its author.
  for (const junk of ['/author/ians/', 'author/jane-doe', './team/jane', '//cdn.example.com/a', 'https://www.example.com/author/jane', 'www.example.com/staff', 'lokmattimes.com', 'example.co.ke/authors/1', 'ians/', 'jane@example.com', '{{author}}', ''])
    same(byline(junk), null, `not a name: ${junk}`)
  for (const [raw, name] of [
    ['By Jane Doe', 'Jane Doe'],
    ['by: Jane Doe', 'Jane Doe'],
    ['Written by Ama Owusu', 'Ama Owusu'],
    ['Par Amadou Diallo', 'Amadou Diallo'],
    // Staff and agency bylines stay as the publisher wrote them (real: Punch's "Agency Report").
    ['Agency Report', 'Agency Report'],
    ['Staff Reporter', 'Staff Reporter'],
    ['AFP/Reuters', 'AFP/Reuters'],
    ['PTI / IANS', 'PTI / IANS'],
    ['IANS', 'IANS'],
    ['Wayan Vota', 'Wayan Vota'],
    ['J.K. Rowling', 'J.K. Rowling'],
    ['Jean-Pierre N’Diaye', 'Jean-Pierre N’Diaye'],
    ['José António dos Santos', 'José António dos Santos'],
    ['محمد علي', 'محمد علي'],
    ['Byron Bay', 'Byron Bay'],
    ['Paris Hilton', 'Paris Hilton'],
  ])
    same(byline(raw), name, `a name: ${raw}`)
  const page = (authors: unknown) => parseMeta(`<html><head><meta property="og:site_name" content="Example Times"><meta name="author" content="/author/ians/"><script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', author: authors })}</script></head></html>`, 'https://www.example.com/a')
  same(page([{ '@type': 'Person', name: 'By Jane Doe', url: 'https://www.example.com/author/jane' }, { '@type': 'Person', name: '/author/ians/' }]).authors, ['Jane Doe'], 'parseMeta keeps the name and drops the path')
  same(page('/author/ians/').authors, [], 'a page with only a path has no author')
  same(page('Agency Report').authors, ['Agency Report'], 'an agency byline stays')

  return `${cases} cases of summaries, cut titles, desks, non-news sites and bylines, from live examples`
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(`Headline quality check passed (${checkQuality()}).`)
