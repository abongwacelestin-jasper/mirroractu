import React, { useRef, useState } from 'react'
import { ArrowUpRight, Search } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { Container, buttonClass } from '@/components/ui'
import { lookUpProduct, useIngredients } from '@/live/style'
import type { BeautyProduct, ProductLookup as Lookup } from '@/live/styleApi'

/*
 * Check a label: look a product up in Open Beauty Facts by name or barcode and read its
 * ingredient list in the order the label prints it. Every record is the volunteers' own, shown
 * with a link to its page there; nothing is added, rated or judged by us.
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

const FIRST = 12
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

export function ProductLookup({ className }: { className?: string }) {
  // The ingredients shelf says whether the sections are on at all.
  const { on } = useIngredients()
  const [text, setText] = useState('')
  const [state, setState] = useState<State>({ phase: 'idle' })
  const latest = useRef(0)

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
    <section aria-labelledby="check-a-label" className={twMerge('border-t border-rule bg-white py-9 lg:py-12', className)}>
      <Container>
        <div className="grid gap-7 lg:grid-cols-12 lg:gap-x-10">
          <div className="min-w-0 lg:sticky lg:top-28 lg:col-span-4 lg:self-start">
            <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-ink" />
            <h2 id="check-a-label" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Check a label</h2>
            <p className="mt-1.5 max-w-[46ch] text-[14.5px] text-muted">
              Look a product up by its name or the number under its barcode, and read what is in it, in the order the label lists it.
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
            {state.phase === 'asking' && <p className="text-[15.5px] text-muted">{`Asking Open Beauty Facts about “${state.query}”…`}</p>}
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
      <p className="mb-1 text-[13.5px] text-muted">
        {answer.total === 1 ? 'One product' : `${answer.total.toLocaleString('en-GB')} products`}{` under “${answer.query}”`}
        {more > 0 ? `; the first ${answer.products.length}, those with a typed-in label first.` : '.'}
      </p>
      <ul>
        {answer.products.map((p, i) => <li key={p.code} className="border-b border-rule py-5 last:border-b-0"><Product p={p} open={i === 0} /></li>)}
      </ul>
    </>
  )
}

/** The first product shows the start of its list; the others open when asked, so a page of answers stays short. */
function Product({ p, open }: { p: BeautyProduct; open: boolean }) {
  const [all, setAll] = useState(false)
  const list = all ? p.ingredients : open ? p.ingredients.slice(0, FIRST) : []
  const rest = p.ingredients.length - list.length
  // "Nivea" is not said twice when the name already starts with it.
  const brand = p.brand && !p.brand.split(',').some((b) => b.trim() && p.name.toLowerCase().startsWith(b.trim().toLowerCase())) ? p.brand : null
  return (
    <article>
      <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
        <h3 className="min-w-0 text-[20px] leading-[1.2] tracking-[-0.015em]" translate="no">
          {brand && <span className="font-normal text-muted">{brand} </span>}
          {p.name}
          {p.quantity && <span className="ml-2 whitespace-nowrap text-[14px] font-normal text-muted">{p.quantity}</span>}
        </h3>
        <a href={p.url} target="_blank" rel="noopener noreferrer" data-track="label:open" className="inline-flex flex-none items-center gap-1 text-[13.5px] font-semibold underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">
          Its page <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />
        </a>
      </div>
      {p.ingredients.length > 0 ? (
        <>
          <p className="mt-2.5 text-[12.5px] font-semibold text-ink">{`${p.ingredients.length} ingredients, in the label’s order`}</p>
          {list.length > 0 && <ol className="mt-1.5 flex flex-wrap gap-x-1.5 gap-y-1.5" translate="no">
            {list.map((name, i) => (
              <li key={i} className="inline-flex max-w-full items-baseline gap-1.5 rounded-full border border-rule px-2.5 py-[3px] text-[13.5px] leading-[1.35]">
                <span aria-hidden="true" className="text-[11px] tabular-nums text-muted">{i + 1}</span>
                <span className="min-w-0 break-words">{name}</span>
              </li>
            ))}
          </ol>}
          {(rest > 0 || all) && (
            <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={twMerge('text-[13.5px] font-semibold underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current', list.length ? 'mt-2.5' : 'mt-1.5')}>
              {all ? 'Show fewer' : list.length ? `Show the other ${rest}` : 'Show the list'}
            </button>
          )}
        </>
      ) : (
        <p className="mt-2 max-w-[56ch] text-[14.5px] text-muted">Nobody has typed this product’s ingredient list in yet. Its page at Open Beauty Facts says how to add it.</p>
      )}
      <p className="mt-2.5 text-[12.5px] text-muted">
        Barcode <span className="tabular-nums" translate="no">{p.code}</span>
        {p.updatedAt && <>{' · record last edited '}<time dateTime={p.updatedAt}>{day(p.updatedAt)}</time></>}
      </p>
    </article>
  )
}
