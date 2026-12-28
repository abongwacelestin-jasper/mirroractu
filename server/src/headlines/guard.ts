/**
 * The living desks' relevance guard: Travel, Hotels, Lifestyle, Fashion and Beauty.
 *
 * Those desks are fed by a word search in headlines' titles (lists.ts, DESK_SEARCH), and a word is
 * not a subject: "raped in Ludhiana hotel" has the word hotel, "plane veers off runway" the word
 * runway, "human remains wash up at popular beauty spot" the word beauty. The search's own NOT
 * terms are a first cut; this is the safety net, run on every answer before it is stored and again
 * whenever a list is served, so a tighter rule takes effect on what is already stored.
 *
 * The rule, for one headline on one desk (deskVerdict), in this order:
 *   1. Excluded   its title or the outlet's description has a word of crime, violence, death, an
 *                 accident, war (DISTRESS), a match report (SPORT), a paid notice (PROMO), or one
 *                 of the desk's own false subjects (`exclude`). Such a story may be news, but it is
 *                 not what a reader opens the Fashion desk for, and it never leads it.
 *   2. Off topic  the title, once the desk's false friends are taken out of it ("beauty spot",
 *                 "last resort", "in dramatic fashion", "Tom Cruise"), names none of the desk's
 *                 subjects (`topic`). The title, not the description: the title is what a desk
 *                 shows.
 *   3. Otherwise it stays.
 * Deliberately strict: a good story lost ("Dead Sea resorts reopen") costs a desk one headline of
 * twenty-five; a wrong one kept costs the desk its credibility. Fewer and right, not more and wrong.
 * Plain word lists, no scores and no model: every refusal can be read off this file.
 *
 * A section of the outlet's own site decides too (`sections`), where a desk has one: a headline
 * whose address is filed by its outlet under /entertainment/ or /bollywood/ is not a Travel story,
 * whatever word its title has ("…After Kabini Safari Incident", at /entertainment-news/bollywood/).
 *
 * Two news desks have a lighter guard of their own (NEWS_GUARDS): no crime-and-death exclusion,
 * since deaths in a storm are that desk's news.
 *   Climate   fed by a search in titles for six terms, one of which, "drought", is also how the
 *             sports pages say a team has not won lately ("…Amid Super Bowl Drought"). A title
 *             stays when it names the subject in words that mean nothing else (climate, emissions,
 *             extreme weather…), or has "drought" and no word of the sports pages.
 *   Sport     fed by the index's sports category: only the outlet's own section can refuse
 *             (a celebrity engagement at /entertainment/celebrity/).
 * Every other desk and the editions are not guarded: unknown desk, every item stays.
 */

type Guard = {
  /** The desk's subjects. Looked for in the title only, after `friends` are removed from it. */
  topic: RegExp
  /** Phrases in which a subject word means something else. Removed from the title before `topic` is tried. */
  friends?: RegExp
  /** The desk's own false subjects, in the title or the description. */
  exclude?: RegExp
  /** Sections of an outlet's own site whose stories are not this desk's: one whole folder of the address, never its last part (the article's own name). */
  sections?: RegExp
}

/** A news desk's guard: no DISTRESS, SPORT or PROMO exclusion over the whole text. */
type NewsGuard = {
  /** Words that name the subject and mean nothing else in a headline. In the title, after `friends` are removed. */
  topic?: RegExp
  /** Words that name the subject only when the title has none of `weakUnless`. */
  weak?: RegExp
  weakUnless?: RegExp
  friends?: RegExp
  sections?: RegExp
}

/** The outlet files it under entertainment or celebrity news. */
const SHOW_SECTIONS = /^(?:entertainment(?:-news)?|bollywood|hollywood|tollywood|celebrity|celebrities|celebs?|showbiz|gossip)$/
/** …or under entertainment, celebrity or sport. */
const SHOW_AND_SPORT_SECTIONS = /^(?:entertainment(?:-news)?|bollywood|hollywood|tollywood|celebrity|celebrities|celebs?|showbiz|gossip|sports?(?:-news)?|other-sports|cricket|football|soccer|nfl|nba)$/

/** The folder of the address that `sections` refuses, or null: every part of the path but the last (the article's own name). */
function sectionOf(url: string | null | undefined, sections: RegExp): string | null {
  if (!url) return null
  const parts = url.replace(/^https?:\/\/[^/?#]*/i, '').split(/[?#]/)[0].toLowerCase().split('/').filter(Boolean)
  for (let i = 0; i < parts.length - 1; i++) if (sections.test(parts[i])) return parts[i]
  return null
}

/** Whole words or phrases, any case. */
const words = (list: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, 'iu')
const everyWord = (list: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, 'giu')

/** Crime, violence, death, accidents and war: never on a living desk, whatever else the headline says. */
export const DISTRESS = words(
  [
    // Sexual violence and crimes against children.
    'rape[ds]?|raping|rapists?|gang-?rap\\w*|molest\\w*|sexual(?:ly)? (?:assault\\w*|abus\\w*|harass\\w*)|sex (?:offender|offenders|trafficking|crime|crimes|abuse|attack)|pa?edophil\\w*|child abuse|minor (?:girl|boy)|lured',
    // Killing.
    'murder\\w*|homicides?|manslaughter|kill(?:s|ed|ing|ings)?|slain|stabb\\w*|shot dead|shoot-?out|shooter|mass shooting|shooting (?:at|in|leaves|suspect|victim|victims)|gunm[ae]n|gunfire|gunshots?',
    // Death.
    'dead|dies|died|deaths?|body found|human remains|corpses?|fatal\\w*|suicides?|drown\\w*',
    // Police and courts.
    'police|arrest\\w*|jail\\w*|prison\\w*|sentenced|convicted|charged with|on the run|kidnap\\w*|abduct\\w*|traffick\\w*|robbery|robberies|robbed|robbers?|burglar\\w*|thefts?|thie(?:f|ves)|fraud\\w*|scam\\w*|smuggl\\w*',
    'cocaine|heroin|narcotics|fentanyl|drug (?:bust|ring|dealer|dealers|trafficking|charges)|pounds of (?:weed|marijuana|cocaine)|gets \\d+ (?:months|years)',
    // Accidents.
    'crash(?:es|ed)?|collisions?|collided|veers? off|veered off|overshoots?|overshot|near miss|emergency landing|derail\\w*|capsiz\\w*|explosions?|exploded|blazes?|arson',
    'injur\\w*|uninjured|wounded|victims?|casualt\\w*|traged(?:y|ies)|tragic|horrific|gruesome',
    // Fires. Not the bare word (a "fire sale", a look that is "on fire").
    '(?:goes|go|went|going) up in flames|engulfed in flames|caught fire|catch(?:es)? fire|fire (?:breaks|broke) out|(?:tunnel|hotel|resort|house|bus|car|factory|forest|bush|wild) ?fires?|wildfires?|jump(?:s|ed)? to safety',
    // War and political violence.
    'war crimes?|air ?strikes?|missiles?|shelling|militants?|terror\\w*|bombings?|bombed|bombers?|car bomb|bomb (?:threat|blast|attack|scare)|hostages?|massacres?|genocide|hezbollah|houthis?|hamas|attack(?:s|ed|ers?)?|assault\\w*',
  ].join('|')
)

/** Match reports and the words of the sports pages ("cruise past", "in iconic fashion with teammates", "scores a beauty"). */
export const SPORT = words(
  'nfl|nba|nhl|mlb|mls|fifa|uefa|ufc|wwe|ipl|premier league|la liga|serie a|bundesliga|champions league|world cup|super bowl|bowl game|play-?offs?|quarterbacks?|touchdowns?|goalkeepers?|strikers?|midfielders?|teammates?|head coach|wickets?|innings|test match|t20|odi|grand prix|formula (?:1|one)|football|soccer|cricket|rugby|basketball|baseball|hockey|tennis|boxers?|boxing (?:match|bout|champion|title|ring)|tournaments?|championships?|semi-?finals?|quarter-?finals?|hat-?tricks?|scores? (?:twice|a goal|the winner|for)|cruis(?:e|es|ed|ing) (?:past|to victory|to a win|to win|into the)'
)

/** Paid notices and press releases that a word search brings in as if they were news. */
export const PROMO = words('sponsored message|sponsored content|pr ?newswire|globe ?newswire|business wire|flash sale|sitewide savings')

export const DESK_GUARDS: Record<string, Guard> = {
  travel: {
    topic: words(
      "travel|travell?ers?|travell?ing|tourism|overtourism|tourists?|airlines?|airfares?|flights?|visa-free|e-?visas?|visas?|passports?|cruises|cruise (?:ship|ships|line|lines|passengers|holiday|holidays|season)|safaris?|destinations?|holidaymakers?|vacation(?:s|ers)?|getaways?|staycations?|itinerar(?:y|ies)|backpack\\w*|sightseeing|road trips?|national parks?|layovers?|stopovers?"
    ),
    friends: everyWord('tom cruise|cruise missiles?|cruise control|cruis(?:e|es|ed|ing) (?:past|to|into|through)|time[- ]travel\\w*|visa (?:inc|card|cards|stock|shares|earnings)|flights? of (?:fancy|stairs)'),
    // Visas as immigration politics, and Visa the payments company, are not travel.
    exclude: words('mastercard|deport\\w*|asylum|h-?1b|green cards?|migrants?|immigration (?:raid|raids|crackdown)'),
    sections: SHOW_AND_SPORT_SECTIONS,
  },
  hotels: {
    // The plural, the trade's own words and its groups name the subject. A single "hotel" in a
    // headline is most often only where something happened, so it counts only in a hospitality phrase.
    topic: words(
      "hotels|hoteliers?|resorts?|hospitality|airbnb|marriott|hilton|hyatt|accor|radisson|ihg|ritz-?carlton|sheraton|kempinski|guesthouses?|safari lodges?|eco-?lodges?|bed and breakfasts?|where to stay|room rates|(?:luxury|boutique|new|budget|five-star|5-star|four-star|4-star|beachfront|historic|eco|design|flagship|landmark|heritage|grand) hotel|hotel (?:group|groups|chain|chains|brand|brands|opens|opening|openings|reopens|reopening|review|reviews|deal|deals|rooms|rates|prices|occupancy|bookings?|industry|sector|market|operator|operators|guests|stays?|developer|development|portfolio|investment|awards?|expansion|giant|owner|owners|revenue|demand|suites?|spa)"
    ),
    friends: everyWord('paris hilton|perez hilton|last resort|resort(?:s|ed|ing)? to|hotel (?:california|rwanda|transylvania|quarantine)'),
    sections: SHOW_AND_SPORT_SECTIONS,
  },
  lifestyle: {
    topic: words(
      "lifestyles?|wellness|well-?being|self-?care|mindfulness|meditation|yoga|recipes?|cooking|cookbooks?|chefs?|cuisine|cocktails?|brunch|food trends?|street food|interior design\\w*|d[eé]cor|home (?:makeover|makeovers|renovation|renovations|organisation|organization|styling)|houseplants?|gardening|gardeners?|parenting|healthy (?:eating|living|habits|ageing|aging)|work-life balance|slow living|minimalism|hobb(?:y|ies)|dating (?:tips|advice|apps?|trends?)|relationship (?:advice|tips|expert|experts|goals|trends?)|sleep (?:tips|habits|routine|hygiene)|morning routines?|new year'?s resolutions?|declutter\\w*"
    ),
    friends: everyWord(
      'recipe for (?:disaster|success|chaos|trouble|failure|victory|growth|peace|change|conflict|defeat|collapse|confusion|winning)|lifestyle audits?|(?:lavish|flashy|extravagant|criminal) lifestyles?|(?:well-?being|wellness|welfare) checks?|cooking (?:gas|fuel|the books)'
    ),
    exclude: words('ivermectin'),
  },
  fashion: {
    // No bare "runway" (an airport has one), "style", "designer", "model" or "collection".
    topic: words(
      "fashion|fashionistas?|couture|streetwear|menswear|womenswear|knitwear|sportswear|activewear|athleisure|footwear|outerwear|swimwear|lingerie|ready-to-wear|red carpet|met gala|best[- ]dressed|street style|style (?:icon|icons|tips|guide|trends?|file|notes|evolution)|stylists?|designer (?:collection|collections|label|labels|brand|brands|wear|bags?|dress|dresses)|(?:spring|summer|autumn|fall|winter|resort|capsule|bridal|debut) collection|runway (?:shows?|looks?|collection|debut|models?)|catwalks?|outfits?|wardrobes?|handbags?|sneakers|denim|gowns?|vogue|gucci|dior|prada|chanel|versace|balenciaga|louis vuitton|lvmh|kering|herm[eè]s|burberry|zara|shein|uniqlo|supermodels?|ankara|kitenge|aso[- ]ebi"
    ),
    // "…in dramatic fashion" is how a match was won; "back in vogue" and "rolls out the red carpet" are figures of speech.
    friends: everyWord(
      "in (?:(?:a|the|very|truly|typically|such) )?(?:iconic|dramatic|stunning|spectacular|similar|typical|true|grand|emphatic|thrilling|style|fine|fitting|timely|convincing|dominant|dominating|clinical|ruthless|bizarre|comical|heroic|historic|record-breaking|remarkable|incredible|unbelievable|wild|epic|familiar|orderly|controversial|impressive|commanding|comfortable|brutal|heartbreaking|agonising|agonizing|devastating|ugly|chaotic|same|rapid|quick|swift|peaceful|bloody|cruel|cold-blooded|execution-style) fashion|after a fashion|old[- ]fashioned|fashion(?:s|ed|ing) (?:a|an|the|out|from|into|his|her|their)|(?:in|into) vogue|roll(?:s|ed|ing)? out (?:the |a )?red carpet|red carpet (?:welcome|treatment|for)"
    ),
    exclude: words('planes?|aircraft|pilots?|airports?|taxiway|airstrip|take-?off|emergency landing'),
  },
  beauty: {
    topic: words(
      "beauty|k-beauty|skincare|skin care|make-?up|cosmetics|cosmetic (?:surgery|procedures?|treatments?|brand|brands|industry|giant|company)|fragrances?|perfumes?|perfumery|haircare|hair care|hairstyles?|haircuts?|hair (?:colou?r|loss|growth|trends?|products?|salon|salons|stylist|stylists|dye|oil|routine|tips|removal|transplants?)|sunscreens?|spf|serums?|moisturi[sz]ers?|retinol|lipsticks?|lip (?:balm|balms|gloss|liner)|mascara|eyeliner|eyeshadow|concealer|skin (?:routine|barrier|tone|types?|tints?)|dermatolog\\w*|manicures?|pedicures?|nail (?:polish|art|trends?|salon|salons)|botox|anti-?age?ing|sephora|ulta|l'or[eé]al|est[eé]e lauder|fenty|glossier|nivea|shiseido|coty|salons?|barbers?|shea butter"
    ),
    // A beauty spot is a place, a beauty of a goal is a goal, the make-up of a squad is its members.
    friends: everyWord(
      "beauty spots?|beauty of|what a beauty|(?:a|absolute|real) beauty(?=[^\\p{L}\\p{N} ]|$| (?:from|against|past|as)(?![\\p{L}\\p{N}]))|(?:natural|scenic|outstanding|raw) beauty|sleeping beauty|beauty and the beast|black beauty|american beauty|beauty sleep|beauty (?:queens?|pageants?|contests?)|make-?up (?:game|games|date|dates|class|classes|exam|exams|of)|serum institute|fragrance (?:of|that)"
    ),
    // Make-up as a film's craft (an actor's hours in the chair, prosthetics, a monster's face) is a screen story, not beauty.
    exclude: words(
      "prosthetics?|special effects|sfx|make-?up (?:process|chair|trailer|department|effects|test|tests)|(?:hours?|minutes) (?:in|of|putting on|applying|getting into|to apply|to put on) (?:(?:his|her|their|the|a|an|that|this|full|heavy) )?(?:\\S+ ){0,3}make-?up|(?:monster|creature|zombie|vampire|werewolf|clown|alien|villain|character|stage|movie|film|horror|halloween|oscar-winning|old-age) make-?up"
    ),
  },
}

/** The living desks: the desks the full guard covers. */
export const GUARDED_DESKS = Object.keys(DESK_GUARDS)

export const NEWS_GUARDS: Record<string, NewsGuard> = {
  climate: {
    topic: words(
      "climate|global (?:warming|heating)|warming (?:planet|world|climate|oceans?|seas?)|emissions?|carbon|net[- ]zero|greenhouse|extreme weather|renewables?|renewable energy|clean energy|fossil fuels?|decarboni[sz]\\w*|heat ?waves?|sea[- ]levels?|cop\\d\\d"
    ),
    weak: words('droughts?|drought-\\w+'),
    // Any word of the sports pages in the title: there a drought is a run without a win.
    weakUnless: SPORT,
    // …and the commonest such phrases, also outside sport ("box office drought", "IPO drought").
    friends: everyWord(
      '(?:super bowl|title|trophy|silverware|goal|goalscoring|scoring|play-?off|postseason|championship|win|winless|medal|touchdown|home run|wicket|cup|major|grand slam|oscar|emmy|grammy|box office|hit|sales|ipo|funding|deal|podium|victory)s? droughts?|droughts? (?:of|without) (?:goals|wins|titles|trophies|runs|hits|medals)|\\d+[- ](?:game|match|race|start|inning|fight|tournament)s?[- ]droughts?'
    ),
    sections: SHOW_AND_SPORT_SECTIONS,
  },
  sport: { sections: SHOW_SECTIONS },
}

/** Every desk with a guard of either kind: what is put through it when stored, served, and as the server starts. */
export const ALL_GUARDED_DESKS = [...GUARDED_DESKS, ...Object.keys(NEWS_GUARDS)]

const tidy = (s: string | null | undefined) =>
  String(s ?? '')
    .normalize('NFKC')
    .replace(/[’‘ʼ`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()

export type Verdict = { ok: boolean; why: 'unguarded' | 'on-topic' | 'excluded' | 'off-topic'; term?: string }

/** May this headline be on this desk, and if not, why (the word that decided it). See the rule at the top. */
export function deskVerdict(desk: string | null | undefined, item: GuardedItem): Verdict {
  const guard = desk ? DESK_GUARDS[desk] : undefined
  if (!guard) return desk && NEWS_GUARDS[desk] ? newsVerdict(NEWS_GUARDS[desk], item) : { ok: true, why: 'unguarded' }
  const title = tidy(item.title)
  const text = `${title} . ${tidy(item.description)}`
  for (const rule of [DISTRESS, SPORT, PROMO, guard.exclude]) {
    const hit = rule?.exec(text)
    if (hit) return { ok: false, why: 'excluded', term: hit[0].toLowerCase() }
  }
  const section = guard.sections ? sectionOf(item.url, guard.sections) : null
  if (section) return { ok: false, why: 'excluded', term: `/${section}/` }
  const hit = guard.topic.exec(guard.friends ? title.replace(guard.friends, ' ') : title)
  return hit ? { ok: true, why: 'on-topic', term: hit[0].toLowerCase() } : { ok: false, why: 'off-topic' }
}

/** A news desk's verdict (NEWS_GUARDS): the outlet's own section first, then the title's words. */
function newsVerdict(guard: NewsGuard, item: GuardedItem): Verdict {
  const section = guard.sections ? sectionOf(item.url, guard.sections) : null
  if (section) return { ok: false, why: 'excluded', term: `/${section}/` }
  if (!guard.topic && !guard.weak) return { ok: true, why: 'on-topic' }
  const whole = tidy(item.title)
  const title = guard.friends ? whole.replace(guard.friends, ' ') : whole
  const hit = guard.topic?.exec(title) ?? (guard.weak && !guard.weakUnless?.test(whole) ? guard.weak.exec(title) : null)
  return hit ? { ok: true, why: 'on-topic', term: hit[0].toLowerCase() } : { ok: false, why: 'off-topic' }
}

/** What the guard reads of a headline. `url`: the article's address, for the outlet's own section; without it that rule is skipped. */
export type GuardedItem = { title: string; description?: string | null; url?: string | null }

export const deskAccepts = (desk: string | null | undefined, item: GuardedItem) => deskVerdict(desk, item).ok

/** A desk's items without those the guard refuses. Any other desk, or none: unchanged. */
export function guardItems<T extends GuardedItem>(desk: string | null | undefined, items: T[]): T[] {
  return desk && (DESK_GUARDS[desk] || NEWS_GUARDS[desk]) ? items.filter((i) => deskAccepts(desk, i)) : items
}
