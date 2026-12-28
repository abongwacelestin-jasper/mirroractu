import React, { useId } from 'react'

/**
 * The drawings of "How we work". Each one explains a mechanism that exists in the code, named
 * in its comment; if that code changes, the drawing and its legend (pages/StandardsPage.tsx)
 * change with it.
 *
 * Drawn here as inline SVG, in the brand's own language: solid ink for what is established, the
 * logo's scan lines for what is open or belongs to someone else, the dashed signal axis between
 * them. Ink comes from currentColor, so a drawing works on paper and on ink; the signal colour
 * and the paper ground come from the site's tokens. Every drawing is one image with a title and
 * a description; the numbered marks match the legend printed beside it.
 */

const SIGNAL = 'var(--color-signal)'
const i = (n: number) => ({ '--i': n }) as React.CSSProperties

/** Ids that are safe inside url(#…). */
const useIds = () => useId().replace(/[^a-zA-Z0-9]/g, '')

function Svg({ w, h, title, desc, children }: { w: number; h: number; title: string; desc: string; children: (ids: { hatch: string; plate: string }) => React.ReactNode }) {
  const id = useIds()
  const hatch = `h${id}`
  const plate = `p${id}`
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-labelledby={`t${id} d${id}`} className="block h-auto w-full" style={{ fontFamily: 'inherit' }}>
      <title id={`t${id}`}>{title}</title>
      <desc id={`d${id}`}>{desc}</desc>
      <defs>
        {/* The "still open / not ours" texture of the logo: two on, two off. */}
        <pattern id={hatch} width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="2" fill="currentColor" /></pattern>
        {/* The faint lines of a picture an outlet sent no file for. */}
        <pattern id={plate} width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="1" fill="currentColor" opacity="0.18" /></pattern>
      </defs>
      {children({ hatch, plate })}
    </svg>
  )
}

const Box = ({ x, y, w, h, n = 0, r = 4, stroke = 'currentColor', dashed = false }: { x: number; y: number; w: number; h: number; n?: number; r?: number; stroke?: string; dashed?: boolean }) => (
  <rect className="std-node" style={i(n)} x={x} y={y} width={w} height={h} rx={r} fill="#fff" stroke={stroke} strokeWidth={1.25} strokeDasharray={dashed ? '4 3' : undefined} />
)

const T = ({ x, y, children, size = 12, bold = false, soft = false, anchor = 'start', fill = 'currentColor', n = 0 }: { x: number; y: number; children: React.ReactNode; size?: number; bold?: boolean; soft?: boolean; anchor?: 'start' | 'middle' | 'end'; fill?: string; n?: number }) => (
  <text className="std-node" style={i(n)} x={x} y={y} fontSize={size} fontWeight={bold ? 650 : 400} textAnchor={anchor} fill={fill} opacity={soft ? 0.72 : 1}>{children}</text>
)

/** The numbered mark that the legend refers to. */
const Num = ({ x, y, k, n = 0 }: { x: number; y: number; k: number; n?: number }) => (
  <g className="std-node" style={i(n)}>
    <circle cx={x} cy={y} r={9.5} fill="currentColor" stroke="var(--color-paper)" strokeWidth={2} />
    <text x={x} y={y + 3.9} fontSize={11} fontWeight={700} textAnchor="middle" fill="#fff">{k}</text>
  </g>
)

/** A solid connector that draws itself, with an arrowhead where it arrives. */
function Flow({ d, tip, dir, n = 0, dashed = false }: { d: string; tip: [number, number]; dir: 'r' | 'l' | 'd' | 'u'; n?: number; dashed?: boolean }) {
  const [x, y] = tip
  const head = dir === 'r' ? `M${x - 7} ${y - 4} L${x} ${y} L${x - 7} ${y + 4}` : dir === 'l' ? `M${x + 7} ${y - 4} L${x} ${y} L${x + 7} ${y + 4}` : dir === 'd' ? `M${x - 4} ${y - 7} L${x} ${y} L${x + 4} ${y - 7}` : `M${x - 4} ${y + 7} L${x} ${y} L${x + 4} ${y + 7}`
  return (
    <g fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      {dashed ? <path className="std-node" style={i(n)} d={d} strokeDasharray="4 4" /> : <path className="std-line" style={i(n)} pathLength={1} d={d} />}
      <path className="std-node" style={i(n + 3)} d={head} />
    </g>
  )
}

/** Lines of body text, as a reader sees them from a distance. */
const Lines = ({ x, y, w, rows, gap = 7, n = 0 }: { x: number; y: number; w: number; rows: number; gap?: number; n?: number }) => (
  <g className="std-node" style={i(n)} stroke="currentColor" strokeWidth={1.5} opacity={0.38} strokeLinecap="round">
    {Array.from({ length: rows }, (_, k) => <path key={k} d={`M${x} ${y + k * gap} H${x + (k === rows - 1 ? w * 0.62 : w)}`} />)}
  </g>
)

/** The mark of another outlet's material: a small square of scan lines. */
const OtherSquare = ({ x, y, hatch, s = 11 }: { x: number; y: number; hatch: string; s?: number }) => (
  <g>
    <rect x={x} y={y} width={s} height={s} rx={2} fill={`url(#${hatch})`} opacity={0.7} />
    <rect x={x + 0.5} y={y + 0.5} width={s - 1} height={s - 1} rx={2} fill="none" stroke="currentColor" opacity={0.6} />
  </g>
)

/* ---------- The mirror ---------- */

/**
 * The idea the site is named for, and the layout of every MirrorActu story
 * (components/story/StoryParts.tsx): what is confirmed on one side of the signal axis, what is
 * still open on the other, each statement facing its counterpart.
 */
export function MirrorFigure() {
  const rows = [152, 118, 136, 96]
  return (
    <Svg w={400} h={232} title="Confirmed and still open, side by side" desc="Two columns face each other across a dashed vertical axis. On the left, under Confirmed, four solid bars: what is established. On the right, under Still open, the same four bars drawn in scan lines: what is not yet known.">
      {({ hatch }) => (
        <>
          <g className="std-node" style={i(0)}>
            <rect x={24} y={20} width={12} height={12} fill="currentColor" />
            <text x={44} y={31} fontSize={14} fontWeight={650} fill="currentColor">Confirmed</text>
            <rect x={224} y={20} width={12} height={12} fill={`url(#${hatch})`} />
            <text x={244} y={31} fontSize={14} fontWeight={650} fill="currentColor">Still open</text>
          </g>
          {rows.map((w, k) => (
            <g key={k} className="std-node" style={i(k + 1)}>
              <rect x={176 - w} y={54 + k * 34} width={w} height={16} fill="currentColor" />
              <rect x={224} y={54 + k * 34} width={w} height={16} fill={`url(#${hatch})`} />
              <path d={`M24 ${80 + k * 34} H176 M224 ${80 + k * 34} H376`} stroke="currentColor" opacity={0.22} />
            </g>
          ))}
          <path className="std-node" style={i(0)} d="M200 6 V226" stroke={SIGNAL} strokeWidth={1.5} strokeDasharray="5 5" />
          <circle className="std-node" style={i(0)} cx={200} cy={26} r={6.5} fill={SIGNAL} />
          <g className="std-node" style={i(6)} fontSize={12.5} fill="currentColor" opacity={0.78}>
            <text x={24} y={214}>What is established</text>
            <text x={224} y={214}>What is not yet known</text>
          </g>
        </>
      )}
    </Svg>
  )
}

/* ---------- A headline's journey ---------- */

/**
 * How another outlet's headline reaches a page here, and what is not taken on the way.
 * server/src/headlines/engine.ts (lists from GNews, kept with their age), publisher.ts (the
 * page's own metadata; the article's text is thrown away), pages/NewsPage.tsx (what is shown).
 */
export function HeadlineJourney() {
  return (
    <Svg w={340} h={446} title="How another outlet’s headline reaches a page on MirrorActu" desc="The outlet publishes an article on its own site. GNews, a news index, lists its headline. MirrorActu’s server asks GNews for the listing and, separately, reads the details the outlet’s page gives about the article. The article’s text is not taken: that line stops before the server. The page on MirrorActu is marked Not MirrorActu reporting and has a button to read the article at the outlet.">
      {({ hatch, plate }) => (
        <>
          {/* 1: the outlet's site */}
          <Box x={14} y={16} w={140} h={88} />
          <T x={30} y={36} bold n={1}>The outlet’s site</T>
          <rect className="std-node" style={i(1)} x={26} y={46} width={84} height={6} fill="currentColor" />
          <g className="std-node" style={i(1)} fill="none" stroke="currentColor" strokeWidth={1.25}>
            <rect x={26} y={60} width={30} height={26} rx={2} />
            <path d="M29 82 L38 71 L44 77 L48 73 L53 82" strokeLinejoin="round" />
          </g>
          <Lines x={64} y={63} w={76} rows={4} n={1} />
          <Num x={14} y={16} k={1} n={1} />

          {/* 2: GNews */}
          <Flow d="M154 56 H212" tip={[214, 56]} dir="r" n={2} />
          <Box x={214} y={32} w={112} h={48} n={3} />
          <T x={230} y={52} bold n={3}>GNews</T>
          <T x={230} y={68} size={11} soft n={3}>a news index</T>
          <Num x={214} y={32} k={2} n={3} />

          {/* The listing, down to our server */}
          <Flow d="M270 80 V232 H252" tip={[250, 232]} dir="l" n={4} />
          <T x={260} y={190} size={11} soft anchor="end" n={5}>the listing</T>

          {/* 4: the page's own details */}
          <Flow d="M50 104 V232 H88" tip={[90, 232]} dir="r" n={5} />
          <T x={65} y={159} size={11} soft n={6}>page</T>
          <T x={65} y={172} size={11} soft n={6}>details</T>
          <Num x={50} y={162} k={4} n={6} />

          {/* 5: the article's text stops */}
          <path className="std-node" style={i(6)} d="M120 104 V174" stroke="currentColor" strokeWidth={1.5} strokeDasharray="4 4" />
          <path className="std-node" style={i(7)} d="M105 177 H135" stroke={SIGNAL} strokeWidth={3.5} strokeLinecap="round" />
          <T x={136} y={140} size={11} soft n={7}>article text</T>
          <Num x={120} y={136} k={5} n={7} />

          {/* 3: our server */}
          <Box x={90} y={204} w={160} h={56} n={7} />
          <T x={106} y={227} bold n={8}>MirrorActu’s server</T>
          <T x={106} y={244} size={11} soft n={8}>keeps each list and its age</T>
          <Num x={90} y={204} k={3} n={8} />

          {/* 6: the page here */}
          <Flow d="M170 260 V290" tip={[170, 292]} dir="d" n={9} />
          <Box x={30} y={292} w={280} h={140} n={10} />
          <g className="std-node" style={i(11)}>
            <OtherSquare x={48} y={306} hatch={hatch} />
            <text x={66} y={315.5} fontSize={11.5} fontWeight={650} fill="currentColor">Not MirrorActu reporting</text>
            <rect x={48} y={328} width={150} height={8} fill="currentColor" />
            <rect x={48} y={341} width={112} height={8} fill="currentColor" />
            <rect x={214} y={326} width={80} height={52} rx={3} fill="var(--color-paper)" />
            <rect x={214} y={326} width={80} height={52} rx={3} fill={`url(#${plate})`} stroke="currentColor" strokeOpacity={0.35} />
            <text x={214} y={392} fontSize={10.5} fill="currentColor" opacity={0.72}>from the outlet</text>
            <rect x={48} y={394} width={136} height={24} rx={12} fill={SIGNAL} />
            <text x={60} y={410} fontSize={11.5} fontWeight={650} fill="var(--color-ink)">Read at the outlet</text>
            <path d="M166 410 L173 403 M167.5 403 H173 V408.5" fill="none" stroke="var(--color-ink)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
          </g>
          <Lines x={48} y={362} w={150} rows={3} n={11} />
          <Num x={30} y={292} k={6} n={11} />
        </>
      )}
    </Svg>
  )
}

/* ---------- The anatomy of a story ---------- */

/**
 * What every story by MirrorActu's editors carries (pages/StoryPage.tsx, the Story type in
 * data/index.ts, and the story form's rules in server/src/routes/admin.ts: one to three sources).
 */
export function StoryAnatomy() {
  const facts = [118, 96, 108]
  return (
    <Svg w={340} h={404} title="The parts of a MirrorActu story" desc="A story page, top to bottom: the MirrorActu mark with the desk and date; the headline; when it was updated, its risk tier and its version; two columns, Confirmed in solid bars and Still open in scan lines, either side of a dashed axis; a list of up to three sources, each with a label saying the part it plays; and a link to report a correction.">
      {({ hatch }) => (
        <>
          <Box x={14} y={14} w={312} h={376} />
          {/* 1: our mark */}
          <g className="std-node" style={i(1)}>
            <rect x={30} y={30} width={6} height={14} fill="currentColor" />
            <rect x={38} y={30} width={6} height={14} fill={`url(#${hatch})`} />
            <circle cx={37} cy={31} r={2.2} fill={SIGNAL} />
            <text x={52} y={41} fontSize={11.5} fontWeight={650} fill="currentColor">MirrorActu</text>
            <rect x={122} y={34} width={38} height={6} fill="currentColor" opacity={0.3} />
            <rect x={166} y={34} width={46} height={6} fill="currentColor" opacity={0.3} />
            <rect x={30} y={56} width={228} height={10} fill="currentColor" />
            <rect x={30} y={72} width={168} height={10} fill="currentColor" />
          </g>
          <Num x={300} y={37} k={1} n={1} />

          {/* 2: version */}
          <T x={30} y={103} size={11} soft n={2}>Updated · risk tier · version</T>
          <Num x={300} y={99} k={2} n={2} />
          <path className="std-node" style={i(2)} d="M30 116 H310" stroke="currentColor" opacity={0.2} />

          {/* 3 and 4: confirmed, still open */}
          <g className="std-node" style={i(3)}>
            <rect x={30} y={127} width={11} height={11} fill="currentColor" />
            <text x={47} y={137} fontSize={12} fontWeight={650} fill="currentColor">Confirmed</text>
            <rect x={184} y={127} width={11} height={11} fill={`url(#${hatch})`} />
            <text x={201} y={137} fontSize={12} fontWeight={650} fill="currentColor">Still open</text>
          </g>
          {facts.map((w, k) => (
            <g key={k} className="std-node" style={i(4 + k)}>
              <path d={`M30 ${152 + k * 24} H156 M184 ${152 + k * 24} H310`} stroke="currentColor" opacity={0.2} />
              <rect x={30} y={160 + k * 24} width={w} height={8} fill="currentColor" />
              <rect x={184} y={160 + k * 24} width={w} height={8} fill={`url(#${hatch})`} />
            </g>
          ))}
          <path className="std-node" style={i(3)} d="M170 122 V226" stroke={SIGNAL} strokeWidth={1.5} strokeDasharray="5 4" />
          <circle className="std-node" style={i(3)} cx={170} cy={126} r={5} fill={SIGNAL} />
          <Num x={140} y={132} k={3} n={4} />
          <Num x={300} y={132} k={4} n={5} />
          <path className="std-node" style={i(6)} d="M30 238 H310" stroke="currentColor" opacity={0.2} />

          {/* 5: sources */}
          <T x={30} y={258} bold n={7}>Sources</T>
          <T x={84} y={258} size={11} soft n={7}>one to three, each with its role</T>
          <Num x={300} y={254} k={5} n={7} />
          {[['Primary record', 124], ['Corroboration', 96]].map(([role, w], k) => (
            <g key={k} className="std-node" style={i(8 + k)}>
              <rect x={30} y={270 + k * 24} width={92} height={18} rx={9} fill="none" stroke="currentColor" strokeWidth={1.1} />
              <text x={76} y={282.6 + k * 24} fontSize={10.5} textAnchor="middle" fill="currentColor">{role}</text>
              <rect x={134} y={276 + k * 24} width={w as number} height={6} fill="currentColor" opacity={0.8} />
              <path d={`M286 ${284 + k * 24} L294 ${276 + k * 24} M288 ${276 + k * 24} H294 V${282 + k * 24}`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
            </g>
          ))}
          <g className="std-node" style={i(10)} opacity={0.5}>
            <rect x={30} y={318} width={92} height={18} rx={9} fill="none" stroke="currentColor" strokeWidth={1.1} strokeDasharray="3 3" />
            <path d="M134 327 H236" stroke="currentColor" strokeWidth={1.5} strokeDasharray="3 3" />
          </g>
          <path className="std-node" style={i(10)} d="M30 348 H310" stroke="currentColor" opacity={0.2} />

          {/* 6: corrections */}
          <T x={30} y={373} size={11.5} bold n={11}>Report a correction</T>
          <T x={141} y={373} size={14} bold fill={SIGNAL} n={11}>+</T>
          <Num x={300} y={369} k={6} n={11} />
        </>
      )}
    </Svg>
  )
}

/* ---------- How a trend list is assembled ---------- */

/**
 * "Trending on the web": three outside sources, each asked by the server for its public list,
 * each shown as its own list under its own name (server/src/webtrends/sources.ts and engine.ts,
 * components/feed/WebTrends.tsx).
 */
export function TrendAssembly() {
  const src: [number, string, string][] = [[8, 'Google Trends', 'rising searches'], [118, 'GDELT', 'most outlets'], [228, 'Wikipedia', 'most read']]
  const cols: [number, string][] = [[24, 'Searches'], [128, 'In the news'], [232, 'Wikipedia']]
  return (
    <Svg w={340} h={398} title="How the trend lists are put together" desc="Three outside sources at the top: Google Trends, for the searches rising fastest; GDELT, for the stories the most outlets are reporting; Wikipedia, for the most-read articles. MirrorActu’s server asks each one for its public list. On the page the three lists stay separate, each under its own source’s name, beneath the label Not MirrorActu reporting.">
      {({ hatch }) => (
        <>
          {src.map(([x, name, sub], k) => (
            <g key={name}>
              <Box x={x} y={16} w={100} h={74} n={k} />
              <g className="std-node" style={i(k)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
                {k === 0 && <><circle cx={x + 22} cy={36} r={7} /><path d={`M${x + 27} 41 L${x + 33} 47`} /></>}
                {k === 1 && <><rect x={x + 14} y={32} width={15} height={15} rx={1.5} /><path d={`M${x + 18} 28 H${x + 33} V43 M${x + 22} 24 H${x + 37} V39`} /></>}
                {k === 2 && <><path d={`M${x + 14} 30 Q${x + 20} 27 ${x + 26} 30 V46 Q${x + 20} 43 ${x + 14} 46 Z`} /><path d={`M${x + 26} 30 Q${x + 32} 27 ${x + 38} 30 V46 Q${x + 32} 43 ${x + 26} 46`} /></>}
              </g>
              <T x={x + 12} y={66} size={11.5} bold n={k}>{name}</T>
              <T x={x + 12} y={80} size={10.5} soft n={k}>{sub}</T>
              <Num x={x + 100} y={16} k={k + 1} n={k} />
              <Flow d={`M${x + 50} 90 V128`} tip={[x + 50, 130]} dir="d" n={3 + k} />
            </g>
          ))}

          <Box x={40} y={130} w={260} h={52} n={6} />
          <T x={56} y={152} bold n={7}>MirrorActu’s server</T>
          <T x={56} y={169} size={11} soft n={7}>asks each for its public list, at its pace</T>
          <Num x={300} y={130} k={4} n={7} />

          <Flow d="M170 182 V210" tip={[170, 212]} dir="d" n={8} />
          <Box x={8} y={212} w={324} h={172} n={9} />
          <g className="std-node" style={i(10)}>
            <OtherSquare x={24} y={226} hatch={hatch} />
            <text x={42} y={235.5} fontSize={11.5} fontWeight={650} fill="currentColor">Not MirrorActu reporting</text>
          </g>
          {cols.map(([x, label], c) => (
            <g key={label} className="std-node" style={i(11 + c)}>
              <text x={x} y={262} fontSize={10.5} fontWeight={650} fill="currentColor">{label}</text>
              <path d={`M${x} 268 H${x + 84}`} stroke="currentColor" />
              {[0, 1, 2, 3].map((r) => (
                <g key={r}>
                  <text x={x} y={286 + r * 20} fontSize={10} fill="currentColor" opacity={0.6}>{r + 1}</text>
                  <rect x={x + 12} y={279 + r * 20} width={c === 2 ? [72, 58, 44, 32][r] : [66, 54, 70, 48][(r + c) % 4]} height={7} fill="currentColor" opacity={c === 2 ? 0.9 : 0.42} />
                </g>
              ))}
              <text x={x} y={370} fontSize={10} fill="currentColor" opacity={0.6}>source · age</text>
            </g>
          ))}
          <Num x={8} y={212} k={5} n={11} />
        </>
      )}
    </Svg>
  )
}

/* ---------- The path of a comment ---------- */

/**
 * What happens to a reader's comment. server/src/comments/filter.ts: the automatic filter lets a
 * comment through, flags it or rejects it. server/src/routes/readers.ts: let through is published
 * at once, flagged is held as pending, rejected is refused as it is posted. service.ts: enough
 * readers' reports send a published comment back to a moderator; a rejection or a removal can be
 * appealed once. (With COMMENTS_PREMODERATION=on the server also holds new readers' comments and
 * comments on high-risk stories; that is off by default and not drawn.)
 */
export function CommentPath() {
  return (
    <Svg w={340} h={392} title="The path of a reader’s comment" desc="A comment is read first by an automatic filter. The filter does one of three things: lets it through, and it is published at once; flags it, and it is held where only its author sees it; or refuses it. A moderator decides on every held comment, and on a published comment that several readers have reported. The moderator publishes it, or rejects or removes it, which can be appealed once.">
      {() => (
        <>
          <Box x={40} y={14} w={140} h={34} />
          <T x={110} y={35.5} bold anchor="middle" n={1}>You post a comment</T>
          <Num x={40} y={14} k={1} n={1} />

          <Flow d="M110 48 V74" tip={[110, 76]} dir="d" n={1} />
          <Box x={30} y={76} w={160} h={44} n={2} />
          <T x={46} y={95} bold n={3}>The automatic filter</T>
          <T x={46} y={110} size={10.5} soft n={3}>word lists and patterns</T>
          <Num x={30} y={76} k={2} n={3} />

          {/* refused */}
          <Flow d="M190 98 H240" tip={[242, 98]} dir="r" n={4} />
          <Box x={242} y={82} w={88} h={32} n={5} stroke={SIGNAL} />
          <T x={286} y={102} size={11.5} bold anchor="middle" n={5}>Refused</T>
          <Num x={330} y={82} k={5} n={5} />

          {/* let through: published at once */}
          <Flow d="M80 120 V168" tip={[80, 170]} dir="d" n={5} />
          <T x={72} y={148} size={10.5} soft anchor="end" n={6}>let through</T>
          <Box x={20} y={170} w={150} h={46} n={6} />
          <T x={36} y={189} bold n={7}>Published at once</T>
          <T x={36} y={204} size={10.5} soft n={7}>plain text, never HTML</T>
          <Num x={20} y={170} k={3} n={7} />

          {/* flagged: held */}
          <Flow d="M160 120 V144 H262 V168" tip={[262, 170]} dir="d" n={6} />
          <T x={170} y={138} size={10.5} soft n={7}>flagged</T>
          <Box x={196} y={170} w={134} h={46} n={7} />
          <T x={210} y={189} bold n={8}>Held for a person</T>
          <T x={210} y={204} size={10.5} soft n={8}>only you see it</T>
          <Num x={330} y={170} k={4} n={8} />

          {/* to a moderator */}
          <Flow d="M262 216 V288 H247" tip={[245, 288]} dir="l" n={9} />
          <Flow d="M60 216 V288 H93" tip={[95, 288]} dir="r" n={9} dashed />
          <T x={73} y={240} size={10.5} soft n={10}>reported</T>
          <Num x={60} y={258} k={6} n={10} />

          <Box x={95} y={264} w={150} h={48} n={10} />
          <T x={170} y={284} bold anchor="middle" n={11}>A moderator decides</T>
          <T x={170} y={300} size={10.5} soft anchor="middle" n={11}>held and reported</T>
          <Num x={245} y={264} k={7} n={11} />

          {/* the two decisions */}
          <Flow d="M130 312 V338" tip={[130, 340]} dir="d" n={12} />
          <Box x={64} y={340} w={96} h={30} n={13} />
          <T x={112} y={359.5} size={11.5} bold anchor="middle" n={13}>Published</T>
          <Flow d="M214 312 V338" tip={[214, 340]} dir="d" n={12} />
          <Box x={180} y={340} w={150} h={30} n={13} stroke={SIGNAL} />
          <T x={255} y={359.5} size={11.5} bold anchor="middle" n={13}>Rejected or removed</T>
          <T x={255} y={385} size={10.5} soft anchor="middle" n={14}>one appeal</T>
        </>
      )}
    </Svg>
  )
}

/* ---------- What stays in the browser, what is sent ---------- */

/** A line that leaves the browser only through a switch, drawn off: nothing crosses until the reader turns it on. */
const Gate = ({ y, k, n }: { y: number; k: number; n: number }) => (
  <g>
    <g className="std-node" style={i(n)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d={`M160 ${y} H198`} strokeDasharray="4 4" />
      <path d={`M193 ${y - 4} L200 ${y} L193 ${y + 4}`} />
    </g>
    <g className="std-node" style={i(n + 1)}>
      <rect x={165} y={y - 7.5} width={23} height={15} rx={7.5} fill="#fff" stroke="currentColor" strokeWidth={1.25} />
      <circle cx={172.5} cy={y} r={4.2} fill="currentColor" />
    </g>
    <Num x={177} y={y - 23} k={k} n={n + 1} />
  </g>
)

/**
 * The reader's device on one side of the axis, servers on the other (lib/store.ts: what is kept
 * in the browser; lib/consent.ts and lib/track.ts: measurement only when allowed and never under
 * Global Privacy Control; server/src/routes/readers.ts: what a signed-in account keeps; Google
 * and YouTube only for the purposes a reader allowed).
 */
export function BrowserVsSent() {
  const kept = ['Saved stories', 'Likes', 'Reading history', 'Your edition', 'Text size', 'Hidden outlets', 'Cookie choice']
  return (
    <Svg w={340} h={350} title="What stays in your browser and what is sent" desc="On the left, your browser, holding your saved stories, likes, reading history, edition, text size, hidden outlets and cookie choice. A dashed axis marks the edge of your device. Three dashed lines cross it, each through a switch that is off until you turn it on: readership counts to MirrorActu’s server, kept with no IP address; your account’s saved stories and followed desks, when you are signed in; and Google and YouTube, for adverts, translation and the video player.">
      {() => (
        <>
          <path className="std-node" style={i(0)} d="M180 8 V342" stroke={SIGNAL} strokeWidth={1.5} strokeDasharray="5 5" />

          <Box x={10} y={20} w={150} h={310} r={8} />
          <g className="std-node" style={i(1)}>
            <path d="M10 46 H160" stroke="currentColor" opacity={0.25} />
            {[24, 33, 42].map((x) => <circle key={x} cx={x} cy={33} r={2.3} fill="currentColor" opacity={0.45} />)}
            <text x={148} y={37} fontSize={11.5} fontWeight={650} textAnchor="end" fill="currentColor">Your browser</text>
          </g>
          {kept.map((label, k) => (
            <g key={label} className="std-node" style={i(2 + k)}>
              <rect x={22} y={60 + k * 32} width={126} height={24} rx={4} fill="var(--color-paper)" />
              <rect x={22} y={60 + k * 32} width={3} height={24} fill="currentColor" />
              <text x={34} y={76 + k * 32} fontSize={11.5} fill="currentColor">{label}</text>
            </g>
          ))}
          <T x={22} y={303} size={10.5} soft n={7}>Kept here. You can</T>
          <T x={22} y={316} size={10.5} soft n={7}>download or erase it.</T>
          <Num x={10} y={20} k={1} n={2} />

          <Box x={200} y={52} w={132} h={150} n={6} />
          <T x={212} y={74} size={11.5} bold n={7}>MirrorActu’s server</T>
          <T x={212} y={105} size={11.5} n={8}>Readership counts</T>
          <T x={212} y={119} size={10.5} soft n={8}>no IP address kept</T>
          <path className="std-node" style={i(8)} d="M212 136 H320" stroke="currentColor" opacity={0.2} />
          <T x={212} y={161} size={11.5} n={9}>Your account</T>
          <T x={212} y={175} size={10.5} soft n={9}>saved, followed</T>

          <Box x={200} y={236} w={132} h={84} n={10} />
          <T x={212} y={258} size={11.5} bold n={11}>Google, YouTube</T>
          <T x={212} y={277} size={10.5} soft n={11}>adverts, translation,</T>
          <T x={212} y={290} size={10.5} soft n={11}>video player</T>

          <Gate y={108} k={2} n={8} />
          <Gate y={164} k={3} n={9} />
          <Gate y={278} k={4} n={11} />
        </>
      )}
    </Svg>
  )
}
