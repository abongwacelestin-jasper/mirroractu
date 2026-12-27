import React, { useRef, useState } from 'react'
import { ArrowRight, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { longDay, useHashArrival } from '@/components/style/parts'
import { Container, Hl, buttonClass } from '@/components/ui'
import { lookUpProduct, useIngredients } from '@/live/style'
import type { BeautyProduct, ProductLookup as Lookup } from '@/live/styleApi'
import { productPath } from '@/live/styleApi'

/*
 * Check a label: look a product up in Open Beauty Facts by name or barcode. Each answer leads to
 * the product's own page here (src/pages/StylePages.tsx): its label in the order the pack prints
 * it, each ingredient the site holds a record of linked to it, and the rest of its record. Every
 * record is the volunteers' own, with the way to its page there; nothing is added, rated or
 * judged by us. The last look-up is kept for the visit, so coming back from a product finds the
 * answers still there.
 *
 * The question is sent only when the reader presses the button (the source allows few searches a
 * minute, and the API keeps a budget). With the sections switched off, or the API unreachable,
 * the whole block is left out: a look-up that cannot work is never offered.
 */

type State =
  | { phase: 'idle' }
  | { phase: 'asking'; query: string }
  | { phase: 'done'; answer: Lookup }
  | { phase: 'busy' | 'error'; query: string }

/** The last look-up of this visit: a reader who opens a product and comes back finds the answers where they were. */
let last: { text: string; state: State } | null = null

export function ProductLookup({ className }: { className?: string }) {
  // The ingredients shelf says whether the sections are on at all.
  const { on } = useIngredients()
  const [text, setText] = useState(last?.text ?? '')
  const [state, set] = useState<State>(last?.state ?? { phase: 'idle' })
  const latest = useRef(0)
  const setState = (next: State) => {
    last = next.phase === 'done' ? { text: next.answer.query, state: next } : null
    set(next)
  }
  useHashArrival('check-a-label', on)

  if (!on) return null
  const query = text.trim()
  const enough = query.replace(/[^\p{L}\p{N}]/gu, '').length >= 3

  const ask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!enough || state.phase === 'asking') return
    const turn = ++latest.current
    setState({ phase: 'asking', query })
    const answer = await lookUpProduct(query)
    if (turn !== latest.current) return
    setState(answer.status === 'ok' ? { phase: 'done', answer: answer as Lookup } : { phase: answer.status, query })
  }

  return (
    <section aria-labelledby="check-a-label" className={twMerge('scroll-mt-28 border-t border-rule bg-white py-9 lg:py-12', className)}>
      <Container>
        <div className="grid gap-7 lg:grid-cols-12 lg:gap-x-10">
          <div className="min-w-0 lg:sticky lg:top-28 lg:col-span-4 lg:self-start">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id="check-a-label" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Check a label</h2>
            <p className="mt-1.5 max-w-[46ch] text-[14.5px] text-muted">
              Look a product up by its name or the number under its barcode, and read what is in it, in the order the label lists it, with what each ingredient is there to do.
            </p>
            <form onSubmit={ask} role="search" aria-label="Look up a cosmetic product" className="mt-5">
              <label htmlFor="label-query" className="block text-[12.5px] font-semibold text-ink">Product name or barcode</label>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <span className="relative min-w-0 flex-1 basis-[200px]">
                  <Search size={16} strokeWidth={2.2} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    id="label-query"
                    type="search"
                    inputMode="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    maxLength={60}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="w-full rounded-full border border-rule-strong bg-white py-2.5 pl-10 pr-4 text-[16px] text-ink placeholder:text-faint focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
                  />
                </span>
                <button type="submit" disabled={!enough || state.phase === 'asking'} className={buttonClass({ variant: 'ink', className: 'disabled:opacity-45' })}>
                  {state.phase === 'asking' ? 'Looking…' : 'Look it up'}
                </button>
              </div>
            </form>
            <p className="mt-5 max-w-[46ch] text-[12.5px] leading-[1.5] text-muted">
              Records:{' '}
              <a href="https://world.openbeautyfacts.org" target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px] hover:decoration-current" translate="no">Open Beauty Facts</a>
              {', '}
              <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer license" className="underline decoration-rule-strong underline-offset-[3px] hover:decoration-current">Open Database License</a>
              . Volunteers type the lists in from the packaging; recipes change, so the product in your hand has the last word.
            </p>
          </div>

          <div aria-live="polite" className="min-w-0 lg:col-span-8 lg:border-l lg:border-rule lg:pl-10">
            {state.phase === 'idle' && <Idle />}
            {state.phase === 'asking' && <Asking query={state.query} />}
            {state.phase === 'busy' && <Notice title="One moment">Open Beauty Facts takes only a few questions a minute from us, and this minute’s are used. Press “Look it up” again shortly.</Notice>}
            {state.phase === 'error' && <Notice title="No answer just now">{`Open Beauty Facts did not answer for “${state.query}”. Try again in a moment.`}</Notice>}
            {state.phase === 'done' && <Answer answer={state.answer} />}
          </div>
        </div>
      </Container>
    </section>
  )
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t-2 border-ink pt-3.5">
      <h3 className="text-[19px]">{title}</h3>
      <p className="mt-1.5 max-w-[56ch] text-[15px] text-muted">{children}</p>
    </div>
  )
}

/** Before a look-up: what an answer will be, in words. Nothing is shown that is not a real record. */
function Idle() {
  return (
    <dl className="grid gap-x-8 gap-y-5 text-[14.5px] sm:grid-cols-3">
      {[
        ['The label, in order', 'Every ingredient as the pack lists it: the most first.'],
        ['What each is there for', 'Ingredients we hold a record of show their function, and open on their own page.'],
        ['The record itself', 'Size, marks on the pack, where it was found on sale and when the record was last edited.'],
      ].map(([t, d]) => (
        <div key={t} className="border-t-2 border-ink pt-3">
          <dt className="text-[16.5px] font-bold tracking-[-0.015em]">{t}</dt>
          <dd className="mt-1 text-muted">{d}</dd>
        </div>
      ))}
    </dl>
  )
}

function Asking({ query }: { query: string }) {
  return (
    <div>
      <p className="text-[15.5px] text-muted">{`Asking Open Beauty Facts about “${query}”.`}</p>
      <div aria-hidden="true" className="mt-4">
        {[72, 58, 66].map((w) => (
          <div key={w} className="border-b border-rule py-4">
            <div className="shimmer h-3 w-24 rounded-full bg-paper-2" />
            <div style={{ width: `${w}%` }} className="shimmer mt-2.5 h-5 rounded-full bg-paper-2" />
            <div className="shimmer mt-2.5 h-3 w-[86%] rounded-full bg-paper" />
          </div>
        ))}
      </div>
    </div>
  )
}

function Answer({ answer }: { answer: Lookup }) {
  if (!answer.products.length)
    return (
      <Notice title={`Nothing under “${answer.query}”`}>
        Open Beauty Facts has no product by that name or number yet. Try the brand with the product’s name, or the digits under the barcode.
      </Notice>
    )
  const more = answer.total - answer.products.length
  return (
    <>
      <p className="border-b-2 border-ink pb-2.5 text-[13.5px] text-muted">
        <b className="mr-1.5 text-[17px] font-bold tracking-[-0.015em] text-ink">{answer.total === 1 ? 'One product' : `${answer.total.toLocaleString('en-GB')} products`}</b>
        {`under “${answer.query}”`}
        {more > 0 ? `; the first ${answer.products.length}, those with a typed-in label first.` : '.'}
      </p>
      <ul>
        {answer.products.map((p) => <li key={p.code} className="border-b border-rule"><Product p={p} /></li>)}
      </ul>
    </>
  )
}

/** One answer: the product, the start of its label, and the way to its page. */
function Product({ p }: { p: BeautyProduct }) {
  // "Nivea" is not said twice when the name already starts with it.
  const brand = p.brand && !p.brand.split(',').some((b) => b.trim() && p.name.toLowerCase().startsWith(b.trim().toLowerCase())) ? p.brand.split(',')[0].trim() : null
  const n = p.ingredients.length
  return (
    <Link to={productPath(p.code)} data-track="label:product" className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 py-4">
      <span className="min-w-0">
        <span className="flex flex-wrap items-baseline gap-x-2.5 text-[13px] text-muted" translate="no">
          {brand && <span className="font-semibold text-signal-deep">{brand}</span>}
          {p.quantity && <span className="tabular-nums">{p.quantity}</span>}
        </span>
        <span className="mt-0.5 block text-[20px] font-bold leading-[1.2] tracking-[-0.02em]" translate="no"><Hl>{p.name}</Hl></span>
        {n > 0 ? (
          <span className="mt-1.5 block text-[14px] leading-[1.45] text-muted">
            <b className="font-semibold text-ink">{`${n} ${n === 1 ? 'ingredient' : 'ingredients'}`}</b>
            <span translate="no">{`: ${p.ingredients.slice(0, 4).join(', ')}${n > 4 ? '…' : ''}`}</span>
          </span>
        ) : (
          <span className="mt-1.5 block text-[14px] text-muted">Its ingredient list has not been typed in yet.</span>
        )}
        {p.updatedAt && <span className="mt-1 block text-[12.5px] text-faint">Record last edited <time dateTime={p.updatedAt}>{longDay(p.updatedAt)}</time></span>}
      </span>
      <span aria-hidden="true" className="grid size-10 flex-none place-items-center rounded-full border border-rule-strong transition-colors duration-150 group-hover:border-ink group-hover:bg-ink group-hover:text-white">
        <ArrowRight size={17} strokeWidth={2.2} />
      </span>
    </Link>
  )
}
