/**
 * Checks for a headline's page made complete: the publisher metadata parser (and that the
 * article's text never comes out of it), the address guard, robots.txt, the names looked up on
 * Wikipedia, trends that match, reactions, and the citation formats. No network, no database.
 * Run by check.ts.
 */
import assert from 'node:assert/strict'

import { bibEscape, bibtex, coins, cslJson, dateParts, formatStyle, highwireDate, parseName, ris, type Work } from '../../../src/lib/cite'
import { COUNTED_VOTER, nextReaction, publisherAnswer, reactionOrigin, trendMatches, voterId } from './details'
import { publicItem } from './lists'
import { LIMITS, META_FIELDS, type MetaRow, betterDescription, countWords, isPrivateIp, metaColumns, parseMeta, robotsAllows, robotsRules, ruleMatches, safeGet, safeLookup, stripTags, urlAllowed } from './publisher'
import { acceptSummary, namesIn, pickEntities } from './wiki'

export async function checkDetails(): Promise<string> {
  /* ---------- Publisher metadata ---------- */
  const SECRET = 'The minister told reporters behind closed doors that the budget would be cut by half'
  const body = `${SECRET}. ` + 'More of the article text follows here with many words. '.repeat(60)
  const html = `<!doctype html><html lang="en-GB"><head>
    <title>Ignored</title>
    <meta property="og:site_name" content="The Daily Example &amp; Co">
    <meta property="og:description" content="The publisher&#39;s own preview of the story, written for link previews, longer than the feed's.">
    <meta property="og:image" content="/media/pic.jpg">
    <meta name="keywords" content="Uganda, health, HIV, news">
    <meta property="article:tag" content="Pageant">
    <meta property="article:section" content="World">
    <meta name="author" content="https://example.com/staff/jane">
    <link rel="canonical" href="https://www.example.com/world/pageant">
    <script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Example' },
        { '@type': 'NewsArticle', headline: 'x', author: [{ '@type': 'Person', name: 'Jane Doe' }, { '@type': 'Person', name: 'Ludwig van Beethoven' }, { '@type': 'Organization', name: 'Example Media' }, { '@type': 'Person', name: 'Example Public Company Limited' }], articleSection: ['World', 'Africa'], datePublished: '2026-12-10T01:45:00Z', dateModified: '2026-12-10T03:00:00+00:00', isAccessibleForFree: 'False', articleBody: body, keywords: ['Kampala'] },
      ],
    })}</script>
    </head><body><article><p>${SECRET}</p>${'<p>Paragraph text of the article. </p>'.repeat(50)}</article></body></html>`
  const m = parseMeta(html, 'https://www.example.com/world/pageant?x=1')
  assert.deepEqual(Object.keys(m).sort(), [...META_FIELDS].sort(), 'parseMeta returns the listed fields and nothing else')
  assert.deepEqual(m.authors, ['Jane Doe', 'Ludwig van Beethoven'], 'people from JSON-LD; organisations, companies and profile links left out')
  assert.equal(parseMeta('<html><head><meta property="og:site_name" content="https://www.example.com"></head></html>', 'https://www.example.com/a').siteName, null, 'an address is not a site name')
  assert.equal(m.section, 'World')
  assert.ok(m.keywords.includes('Kampala') && m.keywords.includes('Pageant') && m.keywords.includes('Uganda') && !m.keywords.includes('news'))
  assert.equal(m.siteName, 'The Daily Example & Co')
  assert.equal(m.publishedAt, '2026-12-10T01:45:00.000Z')
  assert.equal(m.modifiedAt, '2026-12-10T03:00:00.000Z')
  assert.equal(m.image, 'https://www.example.com/media/pic.jpg', 'relative picture made absolute')
  assert.equal(m.canonical, 'https://www.example.com/world/pageant')
  assert.equal(m.lang, 'en-GB')
  assert.equal(m.free, false, 'isAccessibleForFree "False" is a paywall')
  assert.ok(m.words && m.words > 400, `words counted (${m.words})`)
  // Never the text: not in what is parsed, not in what is stored, not in what is answered.
  const stored = metaColumns(m)
  const answered = publisherAnswer({ ...stored, status: 'ok', fetched_at: new Date(), published_at: new Date(m.publishedAt!), modified_at: null } as unknown as MetaRow, 'Short feed text.', true)
  for (const [label, o] of [['parsed', m], ['stored', stored], ['answered', answered]] as const) {
    const s = JSON.stringify(o)
    assert.ok(!s.includes('closed doors') && !s.includes('Paragraph text') && !s.includes('More of the article'), `${label}: no article text`)
    assert.ok(!/articleBody/i.test(s), `${label}: no articleBody`)
    for (const [k, v] of Object.entries(o)) {
      const vals = Array.isArray(v) ? v : [v]
      for (const x of vals) if (typeof x === 'string') assert.ok(x.length <= (k === 'image' || k === 'canonical' ? LIMITS.url : LIMITS.description), `${label}.${k} is short (${x.length})`)
    }
  }
  assert.equal(answered.paywalled, true)
  assert.equal(answered.readMinutes, Math.max(1, Math.round(m.words! / 230)))
  // A page with nothing declared gives nulls, and a huge description is cut.
  const bare = parseMeta(`<html><head><meta name="description" content="${'word '.repeat(400)}"></head><body><p>hi</p></body></html>`, 'https://x.example/a')
  assert.ok(bare.description!.length <= LIMITS.description && bare.description!.endsWith('…'))
  assert.equal(bare.free, null)
  assert.equal(bare.words, null)
  assert.deepEqual(bare.authors, [])
  assert.equal(countWords('<p>One two</p><script>var a = "three four"</script> three'), 3)
  // Which summary to show.
  assert.equal(betterDescription(null, 'Publisher text'), 'Publisher text')
  assert.equal(betterDescription('Feed text that is fine.', 'Different and only a little longer text.'), 'Feed text that is fine.')
  assert.equal(betterDescription('Kampala - Her red dress', 'Kampala - Her red dress swirling around her, she beamed as she was crowned at a pageant that tackles stigma.'), 'Kampala - Her red dress swirling around her, she beamed as she was crowned at a pageant that tackles stigma.')

  /* ---------- Address guard ---------- */
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00:ec2::254', 'fc00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2001:db8::1', 'ff02::1', '2002:7f00:1::'])
    assert.ok(isPrivateIp(ip), `${ip} is refused`)
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e'])
    assert.ok(!isPrivateIp(ip), `${ip} is public`)
  for (const u of ['ftp://example.com/a', 'file:///etc/passwd', 'http://localhost/a', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'https://example.com:8443/a', 'http://user:pw@example.com/', 'http://intranet/', 'http://db.internal/x', 'javascript:alert(1)'])
    assert.equal(urlAllowed(u), null, `${u} is not fetched`)
  assert.ok(urlAllowed('https://www.example.com/news/a?b=1'))
  assert.ok(urlAllowed('http://example.com:80/x'))
  // The lookup used for every connection refuses a name that resolves to a private address.
  const refused = await new Promise<string | null>((res) => safeLookup('localhost', {}, (err) => res(err ? (err as NodeJS.ErrnoException).code ?? 'error' : null)))
  assert.ok(refused, 'localhost refused at connection time')

  /* ---------- robots.txt ---------- */
  const robots = `# comment
User-agent: Googlebot
Disallow: /

User-agent: *
Disallow: /private/
Disallow: /*.pdf$
Allow: /private/open/

User-agent: mirroractu
User-agent: OtherBot
Disallow: /world/secret
`
  const mine = robotsRules(robots, 'mirroractu')
  assert.ok(robotsAllows(mine, '/world/pageant'), 'our own group applies, not *')
  assert.ok(!robotsAllows(mine, '/world/secret-story'))
  assert.ok(robotsAllows(mine, '/private/x'), 'the * group does not apply when we have our own')
  const star = robotsRules(robots, 'somebot')
  assert.ok(!robotsAllows(star, '/private/x'))
  assert.ok(robotsAllows(star, '/private/open/x'), 'longest match wins: Allow')
  assert.ok(!robotsAllows(star, '/files/report.pdf'))
  assert.ok(robotsAllows(star, '/files/report.pdf?x=1'), '$ anchors the end')
  assert.ok(robotsAllows(robotsRules('User-agent: *\nDisallow:\n', 'mirroractu'), '/anything'), 'empty Disallow allows everything')
  assert.ok(!robotsAllows(robotsRules('User-agent: *\nDisallow: /\n', 'mirroractu'), '/news/a'))
  assert.ok(robotsAllows(robotsRules('', 'mirroractu'), '/a'), 'no rules: allowed')

  /* ---------- Names for Wikipedia ---------- */
  assert.deepEqual(namesIn("'When youth lead': Uganda pageant challenges HIV stigma"), [])
  assert.deepEqual(namesIn('Paul Kagame meets Emmanuel Macron in Kigali'), ['Paul Kagame', 'Emmanuel Macron'])
  assert.deepEqual(namesIn('Bank of Uganda holds rate as inflation eases'), ['Bank of Uganda'])
  assert.deepEqual(namesIn('Breaking News: Floods in Nairobi'), [], 'headline boilerplate is not a name')
  assert.deepEqual(namesIn('Kenya Central Bank Cuts Its Main Rate To Nine Percent'), [], 'title case says nothing about names')
  assert.deepEqual(pickEntities('Paul Kagame meets Emmanuel Macron in Kigali', 'RW'), ['Paul Kagame', 'Emmanuel Macron', 'Rwanda'])
  assert.deepEqual(pickEntities('Floods close the main road', 'KE'), ['Kenya'])
  assert.deepEqual(pickEntities('Floods close the main road', null), [])
  assert.ok(acceptSummary('Uganda', { type: 'standard', title: 'Uganda', extract: 'Uganda, officially the Republic of Uganda, is a landlocked country in East Africa.' }))
  assert.ok(!acceptSummary('Mercury', { type: 'disambiguation', title: 'Mercury', extract: 'Mercury may refer to several things that are listed here.' }), 'no disambiguation pages')
  assert.ok(!acceptSummary('Paul Kagame', { type: 'standard', title: 'Kagame family', extract: 'A long enough extract about something that is not exactly the name.' }), 'exact titles only')

  /* ---------- Trends that match ---------- */
  assert.ok(trendMatches('Komuhimbo Inayah', 'Komuhimbo Inayah crowned Miss Y+ in Kampala'))
  assert.ok(!trendMatches('Real', 'Real Madrid beat Arsenal'), 'a short single word is not enough')
  assert.ok(trendMatches('Real Madrid', 'Real Madrid beat Arsenal'))
  assert.ok(!trendMatches('Arsenal vs Chelsea', 'Real Madrid beat Arsenal'))

  /* ---------- Reactions ---------- */
  assert.equal(nextReaction(0, 1), 1)
  assert.equal(nextReaction(1, 1), 0, 'liking again takes the like back')
  assert.equal(nextReaction(1, -1), -1, 'dislike switches')
  assert.equal(nextReaction(-1, -1), 0)
  assert.equal(nextReaction(-1, 1), 1)
  assert.equal(voterId(42, 'abcdefghijklmnop'), 'r:42', 'a signed-in reader is their account')
  const v = voterId(null, 'abcdefghijklmnopq')!
  assert.match(v, /^d:[a-f0-9]{32}$/)
  assert.ok(!v.includes('abcdefghijklmnopq'), 'the browser id is hashed')
  assert.equal(voterId(null, 'abcdefghijklmnopq'), v, 'the same browser is the same voter')
  assert.equal(voterId(null, 'short'), null)
  assert.equal(voterId(null, 'has spaces and <tags> in it'), null)

  /* ---------- Citations ---------- */
  const base: Work = { id: 'x', title: 'Floods close the main road', authors: [parseName('Jane Doe')], site: 'The Standard', published: '2026-12-10T07:30:00Z', url: 'https://www.standardmedia.co.ke/floods', accessed: '2026-12-11' }
  assert.deepEqual(parseName('Jane Q. Doe'), { family: 'Doe', given: 'Jane Q.' })
  assert.deepEqual(parseName('Doe, Jane'), { family: 'Doe', given: 'Jane' })
  assert.deepEqual(parseName('Ludwig van Beethoven'), { family: 'van Beethoven', given: 'Ludwig' })
  assert.deepEqual(parseName('Martin Luther King Jr.'), { family: 'King Jr.', given: 'Martin Luther' })
  assert.deepEqual(parseName('Reuters'), { literal: 'Reuters' })
  assert.deepEqual(parseName('Nation Reporter'), { literal: 'Nation Reporter' })
  assert.deepEqual(parseName('Amélie Ngozi Okafor'), { family: 'Okafor', given: 'Amélie Ngozi' })
  assert.deepEqual(dateParts('2026-12-10'), [2026, 12, 10])
  assert.deepEqual(dateParts('2026-12-10T23:30:00-02:00'), [2026, 12, 11], 'times are read in UTC')
  assert.equal(dateParts(null), null)
  assert.equal(highwireDate('2026-01-05T10:00:00Z'), '2026/01/05')
  // One author
  assert.equal(formatStyle('apa', base), 'Doe, J. (2026, December 10). Floods close the main road. The Standard. https://www.standardmedia.co.ke/floods')
  assert.equal(formatStyle('mla', base), 'Doe, Jane. “Floods close the main road.” The Standard, 10 Dec. 2026, www.standardmedia.co.ke/floods. Accessed 11 Dec. 2026.')
  assert.equal(formatStyle('chicago-bib', base), 'Doe, Jane. “Floods close the main road.” The Standard, December 10, 2026. https://www.standardmedia.co.ke/floods.')
  assert.equal(formatStyle('chicago-note', base), '1. Jane Doe, “Floods close the main road,” The Standard, December 10, 2026, https://www.standardmedia.co.ke/floods.')
  assert.equal(formatStyle('chicago-ad', base), 'Doe, Jane. 2026. “Floods close the main road.” The Standard, December 10, 2026. https://www.standardmedia.co.ke/floods.')
  assert.equal(formatStyle('harvard', base), 'Doe, J. (2026) ‘Floods close the main road’, The Standard, 10 December. Available at: https://www.standardmedia.co.ke/floods (Accessed: 11 December 2026).')
  assert.equal(formatStyle('ieee', base), '[1] J. Doe, “Floods close the main road,” The Standard, Dec. 10, 2026. [Online]. Available: https://www.standardmedia.co.ke/floods. [Accessed: Dec. 11, 2026].')
  assert.equal(formatStyle('vancouver', base), 'Doe J. Floods close the main road [Internet]. The Standard; 2026 Dec 10 [cited 2026 Dec 11]. Available from: https://www.standardmedia.co.ke/floods')
  // Several authors, with accents and a particle
  const many: Work = { ...base, authors: ['Amélie Okafor', 'Ludwig van Beethoven', 'Jean-Paul Sartre'].map(parseName) }
  assert.equal(formatStyle('apa', many).split(' (')[0], 'Okafor, A., van Beethoven, L., & Sartre, J.-P.')
  assert.ok(formatStyle('mla', many).startsWith('Okafor, Amélie, et al. “'))
  assert.ok(formatStyle('chicago-bib', many).startsWith('Okafor, Amélie, Ludwig van Beethoven, and Jean-Paul Sartre. '))
  assert.ok(formatStyle('ieee', many).startsWith('[1] A. Okafor, L. van Beethoven, and J.-P. Sartre, '))
  assert.ok(formatStyle('vancouver', many).startsWith('Okafor A, van Beethoven L, Sartre JP. '))
  assert.ok(formatStyle('harvard', many).startsWith('Okafor, A., van Beethoven, L. and Sartre, J.-P. (2026)'))
  // A group author that is the site itself is not repeated; no date
  const group: Work = { ...base, authors: [{ literal: 'The Standard' }], published: null }
  assert.equal(formatStyle('apa', group), 'The Standard. (n.d.). Floods close the main road. Retrieved December 11, 2026, from https://www.standardmedia.co.ke/floods')
  assert.equal(formatStyle('mla', group), '“Floods close the main road.” The Standard, www.standardmedia.co.ke/floods. Accessed 11 Dec. 2026.')
  assert.ok(formatStyle('chicago-ad', group).startsWith('The Standard. n.d. “Floods'))
  // No author at all
  assert.ok(formatStyle('apa', { ...base, authors: [] }).startsWith('Floods close the main road. (2026, December 10). The Standard.'))
  assert.ok(formatStyle('mla', { ...base, authors: [] }).startsWith('“Floods close the main road.” The Standard,'))
  // Versions and notes
  assert.ok(formatStyle('apa', { ...base, version: 3 }).endsWith('floods Version 3.'))
  assert.ok(formatStyle('mla', { ...base, note: 'Found via MirrorActu: https://mirroractu.net/news/abc' }).endsWith('Found via MirrorActu: https://mirroractu.net/news/abc'), 'no stop after an address')
  // BibTeX escaping
  assert.equal(bibEscape('50% & R_D #1 $x$ {a} \\ ~ ^'), '50\\% \\& R\\_D \\#1 \\$x\\$ \\{a\\} \\textbackslash{} \\textasciitilde{} \\textasciicircum{}')
  const bib = bibtex({ ...many, title: 'Profits {up} 50% & more', version: 2 })
  assert.match(bib, /^@online\{okafor2026profits,\n/)
  assert.ok(bib.includes('author       = {Okafor, Amélie and van Beethoven, Ludwig and Sartre, Jean-Paul}'))
  assert.ok(bib.includes('title        = {{Profits \\{up\\} 50\\% \\& more}}'))
  assert.ok(bib.includes('urldate      = {2026-12-11}') && bib.includes('url          = {https://www.standardmedia.co.ke/floods}') && bib.includes('month        = dec') && bib.includes('version      = {2}'))
  assert.ok(bibtex(group).includes('author       = {{The Standard}}'), 'a group author is braced so it is not split into names')
  let depth = 0
  for (const ch of bib.replace(/\\[{}]/g, '')) depth += ch === '{' ? 1 : ch === '}' ? -1 : 0
  assert.equal(depth, 0, 'braces balance')
  // RIS lines
  const r = ris(many)
  const lines = r.split('\r\n')
  assert.equal(lines[0], 'TY  - NEWS')
  assert.equal(lines.at(-1), '', 'ends with a line break')
  assert.equal(lines.at(-2), 'ER  - ')
  assert.ok(lines.slice(0, -1).every((l) => /^[A-Z][A-Z0-9]  - /.test(l)), 'every line is "XX  - value"')
  assert.ok(lines.includes('AU  - van Beethoven, Ludwig') && lines.includes('DA  - 2026/12/10/') && lines.includes('Y2  - 2026/12/11/'))
  assert.ok(!ris({ ...base, title: 'Two\nlines' }).includes('Two\n'), 'no line breaks inside a value')
  // CSL-JSON
  const csl = JSON.parse(cslJson(group))
  assert.equal(csl[0].type, 'article-newspaper')
  assert.deepEqual(csl[0].author, [{ literal: 'The Standard' }])
  assert.equal(csl[0].issued, undefined)
  assert.deepEqual(JSON.parse(cslJson(base))[0].issued, { 'date-parts': [[2026, 12, 10]] })
  assert.ok(coins(base).startsWith('ctx_ver=Z39.88-2004&') && coins(base).includes('rft.au=Jane%20Doe') && coins(base).includes('rft_id=https%3A%2F%2Fwww.standardmedia.co.ke%2Ffloods'))


  /* ---------- Security: hostile pages, links and votes (regression) ---------- */
  {
    // Patterns that once backtracked for minutes on 1.5 MB of hostile HTML must finish at once.
    const timed = (label: string, fn: () => unknown, ms = 1500) => {
      const t = Date.now()
      fn()
      assert.ok(Date.now() - t < ms, `${label} took ${Date.now() - t} ms`)
    }
    const big = 1_400_000
    timed('unclosed <meta', () => parseMeta('<html><head>' + '<meta a'.repeat(big / 7), 'https://x.example/a'))
    timed('one huge meta attribute', () => parseMeta('<html><head><meta ' + 'a'.repeat(big) + '></head>', 'https://x.example/a'))
    timed('unclosed <script', () => parseMeta('<script '.repeat(big / 8), 'https://x.example/a'))
    timed('scripts with no end', () => parseMeta('<script type="application/ld+json">{'.repeat(big / 36), 'https://x.example/a'))
    timed('unclosed <article', () => parseMeta('<article>'.repeat(big / 9), 'https://x.example/a'))
    timed('many "<"', () => countWords('<'.repeat(big) + ' words here'))
    timed('spaces in an author', () => parseMeta(`<head><script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', author: 'a' + ' '.repeat(big / 2) + 'b' })}</script></head>`, 'https://x.example/a'))
    timed('robots wildcards', () => robotsAllows([{ allow: false, path: '/' + '*a'.repeat(40) + 'b' }], '/' + 'a'.repeat(4000)))
    // The rewritten pieces still mean what they meant.
    for (const t of ['a <b>c</b> d', 'x < y', '<<a>>', 'no tags', 'a <b c="d>e">f', '<unclosed']) assert.equal(stripTags(t), t.replace(/<[^>]*>/g, ' '), t)
    assert.ok(ruleMatches('/private', '/private/x') && !ruleMatches('/private', '/public'))
    assert.ok(ruleMatches('/*.pdf$', '/a/b.pdf') && !ruleMatches('/*.pdf$', '/a/b.pdf?x=1'))
    assert.ok(ruleMatches('/a*b*c', '/a-x-b-y-c-z') && !ruleMatches('/a*b*c', '/a-x-c-b'))
    assert.ok(ruleMatches('*', '/anything') && ruleMatches('/', '/'))
    assert.ok(!robotsAllows([{ allow: false, path: '/news/*/print' }], '/news/2026/print') && robotsAllows([{ allow: false, path: '/news/*/print' }], '/news/2026/web'))
    const ld = parseMeta(`<head><SCRIPT data-x="1" TYPE="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', author: { '@type': 'Person', name: 'Ama Owusu' } })}</SCRIPT><script>var x = "<script>"</script></head>`, 'https://x.example/a')
    assert.deepEqual(ld.authors, ['Ama Owusu'], 'JSON-LD still read, in any case')
    // A page that never answers its headers past the deadline is dropped (no network needed: an address that refuses).
    await assert.rejects(safeGet('http://127.0.0.1/'), /not allowed/)
    await assert.rejects(safeGet('http://[::ffff:7f00:1]/'), /not allowed/)
    await assert.rejects(safeGet('file:///etc/passwd'), /not allowed/)
    // An outlet's address is shown as a link: http(s) only.
    assert.equal(publicItem({ title: 't', url: 'https://a.example/x', source: { name: 'A', url: 'javascript:alert(1)' } }, false).source.url, null)
    assert.equal(publicItem({ title: 't', url: 'https://a.example/x', source: { name: 'A', url: 'https://a.example' } }, false).source.url, 'https://a.example')
    // Anonymous votes: one origin per network (an IPv6 /64) and day; never the address itself.
    const o = reactionOrigin('203.0.113.9', '2026-12-10')
    assert.match(o, /^[a-f0-9]{24}$/)
    assert.ok(!o.includes('203'))
    assert.equal(reactionOrigin('::ffff:203.0.113.9', '2026-12-10'), o, 'an IPv4 address seen as IPv6 is the same origin')
    assert.notEqual(reactionOrigin('203.0.113.10', '2026-12-10'), o)
    assert.notEqual(reactionOrigin('203.0.113.9', '2026-12-11'), o, 'a new origin each day')
    assert.equal(reactionOrigin('2001:db8:1:2:aaaa::1', '2026-12-10'), reactionOrigin('2001:db8:1:2:bbbb::9', '2026-12-10'), 'one /64 is one origin')
    assert.notEqual(reactionOrigin('2001:db8:1:2::1', '2026-12-10'), reactionOrigin('2001:db8:1:3::1', '2026-12-10'))
    assert.ok(COUNTED_VOTER.includes("'r:%'") && COUNTED_VOTER.includes('origin'), 'readers count each; anonymous votes by origin')
  }

  return 'metadata, address guard, robots.txt, Wikipedia names, trends, reactions and citations'
}
