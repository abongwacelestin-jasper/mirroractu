import React, { useRef, useState } from 'react'
import { ArrowRight, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { FunctionLink, calm, count } from '@/components/style/parts'
import { Container, buttonClass } from '@/components/ui'
import { useIngredientIndex, useIngredients } from '@/live/style'
import type { Ingredient, IngredientIndex } from '@/live/styleApi'
import { ingredientPath } from '@/live/styleApi'
import { ago } from '@/live/webTrends'

/*
 * In the bottle: a handful of the ingredients most often printed on cosmetics' labels, a different
 * set each day. For each: the name as labels print it, what it does in a product (the EU's
 * CosIng functions, as Open Beauty Facts carries them), how many products in Open Beauty Facts
 * list it, and Wikipedia's own summary of the substance, quoted with its credit. Nothing here
 * is written by us.
 *
 * On the ink ground: the names down the left as a list of tabs, each with a bar for how many
 * labels carry it; the chosen ingredient's record beside them. On phones the names are a row
 * that scrolls sideways above the record. With fewer than three ingredients, or the shelf off or
 * out of date, the section is left out.
 *
 * Each record leads to the ingredient's own page (src/pages/StylePages.tsx), and each function to
 * every ingredient that has it. Under the day's set, when the whole list is held: a search of it
 * (sent to the list's page, which searches what is stored; nothing is asked of the source) and
 * the commonest functions to browse by.
 */

export function IngredientShelf({ className }: { className?: string }) {
  const { status, shelf } = useIngredients()
  const index = useIngredientIndex(status === 'ready')
  const [chosen, setChosen] = useState<string | null>(null)
  const tabs = useRef<HTMLDivElement>(null)

  if (status !== 'ready' || !shelf) return null
  const items = shelf.items
  const current = items.find((i) => i.id === chosen) ?? items[0]
  const most = Math.max(...items.map((i) => i.products))

  const onKey = (e: React.KeyboardEvent) => {
    const at = items.indexOf(current)
    const to = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null
    if (to === null) return
    e.preventDefault()
    const next = items[(to + items.length) % items.length]
    setChosen(next.id)
    tabs.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(next.id)}"]`)?.focus()
  }

  return (
    <section aria-labelledby="in-the-bottle" className={twMerge('bg-ink py-9 text-white lg:py-12', className)}>
      <Container>
        <div className="mb-6 lg:mb-8">
          <span aria-hidden="true" className="mb-2.5 block h-[3px] w-10 bg-signal" />
          <h2 id="in-the-bottle" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">In the bottle</h2>
          <p className="mt-1.5 max-w-[62ch] text-[14.5px] text-mirror">
            {`${items.length === 8 ? 'Eight' : items.length} of the ingredients most often printed on cosmetics’ labels: what each does, and what it is. A different set each day${shelf.fetchedAt ? `; counted ${ago(shelf.fetchedAt)}` : ''}.`}
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-12 lg:gap-x-10">
          <div className="min-w-0 lg:col-span-4">
          <div
            ref={tabs}
            role="tablist"
            aria-label="Ingredients"
            onKeyDown={onKey}
            className="no-scrollbar -mx-[18px] flex gap-2 overflow-x-auto px-[18px] py-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:block lg:overflow-visible lg:p-0 [&::-webkit-scrollbar]:hidden"
          >
            {items.map((i) => {
              const on = i.id === current.id
              return (
                <button
                  key={i.id}
                  type="button"
                  role="tab"
                  id={`tab-${i.id}`}
                  data-tab={i.id}
                  aria-selected={on}
                  aria-controls="ingredient-panel"
                  tabIndex={on ? 0 : -1}
                  onClick={() => setChosen(i.id)}
                  className={twMerge(
                    'group relative flex-none rounded-full border px-3.5 py-1.5 text-left text-[14px] transition-colors duration-150 lg:block lg:w-full lg:rounded-none lg:border-0 lg:border-b lg:border-rule-dark lg:px-0 lg:py-3',
                    on ? 'border-signal bg-signal text-ink lg:bg-transparent lg:text-white' : 'border-rule-dark text-mirror-light hover:border-mirror hover:text-white'
                  )}
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className={twMerge('font-semibold lg:text-[16.5px]', on && 'lg:text-signal')} translate="no">{calm(i.inci)}</span>
                    <span className="hidden text-[12.5px] tabular-nums text-mirror lg:inline">{` ${count(i.products)}`}</span>
                  </span>
                  {/* How many labels carry it, against the most-listed of today's set. */}
                  <span aria-hidden="true" className="mt-2 hidden h-[3px] bg-rule-dark lg:block">
                    <span style={{ width: `${Math.max(4, Math.round((i.products / most) * 100))}%` }} className={twMerge('block h-full transition-colors duration-150', on ? 'bg-signal' : 'bg-mirror/60 group-hover:bg-mirror')} />
                  </span>
                </button>
              )
            })}
          </div>
            <p className="mt-3 hidden text-[12.5px] text-mirror lg:block">Bars and figures: products in Open Beauty Facts whose label lists the ingredient.</p>
          </div>

          <div id="ingredient-panel" role="tabpanel" aria-labelledby={`tab-${current.id}`} tabIndex={0} className="min-w-0 lg:col-span-8 lg:border-l lg:border-rule-dark lg:pl-10">
            <Record key={current.id} i={current} wikiCredit={shelf.wikiCredit} />
          </div>
        </div>

        {index.shelf && <Browse index={index.shelf} />}

        <p className="mt-8 max-w-[84ch] border-t border-rule-dark pt-4 text-[12.5px] leading-[1.5] text-mirror">
          Names, functions and counts:{' '}
          <a href={shelf.credit.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-mirror-light underline decoration-signal decoration-2 underline-offset-[3px] hover:text-white" translate="no">{shelf.credit.name}</a>
          {', '}
          <a href={shelf.credit.licenceUrl} target="_blank" rel="noopener noreferrer license" className="underline decoration-rule-dark underline-offset-[3px] hover:text-white">{shelf.credit.licence}</a>
          . A function says what an ingredient is used for in a formula; it is not advice about any product or skin.
        </p>
      </Container>
    </section>
  )
}

/** The whole list, from the day's set: find an ingredient by name, or start from what ingredients do. */
function Browse({ index }: { index: IngredientIndex }) {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const go = (e: React.FormEvent) => {
    e.preventDefault()
    const q = text.trim().slice(0, 40)
    navigate(q ? `/beauty/ingredients?q=${encodeURIComponent(q)}` : '/beauty/ingredients')
  }
  return (
    <div className="mt-9 grid gap-x-10 gap-y-6 border-t border-rule-dark pt-7 lg:grid-cols-12">
      <form onSubmit={go} role="search" aria-label="Find an ingredient" className="min-w-0 lg:col-span-4">
        <label htmlFor="bottle-q" className="block text-[17px] font-bold tracking-[-0.015em]">{`All ${count(index.items.length)} ingredients held`}</label>
        <p className="mt-1 text-[13.5px] text-mirror">Find one by the name on the label.</p>
        <div className="mt-3 flex gap-2">
          <span className="relative min-w-0 flex-1">
            <Search size={16} strokeWidth={2.2} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mirror" />
            <input
              id="bottle-q"
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              maxLength={40}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="h-11 w-full rounded-full border border-rule-dark bg-ink-2 pl-10 pr-4 text-[16px] text-white outline-none transition-colors hover:border-mirror focus-visible:border-signal focus-visible:ring-2 focus-visible:ring-signal/40"
            />
          </span>
          <button type="submit" className={buttonClass({ variant: 'line', className: 'h-11 flex-none border-rule-dark text-white hover:border-white' })}>{text.trim() ? 'Find' : 'See all'}</button>
        </div>
      </form>
      <div className="min-w-0 lg:col-span-8 lg:border-l lg:border-rule-dark lg:pl-10">
        <p id="bottle-functions" className="text-[17px] font-bold tracking-[-0.015em]">By what they do</p>
        <p className="mt-1 text-[13.5px] text-mirror">The commonest functions, with how many of the ingredients held have each.</p>
        <ul aria-labelledby="bottle-functions" className="mt-3 flex flex-wrap gap-1.5">
          {index.functions.slice(0, 12).map((f) => <li key={f.name}><FunctionLink name={f.name} n={f.count} dark /></li>)}
          <li>
            <Link to="/beauty/ingredients" className="inline-flex items-center gap-1.5 px-2 py-[5px] text-[13.5px] font-semibold text-white underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">
              {`All ${index.functions.length} functions`} <ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" />
            </Link>
          </li>
        </ul>
      </div>
    </div>
  )
}

function Record({ i, wikiCredit }: { i: Ingredient; wikiCredit: { name: string; licence: string; licenceUrl: string } }) {
  const plain = i.wiki?.title && i.wiki.title.toLowerCase() !== i.inci.toLowerCase() ? i.wiki.title : null
  return (
    <div className="motion-safe:animate-[ma-fade_0.3s_var(--ease-out-strong)]">
      <p className="text-[12.5px] font-semibold text-signal">On the label</p>
      <h3 className="mt-1 break-words text-[clamp(30px,4.4vw,54px)] font-bold leading-[0.98] tracking-[-0.04em]" translate="no">{calm(i.inci)}</h3>
      {(plain || i.wiki?.description) && (
        <p className="mt-2 text-[15.5px] text-mirror-light">
          {plain && <>Also known as <span className="font-semibold text-white">{plain}</span></>}
          {plain && i.wiki?.description ? ' · ' : ''}
          {i.wiki?.description}
        </p>
      )}

      <dl className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {i.functions.length > 0 && (
          <div className="min-w-0">
            <dt className="text-[12.5px] font-semibold text-mirror">What it does in a product</dt>
            <dd className="mt-2 flex flex-wrap gap-1.5">
              {i.functions.map((f) => <FunctionLink key={f} name={f} dark />)}
            </dd>
          </div>
        )}
        <div className="min-w-0">
          <dt className="text-[12.5px] font-semibold text-mirror">Listed on</dt>
          <dd className="mt-1">
            <span className="text-[30px] font-extrabold leading-none tracking-[-0.04em] tabular-nums">{count(i.products)}</span>
            <span className="ml-2 text-[13.5px] text-mirror-light">products in Open Beauty Facts</span>
            {i.cas && <span className="mt-1.5 block text-[12.5px] text-mirror">CAS number <span className="tabular-nums text-mirror-light" translate="no">{i.cas}</span></span>}
          </dd>
        </div>
      </dl>

      {i.wiki && (
        <blockquote cite={i.wiki.url} className="mt-7 border-l-[3px] border-signal pl-4 sm:pl-5">
          <p className="max-w-[62ch] font-serif text-[17px] font-light leading-[1.5] text-mirror-light sm:text-[18.5px]">{i.wiki.extract}</p>
          <footer className="mt-3 text-[12.5px] text-mirror">
            From{' '}
            <a href={i.wiki.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-mirror-light underline decoration-signal decoration-2 underline-offset-[3px] hover:text-white">
              {`${wikiCredit.name}: ${i.wiki.title}`}
            </a>
            {', '}
            <a href={wikiCredit.licenceUrl} target="_blank" rel="noopener noreferrer license" className="underline decoration-rule-dark underline-offset-[3px] hover:text-white">{wikiCredit.licence}</a>
          </footer>
        </blockquote>
      )}

      <p className="mt-7">
        <Link to={ingredientPath(i.id)} data-track="ingredient:record" className={buttonClass({ className: 'max-w-full whitespace-normal text-left' })}>
          <span><span translate="no">{calm(i.inci)}</span>: its whole record</span> <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" className="flex-none" />
        </Link>
        <span className="mt-2.5 block text-[13.5px] text-mirror">Its registry numbers, products that list it and others that do the same job.</span>
      </p>
    </div>
  )
}
