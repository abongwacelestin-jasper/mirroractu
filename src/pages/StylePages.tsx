/**
 * The style desks' record pages, each at an address of its own:
 *
 *   /beauty/ingredients            every ingredient held: search it, or browse by what they do
 *   /beauty/ingredient/glycerin    one ingredient: what it is, what it does, its registry numbers,
 *                                  products that list it, others that do the same job
 *   /beauty/product/42164104       one product: its label in order, and its record
 *   /fashion/object/81112          one museum object: its picture, and the museum's label
 *
 * Everything shown is the source's own record under its credit (Open Beauty Facts, Wikipedia, The
 * Met); nothing is written, rated or judged by us. A page whose record is not held says so and
 * points the way on; nothing is ever a sample.
 */
import React, { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Search, X } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { twMerge } from 'tailwind-merge'

import { Crumbs, Credit, Fact, FunctionLink, Heading, RecordLoading, RecordNotice, calm, cap, count, functionPath, longDay, useHeadingFocus, usePageTitle } from '@/components/style/parts'
import { ButtonLink, Container, Hl, PageHeader, buttonClass } from '@/components/ui'
import { getCategory } from '@/data'
import { useArchiveObject, useIngredient, useIngredientIndex, useProduct } from '@/live/style'
import type { ArchiveItem, IngredientBrief, StyleDesk } from '@/live/styleApi'
import { ingredientPath, isIngredientSlug, isStyleDesk, objectPath, productPath } from '@/live/styleApi'
import { ago } from '@/live/webTrends'
import { NotFoundPage } from '@/pages/NotFoundPage'

const OBF = 'Open Beauty Facts'
const OUT = 'inline-flex items-center gap-1.5 font-semibold underline decoration-signal decoration-2 underline-offset-[5px] hover:decoration-current'
const NOT_ADVICE = 'A function or a reference says how an ingredient is used and listed; it is not advice about any product or anyone’s skin.'

/* ---------- Every ingredient ---------- */

const FIRST_FUNCTIONS = 12
const PAGE = 60

export function IngredientsPage() {
  const { status, shelf } = useIngredientIndex()
  const [params, setParams] = useSearchParams()
  const fn = params.get('function') ?? ''
  const q = params.get('q') ?? ''
  const order = params.get('order') === 'name' ? 'name' : 'listed'
  const [allFunctions, setAllFunctions] = useState(false)
  const [shown, setShown] = useState(PAGE)

  const change = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k)
    setShown(PAGE)
    setParams(p, { replace: true, preventScrollReset: true })
  }

  const items = shelf?.items ?? []
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const list = items.filter((i) => (!fn || i.functions.includes(fn)) && words.every((w) => i.inci.toLowerCase().includes(w) || i.functions.some((f) => f.includes(w))))
    return order === 'name' ? [...list].sort((a, b) => a.inci.localeCompare(b.inci)) : list
  }, [items, fn, q, order])
  const most = items[0]?.products ?? 1

  usePageTitle(fn ? `${cap(fn)} ingredients in cosmetics` : null, fn ? `The cosmetic ingredients listed as ${fn} that MirrorActu holds a record of, with how many products list each. From ${OBF}.` : null, !!q)

  if (status === 'loading') return <RecordLoading crumbs={[['Beauty', '/beauty'], ['Ingredients']]} label="Reading the ingredients." />
  if (!shelf)
    return (
      <RecordNotice crumbs={[['Beauty', '/beauty'], ['Ingredients']]} title="The ingredient list is not here just now" actions={<ButtonLink to="/beauty">Back to Beauty</ButtonLink>}>
        It is read from {OBF}, and nothing current is held at the moment. The Beauty desk’s news is where it always is.
      </RecordNotice>
    )

  const functions = allFunctions || shelf.functions.length <= FIRST_FUNCTIONS + 2 ? shelf.functions : shelf.functions.slice(0, FIRST_FUNCTIONS)
  // A function chosen from further down the list is always among the chips.
  const chips = fn && !functions.some((f) => f.name === fn) ? [...functions, ...shelf.functions.filter((f) => f.name === fn)] : functions

  return (
    <>
      <PageHeader
        eyebrow={<Crumbs items={[['Beauty', '/beauty'], ['Ingredients']]} />}
        title="In the bottle"
        intro={`The ${count(items.length)} ingredients most often printed on cosmetics’ labels: what each is used for, and how many products list it. Counted ${shelf.fetchedAt ? ago(shelf.fetchedAt) : 'today'}, from ${OBF}.`}
      />
      <div className="bg-white">
        <Container className="pb-12 pt-6 lg:pt-8">
          <div role="search" aria-label="Ingredients" className="grid gap-x-10 gap-y-5 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-4">
              <label htmlFor="ingredient-q" className="block text-[12.5px] font-semibold">Find an ingredient</label>
              <span className="relative mt-1.5 block">
                <Search size={16} strokeWidth={2.2} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  id="ingredient-q"
                  type="search"
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  maxLength={40}
                  value={q}
                  onChange={(e) => change({ q: e.target.value.slice(0, 40) })}
                  className="w-full rounded-full border border-rule-strong bg-white py-2.5 pl-10 pr-10 text-[16px] placeholder:text-faint focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
                />
                {q && (
                  <button type="button" aria-label="Clear the search" onClick={() => change({ q: null })} className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink">
                    <X size={16} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                )}
              </span>
              <p className="mt-2 text-[12.5px] text-muted">By its name on the label, or by what it does. Searches the list held here.</p>
            </div>
            <div className="min-w-0 lg:col-span-8">
              <p id="by-function" className="text-[12.5px] font-semibold">By what they do</p>
              <ul aria-labelledby="by-function" className="mt-1.5 flex flex-wrap gap-1.5">
                {chips.map((f) => {
                  const on = f.name === fn
                  return (
                    <li key={f.name}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => change({ function: on ? null : f.name })}
                        className={twMerge('inline-flex items-baseline gap-1.5 rounded-full border px-3 py-[5px] text-[13.5px] leading-[1.35] transition-colors duration-150', on ? 'border-ink bg-ink text-white' : 'border-rule-strong hover:border-ink')}
                      >
                        {cap(f.name)} <span className={twMerge('text-[12px] tabular-nums', on ? 'text-mirror-light' : 'text-muted')}>{f.count}</span>
                      </button>
                    </li>
                  )
                })}
                {shelf.functions.length > FIRST_FUNCTIONS + 2 && (
                  <li>
                    <button type="button" aria-expanded={allFunctions} onClick={() => setAllFunctions(!allFunctions)} className="px-2 py-[5px] text-[13.5px] font-semibold underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">
                      {allFunctions ? 'Fewer' : `All ${shelf.functions.length} functions`}
                    </button>
                  </li>
                )}
              </ul>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b-2 border-ink pb-2.5">
            <h2 aria-live="polite" className="text-[19px] font-bold tracking-[-0.02em]">
              {found.length === items.length ? `All ${count(items.length)} ingredients` : `${count(found.length)} ${found.length === 1 ? 'ingredient' : 'ingredients'}`}
              {fn && <span className="font-normal text-muted">{` used as ${fn}`}</span>}
              {q && <span className="font-normal text-muted">{` matching “${q}”`}</span>}
            </h2>
            <div role="group" aria-label="Order" className="flex items-center gap-1.5 text-[13.5px]">
              {(['listed', 'name'] as const).map((o) => (
                <button key={o} type="button" aria-pressed={order === o} onClick={() => change({ order: o === 'name' ? 'name' : null })} className={buttonClass({ variant: 'line', size: 'sm', className: 'px-3 py-1 text-[13px]' })}>
                  {o === 'listed' ? 'Most listed' : 'A to Z'}
                </button>
              ))}
            </div>
          </div>

          {found.length ? (
            <>
              <ol className="lg:columns-2 lg:gap-x-10">
                {found.slice(0, shown).map((i) => <IngredientRow key={i.id} i={i} most={most} />)}
              </ol>
              {found.length > shown && (
                <p className="mt-6 text-center">
                  <button type="button" onClick={() => setShown(shown + PAGE)} className={buttonClass({ variant: 'line' })}>{`Show ${Math.min(PAGE, found.length - shown)} more`}</button>
                </p>
              )}
            </>
          ) : (
            <div className="border-b border-rule py-8">
              <h3 className="text-[20px]">Nothing held under that</h3>
              <p className="mt-1.5 max-w-[58ch] text-[15px] text-muted">
                The list holds the ingredients most often printed on labels, not every one there is. Check the spelling against the pack, or look the product itself up and read its whole label.
              </p>
              <p className="mt-4 flex flex-wrap gap-2.5">
                <button type="button" onClick={() => change({ q: null, function: null })} className={buttonClass({ variant: 'ink', size: 'sm' })}>Show every ingredient</button>
                <ButtonLink to="/beauty#check-a-label" variant="line" size="sm">Check a label</ButtonLink>
              </p>
            </div>
          )}

          <Credit lead="Names, functions and counts:" credit={shelf.credit} className="mt-8">
            Each bar is the number of products whose label lists the ingredient, against the most listed. {NOT_ADVICE}
          </Credit>
        </Container>
      </div>
    </>
  )
}

function IngredientRow({ i, most }: { i: IngredientBrief; most: number }) {
  return (
    <li className="break-inside-avoid border-b border-rule">
      <Link to={ingredientPath(i.id)} data-track="ingredient:open" className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 py-3">
        <span className="min-w-0">
          <span className="block text-[17px] font-semibold leading-[1.2] tracking-[-0.01em]" translate="no"><Hl>{calm(i.inci)}</Hl></span>
          <span className="mt-0.5 block truncate text-[13.5px] text-muted">{i.functions.map(cap).join(', ')}</span>
        </span>
        <span className="text-right">
          <span className="block text-[15px] font-semibold tabular-nums">{count(i.products)}</span>
          <span aria-hidden="true" className="mt-1.5 block h-[3px] w-[72px] bg-paper-2 sm:w-[110px]">
            <span style={{ width: `${Math.max(3, Math.round((i.products / most) * 100))}%` }} className="block h-full bg-ink transition-colors duration-150 group-hover:bg-signal" />
          </span>
        </span>
      </Link>
    </li>
  )
}

/* ---------- One ingredient ---------- */

export function IngredientPage() {
  const { slug = '' } = useParams()
  const [turn, setTurn] = useState(0)
  const { status, data } = useIngredient(isIngredientSlug(slug) ? slug : null, turn)
  const i = data?.item ?? null
  const name = i ? calm(i.inci) : null
  const heading = useHeadingFocus<HTMLHeadingElement>(i?.id ?? null)
  const crumbs = (last: string): [string, string?][] => [['Beauty', '/beauty'], ['Ingredients', '/beauty/ingredients'], [last]]

  usePageTitle(
    name ? `${name}: what it is and what it does in cosmetics` : null,
    i ? `${name} on a cosmetics label: ${i.functions.length ? `used as ${i.functions.slice(0, 4).join(', ')}` : 'its record'}, listed on ${count(i.products)} products in ${OBF}, with its registry numbers.` : null
  )

  if (status === 'loading') return <RecordLoading crumbs={crumbs('…')} label="Reading the ingredient’s record." />
  if (!i || !data)
    return (
      <RecordNotice
        crumbs={crumbs(status === 'missing' ? 'Not held' : 'Not available')}
        title={status === 'missing' ? 'No record of that ingredient is held here' : 'This record could not be read just now'}
        actions={
          <>
            {status !== 'missing' && <button type="button" onClick={() => setTurn(turn + 1)} className={buttonClass()}>Try again</button>}
            <ButtonLink to="/beauty/ingredients" variant={status === 'missing' ? 'solid' : 'line'} className={status === 'missing' ? '' : 'border-rule-dark text-white hover:border-white'}>Every ingredient held</ButtonLink>
            <ButtonLink to="/beauty#check-a-label" variant="line" className="border-rule-dark text-white hover:border-white">Check a label</ButtonLink>
          </>
        }
      >
        {status === 'missing'
          ? 'The list holds the ingredients most often printed on cosmetics’ labels. This one is not among them, or the address is mistyped.'
          : 'The ingredient list did not answer. It usually does within a moment.'}
      </RecordNotice>
    )

  const aka = i.wiki?.title && i.wiki.title.toLowerCase() !== i.inci.toLowerCase() ? i.wiki.title : null
  const says = [i.description && i.description.toLowerCase() !== (aka ?? '').toLowerCase() ? i.description : null, i.wiki?.description ? cap(i.wiki.description) : null].filter(Boolean)
  const cas = i.allCas.length ? i.allCas : i.cas ? [i.cas] : []
  const hasExamples = !!i.examples?.length

  return (
    <article>
      <section className="relative bg-ink text-white">
        <Container className="pb-8 pt-5 lg:pb-11 lg:pt-7">
          <Crumbs items={crumbs(name!)} />
          <div className="mt-6 grid items-end gap-x-12 gap-y-7 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <p className="kicker text-signal">On the label as</p>
              <h1 ref={heading} tabIndex={-1} translate="no" className="rise mt-1.5 break-words text-[clamp(38px,6.4vw,92px)] font-bold leading-[0.92] tracking-[-0.045em] outline-none">{name}</h1>
              {(aka || says.length > 0) && (
                <p className="mt-3 max-w-[44em] font-serif text-[17px] font-light leading-[1.4] text-mirror-light sm:text-[20px]">
                  {aka && <>Also known as <span className="font-normal text-white">{aka}</span>{says.length ? '. ' : ''}</>}
                  {says.join('. ')}
                </p>
              )}
              {i.functions.length > 0 && (
                <div className="mt-6">
                  <p id="does" className="kicker text-mirror">What it does in a product</p>
                  <ul aria-labelledby="does" className="mt-2 flex flex-wrap gap-1.5">
                    {i.functions.map((f) => <li key={f}><FunctionLink name={f} dark /></li>)}
                  </ul>
                </div>
              )}
            </div>
            <p className="min-w-0 border-t border-rule-dark pt-4 lg:w-[260px] lg:border-l lg:border-t-0 lg:pb-1 lg:pl-8 lg:pt-0">
              <span className="block text-[12.5px] font-semibold text-mirror">Listed on</span>
              <span className="mt-1 block text-[clamp(44px,4.6vw,64px)] font-extrabold leading-[0.9] tracking-[-0.045em] tabular-nums">{count(i.products)}</span>
              <span className="mt-2 block text-[14px] leading-[1.4] text-mirror-light">
                products in {OBF}{i.countedAt ? `, counted ${ago(i.countedAt)}` : ''}
              </span>
            </p>
          </div>
        </Container>
        <div aria-hidden="true" className="axis-x draw-x h-0.5" />
      </section>

      <div className="bg-white">
        <Container className="grid gap-x-12 gap-y-10 py-9 lg:grid-cols-12 lg:py-12">
          <div className={twMerge('min-w-0', hasExamples ? 'lg:col-span-7' : 'lg:col-span-8')}>
            {i.wiki && (
              <section aria-labelledby="what-it-is" className="mb-10">
                <Heading id="what-it-is">What it is</Heading>
                <blockquote cite={i.wiki.url} className="border-l-[3px] border-signal pl-4 sm:pl-6">
                  <p className="max-w-[62ch] font-serif text-[18px] leading-[1.55] sm:text-[20px]">{i.wiki.extract}</p>
                  <footer className="mt-3 text-[12.5px] text-muted">
                    Wikipedia’s words, from{' '}
                    <a href={i.wiki.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px] hover:decoration-current">{`its article “${i.wiki.title}”`}</a>
                    {', '}
                    <a href={data.wikiCredit.licenceUrl} target="_blank" rel="noopener noreferrer license" className="underline decoration-rule-strong underline-offset-[3px] hover:decoration-current">{data.wikiCredit.licence}</a>
                  </footer>
                </blockquote>
              </section>
            )}

            <section aria-labelledby="registers">
              <Heading id="registers" note="How the lists that manufacturers and regulators use identify it.">In the registers</Heading>
              <dl className="border-t border-rule">
                <Fact label="Name on labels (INCI)"><span translate="no">{i.inci}</span></Fact>
                {i.description && <Fact label="Chemical name or description"><span translate="no">{i.description}</span></Fact>}
                {i.names.map((n) => <Fact key={n.label + n.value} label={n.label}><span translate="no">{n.value}</span></Fact>)}
                {cas.length > 0 && <Fact label={cas.length > 1 ? 'CAS numbers' : 'CAS number'}><span className="tabular-nums" translate="no">{cas.join(', ')}</span></Fact>}
                {i.einecs.length > 0 && <Fact label={i.einecs.length > 1 ? 'EC numbers' : 'EC number'}><span className="tabular-nums" translate="no">{i.einecs.join(', ')}</span></Fact>}
                {i.cosing && <Fact label="CosIng reference"><span className="tabular-nums" translate="no">{i.cosing}</span></Fact>}
                {i.restriction && <Fact label="EU Cosmetics Regulation, annex entries"><span translate="no">{i.restriction}</span></Fact>}
                {i.groups.length > 0 && <Fact label={`${OBF} files it under`}>{i.groups.map(cap).join(', ')}</Fact>}
              </dl>
              <Credit lead="This record:" credit={data.credit} href={i.url} className="mt-4">
                It carries the entries of CosIng, the European Commission’s database of cosmetic ingredients. {NOT_ADVICE}
              </Credit>
            </section>
          </div>

          <aside aria-labelledby="on-labels" className={twMerge('min-w-0 lg:border-l lg:border-rule lg:pl-10', hasExamples ? 'lg:col-span-5' : 'lg:col-span-4')}>
            <Heading id="on-labels" note={i.examples?.length ? `Products whose label lists it, the most scanned first, as volunteers recorded them in ${OBF}.` : undefined}>On these labels</Heading>
            {i.examples && i.examples.length > 0 && (
              <ul className="border-t border-rule">
                {i.examples.map((p) => {
                  const brand = p.brand && !p.name.toLowerCase().startsWith(p.brand.split(',')[0].trim().toLowerCase()) ? p.brand.split(',')[0].trim() : null
                  return (
                    <li key={p.code} className="border-b border-rule">
                      <Link to={productPath(p.code)} data-track="ingredient:product" className="group flex items-baseline justify-between gap-4 py-3">
                        <span className="min-w-0" translate="no">
                          {brand && <span className="block text-[13px] text-muted">{brand}</span>}
                          <span className="block text-[16.5px] font-semibold leading-[1.25]"><Hl>{p.name}</Hl></span>
                        </span>
                        {p.quantity && <span className="flex-none text-[13px] tabular-nums text-muted">{p.quantity}</span>}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
            <p className={i.examples?.length ? 'mt-4 text-[14.5px]' : 'text-[14.5px]'}>
              <a href={i.url} target="_blank" rel="noopener noreferrer" data-track="ingredient:products" className={OUT}>
                {`All ${count(i.products)} products, at ${OBF}`} <ArrowUpRight size={15} strokeWidth={2.2} aria-hidden="true" />
              </a>
            </p>
            <p className="mt-6 border-t border-rule pt-4 text-[14.5px] text-muted">
              Have a product in your hand?{' '}
              <Link to="/beauty#check-a-label" className="font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">Check its label</Link>
            </p>
          </aside>
        </Container>
      </div>

      {i.related.length > 0 && (
        <section aria-labelledby="same-job" className="border-t border-rule bg-paper">
          <Container className="py-9 lg:py-12">
            <Heading id="same-job" note="Other ingredients listed with the same function, the most often printed first.">Used for the same job</Heading>
            <div className="mt-6 grid gap-x-10 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
              {i.related.map((g) => (
                <div key={g.function} className="min-w-0">
                  <h3 className="flex items-baseline justify-between gap-3 border-b-2 border-ink pb-2 text-[17px]">
                    <span>{cap(g.function)}</span>
                    <Link to={functionPath(g.function)} className="text-[13px] font-semibold underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">See all</Link>
                  </h3>
                  <ul>
                    {g.items.map((r) => (
                      <li key={r.id} className="border-b border-rule">
                        <Link to={ingredientPath(r.id)} className="group flex items-baseline justify-between gap-4 py-2.5">
                          <span className="min-w-0 truncate text-[15.5px] font-semibold" translate="no"><Hl>{calm(r.inci)}</Hl></span>
                          <span className="flex-none text-[13px] tabular-nums text-muted">{count(r.products)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Container>
        </section>
      )}
    </article>
  )
}

/* ---------- One product ---------- */

export function ProductPage() {
  const { code = '' } = useParams()
  const [turn, setTurn] = useState(0)
  const valid = /^\d{6,14}$/.test(code)
  const { status, data } = useProduct(valid ? code : null, turn)
  const p = data?.product ?? null
  const heading = useHeadingFocus<HTMLHeadingElement>(p?.code ?? null)
  const crumbs = (last: string): [string, string?][] => [['Beauty', '/beauty'], ['Check a label', '/beauty#check-a-label'], [last]]
  const brand = p?.brand && !p.brand.split(',').some((b) => b.trim() && p.name.toLowerCase().startsWith(b.trim().toLowerCase())) ? p.brand.split(',')[0].trim() : null

  // A volunteer's record of one product: useful to the reader who asked, not a page for search results.
  usePageTitle(p ? `${brand ? `${brand} ` : ''}${p.name}: ingredients` : null, p ? `What the label of ${brand ? `${brand} ` : ''}${p.name} lists, in its order, as recorded in ${OBF}.` : null, true)

  if (status === 'loading') return <RecordLoading crumbs={crumbs('…')} label={`Asking ${OBF} for the product.`} />
  if (!p || !data) {
    const text: Record<string, [string, string]> = {
      missing: [valid ? `${OBF} has no product under ${code}` : 'That is not a barcode', valid ? 'Nobody has added it yet, or the digits are mistyped. Its name may find it.' : 'A product’s page opens with the digits printed under its barcode.'],
      busy: ['One moment', `${OBF} takes only a few questions a minute from us, and this minute’s are used. Try again shortly.`],
      error: ['No answer just now', `${OBF} did not answer for this product. Try again in a moment.`],
    }
    const [title, body] = text[status] ?? text.error
    return (
      <RecordNotice
        crumbs={crumbs(status === 'missing' ? 'Not found' : 'Not available')}
        title={title}
        actions={
          <>
            {status !== 'missing' && <button type="button" onClick={() => setTurn(turn + 1)} className={buttonClass()}>Try again</button>}
            <ButtonLink to="/beauty#check-a-label" variant={status === 'missing' ? 'solid' : 'line'} className={status === 'missing' ? '' : 'border-rule-dark text-white hover:border-white'}>Look up another product</ButtonLink>
          </>
        }
      >
        {body}
      </RecordNotice>
    )
  }

  const held = p.label.filter((l) => l.id).length
  return (
    <article>
      <section className="relative bg-ink text-white">
        <Container className="pb-8 pt-5 lg:pb-11 lg:pt-7">
          <Crumbs items={crumbs(p.name)} />
          <div className="mt-6 grid items-end gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0" translate="no">
              {brand && <p className="text-[clamp(17px,1.6vw,21px)] font-semibold text-signal">{brand}</p>}
              <h1 ref={heading} tabIndex={-1} className="rise mt-1 break-words text-[clamp(34px,5vw,72px)] font-bold leading-[0.95] tracking-[-0.045em] outline-none">{p.name}</h1>
              {(p.genericName || p.quantity) && <p className="mt-3 font-serif text-[17px] font-light text-mirror-light sm:text-[20px]">{[p.genericName, p.quantity].filter(Boolean).join(', ')}</p>}
            </div>
            <p className="min-w-0 border-t border-rule-dark pt-4 lg:w-[260px] lg:border-l lg:border-t-0 lg:pb-1 lg:pl-8 lg:pt-0">
              <span className="block text-[clamp(44px,4.6vw,64px)] font-extrabold leading-[0.9] tracking-[-0.045em] tabular-nums">{p.label.length || 'No'}</span>
              <span className="mt-2 block text-[14px] leading-[1.4] text-mirror-light">
                {p.label.length === 1 ? 'ingredient' : 'ingredients'} on the label, as typed in from the pack{p.updatedAt ? `; record last edited ${longDay(p.updatedAt)}` : ''}
              </span>
            </p>
          </div>
        </Container>
        <div aria-hidden="true" className="axis-x draw-x h-0.5" />
      </section>

      <div className="bg-white">
        <Container className="grid gap-x-12 gap-y-10 py-9 lg:grid-cols-12 lg:py-12">
          <section aria-labelledby="the-label" className="min-w-0 lg:col-span-8">
            <Heading
              id="the-label"
              note={p.label.length ? `In the order the pack prints it: the most first.${held ? ' An underlined ingredient has a record here; beside it, what it is listed as used for.' : ''}` : undefined}
            >
              The label
            </Heading>
            {p.label.length ? (
              <ol translate="no" className="border-t-2 border-ink sm:columns-2 sm:gap-x-10">
                {p.label.map((l, n) => (
                  <li key={n} className="grid break-inside-avoid grid-cols-[2.1rem_minmax(0,1fr)] items-baseline border-b border-rule py-2.5">
                    <span aria-hidden="true" className="text-[12.5px] tabular-nums text-faint">{n + 1}</span>
                    <span className="min-w-0">
                      {l.id ? (
                        <Link to={ingredientPath(l.id)} data-track="label:ingredient" className="break-words text-[16px] font-semibold underline decoration-signal decoration-2 underline-offset-[4px] hover:decoration-current">{l.text}</Link>
                      ) : (
                        <span className="break-words text-[16px]">{l.text}</span>
                      )}
                      {l.functions.length > 0 && <span className="block text-[13px] text-muted" translate="yes">{l.functions.map(cap).join(', ')}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="border-t-2 border-ink pt-4">
                <p className="max-w-[56ch] text-[16px]">Nobody has typed this product’s ingredient list in yet.</p>
                <p className="mt-1.5 max-w-[56ch] text-[14.5px] text-muted">{OBF} is filled in by volunteers from the packaging. Its page for this product says how to add the list.</p>
              </div>
            )}
            {held > 0 && <p className="mt-4 max-w-[70ch] text-[12.5px] leading-[1.5] text-muted">Functions are CosIng’s, as {OBF} carries them. {NOT_ADVICE}</p>}
          </section>

          <aside aria-labelledby="the-record" className="min-w-0 lg:col-span-4 lg:border-l lg:border-rule lg:pl-10">
            <Heading id="the-record">The record</Heading>
            <dl className="border-t border-rule">
              <Fact label="Barcode"><span className="tabular-nums" translate="no">{p.code}</span></Fact>
              {p.brand && <Fact label="Brand"><span translate="no">{p.brand}</span></Fact>}
              {p.quantity && <Fact label="Size"><span translate="no">{p.quantity}</span></Fact>}
              {p.categories.length > 0 && <Fact label="Filed under">{p.categories.join(', ')}</Fact>}
              {p.labels.length > 0 && <Fact label="Marks on the pack">{p.labels.join(', ')}</Fact>}
              {p.afterOpening && <Fact label="Keeps, once opened">{p.afterOpening}</Fact>}
              {p.packaging.length > 0 && <Fact label="Packaging">{p.packaging.join(', ')}</Fact>}
              {p.countries.length > 0 && <Fact label="Recorded on sale in">{p.countries.join(', ')}</Fact>}
              {p.createdAt && <Fact label="First added"><time dateTime={p.createdAt}>{longDay(p.createdAt)}</time></Fact>}
              {p.updatedAt && <Fact label="Last edited"><time dateTime={p.updatedAt}>{longDay(p.updatedAt)}</time></Fact>}
            </dl>
            <p className="mt-5">
              <a href={p.url} target="_blank" rel="noopener noreferrer" data-track="label:open" className={buttonClass({ variant: 'ink', className: 'w-full sm:w-auto' })}>
                Its page at {OBF} <ArrowUpRight size={16} strokeWidth={2.2} aria-hidden="true" />
              </a>
            </p>
            <Credit lead="This record:" credit={data.credit} href={p.url} className="mt-4">
              Volunteers type it in from the packaging, and recipes change: the product in your hand has the last word.
            </Credit>
          </aside>
        </Container>
      </div>
    </article>
  )
}

/* ---------- One museum object ---------- */

const SHELF: Record<StyleDesk, string> = { fashion: 'Fashion', lifestyle: 'Lifestyle', beauty: 'Beauty' }

export function ObjectPage() {
  const { sectionId = '', objectId = '' } = useParams()
  const desk = isStyleDesk(sectionId) && getCategory(sectionId) ? sectionId : null
  const [turn, setTurn] = useState(0)
  const { status, data } = useArchiveObject(desk, /^\d{1,10}$/.test(objectId) ? objectId : null, turn)
  const o = data?.item ?? null
  const heading = useHeadingFocus<HTMLHeadingElement>(o ? String(o.id) : null)
  const [view, setView] = useState(0)
  const [broken, setBroken] = useState<string[]>([])
  useEffect(() => {
    setView(0)
    setBroken([])
  }, [objectId])

  const by = o ? (o.maker ?? o.culture) : null
  usePageTitle(o ? [o.title, by, o.date].filter(Boolean).join(', ') : null, o ? `${[o.kind ?? o.title, by, o.date, o.medium].filter(Boolean).join(', ')}. From The Met’s Open Access collection, as the museum records it.` : null)

  if (!desk) return <NotFoundPage />
  const crumbs = (last: string): [string, string?][] => [[SHELF[desk], `/${desk}`], ['From the archive', `/${desk}#archive-${desk}`], [last]]
  if (status === 'loading') return <RecordLoading crumbs={crumbs('…')} label="Reading the museum’s record." />
  if (!o || !data)
    return (
      <RecordNotice
        crumbs={crumbs(status === 'missing' ? 'Not here' : 'Not available')}
        title={status === 'missing' ? 'That object has not been on a shelf here' : 'The museum’s record could not be read just now'}
        actions={
          <>
            {status !== 'missing' && <button type="button" onClick={() => setTurn(turn + 1)} className={buttonClass()}>Try again</button>}
            <ButtonLink to={`/${desk}`} variant={status === 'missing' ? 'solid' : 'line'} className={status === 'missing' ? '' : 'border-rule-dark text-white hover:border-white'}>{`Back to ${SHELF[desk]}`}</ButtonLink>
          </>
        }
      >
        {status === 'missing' ? 'Only objects the archive shelves have shown have a page. The shelf on the desk is drawn afresh every few hours.' : 'It usually answers within a moment.'}
      </RecordNotice>
    )

  const d = o.detail
  const views = [o.image, ...(d?.more ?? [])].filter((u) => !broken.includes(u))
  const shown = views[Math.min(view, views.length - 1)] ?? o.image
  const alt = [o.kind ?? o.title, by, o.date].filter(Boolean).join(', ')

  return (
    <article className="bg-paper">
      <div className="bg-ink text-white">
        <Container className="py-4"><Crumbs items={crumbs(o.title)} /></Container>
        <div aria-hidden="true" className="axis-x h-0.5" />
      </div>

      <Container className="grid gap-x-12 gap-y-8 py-7 lg:grid-cols-12 lg:py-11">
        <figure className="min-w-0 lg:col-span-7">
          {/* The picture whole, on a white mount, as the museum photographed it: never cropped. */}
          <div className="media bg-white">
            <img
              key={shown}
              src={shown}
              alt={view === 0 ? alt : `${alt}: another view`}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => shown !== o.image && setBroken((b) => [...b, shown])}
              className="mx-auto block max-h-[min(78vh,860px)] min-h-[260px] w-full object-contain p-4 motion-safe:animate-[ma-fade_0.35s_var(--ease-out-strong)] sm:p-8"
            />
          </div>
          {views.length > 1 && (
            <ul aria-label="Other views" className="no-scrollbar -mx-[18px] mt-3 flex gap-2 overflow-x-auto px-[18px] sm:mx-0 sm:flex-wrap sm:px-0">
              {views.map((u, n) => (
                <li key={u} className="flex-none">
                  <button type="button" aria-pressed={n === view} aria-label={n === 0 ? 'The main picture' : `View ${n + 1} of ${views.length}`} onClick={() => setView(n)} className={twMerge('media block size-[68px] bg-white transition-opacity duration-150', n === view ? 'outline outline-2 outline-offset-2 outline-ink' : 'opacity-70 hover:opacity-100')}>
                    <img src={u} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken((b) => [...b, u])} className="size-full object-contain p-1" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <figcaption className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-[12.5px] text-muted">
            <span>Photograph: {data.credit.name}, public domain.</span>
            {d?.imageFull && view === 0 && (
              <a href={d.imageFull} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-ink underline decoration-signal decoration-2 underline-offset-[3px] hover:decoration-current">
                Open it full size <ArrowUpRight size={13} strokeWidth={2.2} aria-hidden="true" />
              </a>
            )}
          </figcaption>
        </figure>

        <div className="min-w-0 lg:col-span-5">
          {o.kind && <p className="kicker text-signal-deep">{o.kind}</p>}
          <h1 ref={heading} tabIndex={-1} className="rise mt-1 break-words text-[clamp(30px,3.8vw,54px)] font-bold leading-[0.98] tracking-[-0.04em] outline-none">{o.title}</h1>
          {by && (
            <p className="mt-3 font-serif text-[19px] leading-[1.35] sm:text-[22px]">
              <span translate={o.maker ? 'no' : undefined}>{by}</span>
              {o.maker && (d?.makerRole || d?.makerBio) && <span className="block font-display text-[14px] text-muted">{[d?.makerRole, d?.makerBio].filter(Boolean).join(', ')}</span>}
            </p>
          )}

          <dl className="mt-6 border-t-2 border-ink">
            {o.date && <Fact label="Date">{o.date}</Fact>}
            {o.maker && o.culture && <Fact label="Culture">{o.culture}</Fact>}
            {d?.period && <Fact label="Period">{d.period}</Fact>}
            {d?.place && <Fact label="Place">{d.place}</Fact>}
            {o.medium && <Fact label="Medium">{cap(o.medium)}</Fact>}
            {d?.dimensions && <Fact label="Dimensions">{d.dimensions}</Fact>}
            {d?.classification && <Fact label="Classification">{d.classification}</Fact>}
            {o.department && <Fact label="Department">{o.department}</Fact>}
            {d?.gallery && <Fact label="On view">{`Gallery ${d.gallery}, The Met Fifth Avenue`}</Fact>}
            {d?.accession && <Fact label="Object number"><span translate="no">{d.accession}</span></Fact>}
            {o.creditLine && <Fact label="Credit line">{o.creditLine}</Fact>}
          </dl>

          <p className="mt-6">
            <a href={o.url} target="_blank" rel="noopener noreferrer" data-track="archive:open" className={buttonClass({ variant: 'ink', className: 'w-full sm:w-auto' })}>
              See it at The Met <ArrowUpRight size={16} strokeWidth={2.2} aria-hidden="true" />
            </a>
          </p>
          <Credit lead="This record and its pictures:" credit={data.credit} href={o.url} className="mt-4">
            The museum’s own words, unchanged. A work in the public domain.
          </Credit>
        </div>
      </Container>

      {data.others.length >= 3 && (
        <section aria-labelledby="also-on-shelf" className="border-t border-rule bg-white">
          <Container className="py-9 lg:py-12">
            <Heading id="also-on-shelf" note={`The ${SHELF[desk]} desk’s shelf, drawn afresh from the collection every few hours.`}>Also on the shelf now</Heading>
            <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 lg:gap-x-6">
              {data.others.slice(0, 8).map((x) => <li key={x.id} className="min-w-0"><SmallPlate desk={desk} item={x} /></li>)}
            </ul>
          </Container>
        </section>
      )}
    </article>
  )
}

function SmallPlate({ desk, item }: { desk: StyleDesk; item: ArchiveItem }) {
  const [gone, setGone] = useState(false)
  const by = item.maker ?? item.culture
  return (
    <Link to={objectPath(desk, item.id)} data-track="archive:next" className="group block">
      <span className="media relative block aspect-[4/5] bg-paper">
        {!gone && <img src={item.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setGone(true)} className="absolute inset-0 size-full object-contain p-3" />}
      </span>
      <span className="mt-2.5 block text-[15.5px] font-bold leading-[1.2] tracking-[-0.01em]"><Hl>{item.title}</Hl></span>
      <span className="mt-0.5 block truncate text-[13.5px] text-muted">{[by, item.date].filter(Boolean).join(', ')}</span>
    </Link>
  )
}
