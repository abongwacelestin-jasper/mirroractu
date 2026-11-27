import React, { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'

import { CATEGORIES, CategoryId } from '@/data'
import { ApiError, api } from '@/lib/api'
import { useAdmin } from './AdminApp'
import { Btn, Field, Notice, Panel, Segmented, inputClass, when } from './ui'

/**
 * Edition: the parts of the site that are not stories. The front page lead, The Brief, the
 * Coming up calendar, each desk's key figures, the subjects followed on Trends and the
 * "Happening now" searches. Each saves on its own through PUT /admin/content/:key, and every
 * save is in the audit log. Administrators also get "Remove sample content".
 */

type StoryRef = { id: string; h: string; d: string; tier: string; published: boolean }
type ContentRow = { data: any; updatedAt: string }
type ContentData = { keys: string[]; content: Record<string, ContentRow | undefined>; stories: StoryRef[] }
type Agenda = [string, string, string, CategoryId[], string]
type Figure = [string, string, string]
type Topic = { id: string; label: string; query: string; cat: CategoryId; storyIds: string[] }

const small = `${inputClass} py-2 text-[14px]`

export function Edition() {
  const { user } = useAdmin()
  const [data, setData] = useState<ContentData | null>(null)
  const [error, setError] = useState('')
  const load = () => api<ContentData>('/admin/content').then(setData).catch((e) => setError((e as ApiError).message))
  useEffect(() => {
    load()
  }, [])

  if (error) return <Notice kind="error">{error}</Notice>
  if (!data) return <div className="shimmer h-[420px] bg-paper-2" />
  const stories = data.stories
  const value = (key: string) => data.content[key]

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Notice>
        Everything here is shown to readers as soon as you save. Leave a section empty and the site works it out itself (the newest stories lead, The Brief takes the important stories of the last two
        days), or hides it.
      </Notice>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-2">
        <FrontPage stories={stories} row={value('frontPage')} onSaved={load} />
        <Brief stories={stories} row={value('brief')} onSaved={load} />
      </div>
      <AgendaEditor stories={stories} row={value('agenda')} onSaved={load} />
      <KeyFigures stories={stories} row={value('keyFigures')} onSaved={load} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-2">
        <TrendTopics stories={stories} row={value('trendTopics')} onSaved={load} />
        <SearchTopics row={value('searchTopics')} onSaved={load} />
      </div>
      {user.role === 'admin' && <SamplePurge onDone={load} />}
    </div>
  )
}

/* ---------- Shared parts ---------- */

function useSave(key: string, onSaved: () => void) {
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const save = async (data: unknown) => {
    setBusy(true)
    setNote(null)
    try {
      await api(`/admin/content/${key}`, { method: 'PUT', body: { data } })
      setNote({ kind: 'ok', text: 'Saved. Readers see it now.' })
      onSaved()
    } catch (e) {
      const err = e as ApiError
      setNote({ kind: 'error', text: err.fields?.length ? `${err.fields[0].field}: ${err.fields[0].problem}` : err.message })
    } finally {
      setBusy(false)
    }
  }
  return { save, note, busy }
}

function SaveBar({ busy, note, onSave, row }: { busy: boolean; note: { kind: 'ok' | 'error'; text: string } | null; onSave: () => void; row?: ContentRow }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-rule pt-3">
      <Btn size="sm" onClick={onSave} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
      <span className="text-[12.5px] text-muted">{row ? `Last saved ${when(row.updatedAt)}` : 'Not set: the site decides'}</span>
      {note && <Notice kind={note.kind} className="w-full py-1.5 text-[13px]">{note.text}</Notice>}
    </div>
  )
}

function StoryPicker({ stories, value, onChange, label, allowNone = true }: { stories: StoryRef[]; value: string; onChange: (id: string) => void; label: string; allowNone?: boolean }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={small}>
      {allowNone && <option value="">{label === 'Story' ? 'No story' : 'Automatic'}</option>}
      {stories.map((s) => (
        <option key={s.id} value={s.id}>
          {s.d} · {s.h.length > 70 ? s.h.slice(0, 68) + '…' : s.h}{s.published ? '' : ' (draft)'}
        </option>
      ))}
    </select>
  )
}

function IconBtn({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="flex size-8 flex-none items-center justify-center rounded-full text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-30">
      {children}
    </button>
  )
}

const move = <T,>(list: T[], i: number, by: number) => {
  const next = [...list]
  const j = i + by
  if (j < 0 || j >= next.length) return next
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

/* ---------- Front page ---------- */

function FrontPage({ stories, row, onSaved }: { stories: StoryRef[]; row?: ContentRow; onSaved: () => void }) {
  const [lead, setLead] = useState<string>(row?.data?.lead ?? '')
  const [rail, setRail] = useState<string[]>(row?.data?.rail ?? [])
  const { save, note, busy } = useSave('frontPage', onSaved)
  return (
    <Panel kicker="Front page" title="Lead story">
      <div className="grid gap-3">
        <Field label="Lead" hint="Automatic: the newest published story.">
          <StoryPicker stories={stories} value={lead} onChange={setLead} label="Lead" />
        </Field>
        {[0, 1].map((i) => (
          <Field key={i} label={`Beside it, ${i + 1}`}>
            <StoryPicker stories={stories} value={rail[i] ?? ''} onChange={(id) => setRail((r) => { const n = [...r]; n[i] = id; return n.filter(Boolean) })} label={`Beside it ${i + 1}`} />
          </Field>
        ))}
      </div>
      <SaveBar busy={busy} note={note} row={row} onSave={() => save({ lead, rail: rail.filter(Boolean) })} />
    </Panel>
  )
}

/* ---------- The Brief ---------- */

function Brief({ stories, row, onSaved }: { stories: StoryRef[]; row?: ContentRow; onSaved: () => void }) {
  const [ids, setIds] = useState<string[]>(row?.data ?? [])
  const [pick, setPick] = useState('')
  const { save, note, busy } = useSave('brief', onSaved)
  const title = (id: string) => stories.find((s) => s.id === id)?.h ?? `${id} (not found)`
  return (
    <Panel kicker="Up to eight stories, in order" title="The Brief">
      <p className="mb-3 text-[13.5px] text-muted">Empty: the newest high and medium stories of the last 48 hours. The Brief is hidden while it has fewer than three.</p>
      <ol>
        {ids.map((id, i) => (
          <li key={id} className="flex items-center gap-2 border-t border-rule py-1.5 text-[14px]">
            <span className="w-5 font-mono text-[11px] text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{title(id)}</span>
            <IconBtn label="Move up" onClick={() => setIds(move(ids, i, -1))} disabled={i === 0}><ArrowUp className="size-4" /></IconBtn>
            <IconBtn label="Move down" onClick={() => setIds(move(ids, i, 1))} disabled={i === ids.length - 1}><ArrowDown className="size-4" /></IconBtn>
            <IconBtn label="Remove" onClick={() => setIds(ids.filter((x) => x !== id))}><X className="size-4" /></IconBtn>
          </li>
        ))}
      </ol>
      {ids.length < 8 && (
        <div className="mt-2 flex gap-2">
          <StoryPicker stories={stories.filter((s) => !ids.includes(s.id))} value={pick} onChange={setPick} label="Add a story" />
          <Btn size="sm" tone="line" disabled={!pick} onClick={() => { setIds([...ids, pick]); setPick('') }}><Plus className="size-4" /> Add</Btn>
        </div>
      )}
      <SaveBar busy={busy} note={note} row={row} onSave={() => save(ids)} />
    </Panel>
  )
}

/* ---------- Coming up ---------- */

function AgendaEditor({ stories, row, onSaved }: { stories: StoryRef[]; row?: ContentRow; onSaved: () => void }) {
  const [items, setItems] = useState<Agenda[]>(row?.data ?? [])
  const { save, note, busy } = useSave('agenda', onSaved)
  const set = (i: number, patch: Partial<Record<0 | 1 | 2 | 3 | 4, unknown>>) => setItems((list) => list.map((a, j) => (j === i ? (Object.assign([...a], patch) as Agenda) : a)))
  const today = new Date().toISOString().slice(0, 10)
  return (
    <Panel kicker="Coming up" title="Dates worth knowing" action={<Btn size="sm" tone="line" onClick={() => setItems([...items, [today, '', '', ['world'], '']])}><Plus className="size-4" /> Add a date</Btn>}>
      <p className="mb-3 text-[13.5px] text-muted">Dates that have passed drop off the site by themselves. “Shown as” is what readers see, such as “27 Nov” or “December”.</p>
      {items.length === 0 && <p className="border-t border-rule py-4 text-[14px] text-muted">No dates. The Coming up page says nothing is scheduled.</p>}
      <ul>
        {items.map((a, i) => (
          <li key={i} className="grid gap-2 border-t border-rule py-3 md:grid-cols-[150px_110px_minmax(0,1fr)_150px_minmax(0,1fr)_auto] md:items-center">
            <input type="date" aria-label="Date" value={a[0]} onChange={(e) => set(i, { 0: e.target.value })} className={small} />
            <input aria-label="Shown as" placeholder="27 Nov" maxLength={24} value={a[1]} onChange={(e) => set(i, { 1: e.target.value })} className={small} />
            <input aria-label="What happens" placeholder="What happens" maxLength={200} value={a[2]} onChange={(e) => set(i, { 2: e.target.value })} className={small} />
            <select aria-label="Desk" value={a[3][0] ?? 'world'} onChange={(e) => set(i, { 3: [e.target.value as CategoryId, ...a[3].slice(1).filter((c) => c !== e.target.value)] })} className={small}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <StoryPicker stories={stories} value={a[4]} onChange={(id) => set(i, { 4: id })} label="Story" />
            <IconBtn label="Remove this date" onClick={() => setItems(items.filter((_, j) => j !== i))}><X className="size-4" /></IconBtn>
          </li>
        ))}
      </ul>
      <SaveBar busy={busy} note={note} row={row} onSave={() => save(items)} />
    </Panel>
  )
}

/* ---------- Key figures ---------- */

function KeyFigures({ stories, row, onSaved }: { stories: StoryRef[]; row?: ContentRow; onSaved: () => void }) {
  const [desk, setDesk] = useState<CategoryId>('world')
  const [all, setAll] = useState<Record<string, Figure[]>>(() => Object.fromEntries(CATEGORIES.map((c) => [c.id, row?.data?.[c.id] ?? []])))
  const { save, note, busy } = useSave('keyFigures', onSaved)
  const list = all[desk] ?? []
  const setList = (next: Figure[]) => setAll({ ...all, [desk]: next })
  return (
    <Panel kicker="Top of each section page" title="Key figures" action={<Segmented label="Desk" value={desk} onChange={setDesk} options={CATEGORIES.map((c) => [c.id, c.name, (all[c.id] ?? []).length])} />}>
      <p className="mb-3 text-[13.5px] text-muted">Up to four per desk. Every figure must come from the story it links to. A desk with none shows no figures.</p>
      <ul>
        {list.map((f, i) => (
          <li key={i} className="grid gap-2 border-t border-rule py-3 md:grid-cols-[130px_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center">
            <input aria-label="Figure" placeholder="52%" maxLength={24} value={f[0]} onChange={(e) => setList(list.map((x, j) => (j === i ? [e.target.value, x[1], x[2]] : x)))} className={small} />
            <input aria-label="What it measures" placeholder="turnout in the local elections" maxLength={140} value={f[1]} onChange={(e) => setList(list.map((x, j) => (j === i ? [x[0], e.target.value, x[2]] : x)))} className={small} />
            <StoryPicker stories={stories} value={f[2]} onChange={(id) => setList(list.map((x, j) => (j === i ? [x[0], x[1], id] : x)))} label="Story" />
            <IconBtn label="Remove this figure" onClick={() => setList(list.filter((_, j) => j !== i))}><X className="size-4" /></IconBtn>
          </li>
        ))}
      </ul>
      {list.length < 4 && <Btn size="sm" tone="line" className="mt-2" onClick={() => setList([...list, ['', '', '']])}><Plus className="size-4" /> Add a figure</Btn>}
      <SaveBar busy={busy} note={note} row={row} onSave={() => save(all)} />
    </Panel>
  )
}

/* ---------- Trends ---------- */

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

function TrendTopics({ stories, row, onSaved }: { stories: StoryRef[]; row?: ContentRow; onSaved: () => void }) {
  const [topics, setTopics] = useState<Topic[]>(row?.data ?? [])
  const { save, note, busy } = useSave('trendTopics', onSaved)
  const set = (i: number, patch: Partial<Topic>) => setTopics((list) => list.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  return (
    <Panel kicker="Trends" title="Subjects we are following" action={<Btn size="sm" tone="line" onClick={() => setTopics([...topics, { id: '', label: '', query: '', cat: 'world', storyIds: [] }])}><Plus className="size-4" /> Add</Btn>}>
      <p className="mb-3 text-[13.5px] text-muted">Trends ranks these by the stories on each and the wire. A subject with no published story is not shown.</p>
      <ul>
        {topics.map((t, i) => (
          <li key={i} className="grid gap-2 border-t border-rule py-3">
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_130px_auto]">
              <input aria-label="Name" placeholder="Elections" maxLength={60} value={t.label} onChange={(e) => set(i, { label: e.target.value, id: t.id || slug(e.target.value) })} className={small} />
              <input aria-label="Search words" placeholder="election" maxLength={60} value={t.query} onChange={(e) => set(i, { query: e.target.value })} className={small} />
              <select aria-label="Desk" value={t.cat} onChange={(e) => set(i, { cat: e.target.value as CategoryId })} className={small}>
                {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <IconBtn label="Remove this subject" onClick={() => setTopics(topics.filter((_, j) => j !== i))}><X className="size-4" /></IconBtn>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {t.storyIds.map((id) => (
                <span key={id} className="inline-flex max-w-full items-center gap-1 rounded-full border border-rule py-0.5 pl-2.5 pr-1 text-[12.5px]">
                  <span className="truncate">{stories.find((s) => s.id === id)?.h ?? id}</span>
                  <button type="button" aria-label="Remove story" onClick={() => set(i, { storyIds: t.storyIds.filter((x) => x !== id) })} className="rounded-full p-0.5 hover:bg-ink/5"><X className="size-3.5" /></button>
                </span>
              ))}
              {t.storyIds.length < 12 && (
                <span className="min-w-[220px] flex-1">
                  <StoryPicker stories={stories.filter((s) => !t.storyIds.includes(s.id))} value="" onChange={(id) => id && set(i, { storyIds: [...t.storyIds, id] })} label="Story" />
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <SaveBar busy={busy} note={note} row={row} onSave={() => save(topics.map((t) => ({ ...t, id: t.id || slug(t.label) })))} />
    </Panel>
  )
}

function SearchTopics({ row, onSaved }: { row?: ContentRow; onSaved: () => void }) {
  const [items, setItems] = useState<[string, string][]>(row?.data ?? [])
  const { save, note, busy } = useSave('searchTopics', onSaved)
  return (
    <Panel kicker="Front page, right-hand column" title="Happening now" action={<Btn size="sm" tone="line" onClick={() => setItems([...items, ['', '']])}><Plus className="size-4" /> Add</Btn>}>
      <p className="mb-3 text-[13.5px] text-muted">Each is a search. It is shown with its real number of stories, and hidden when there are none.</p>
      <ul>
        {items.map(([label, query], i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 border-t border-rule py-2">
            <input aria-label="Shown as" placeholder="Oil price" maxLength={40} value={label} onChange={(e) => setItems(items.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} className={small} />
            <input aria-label="Search words" placeholder="oil" maxLength={60} value={query} onChange={(e) => setItems(items.map((x, j) => (j === i ? [x[0], e.target.value] : x)))} className={small} />
            <IconBtn label="Remove" onClick={() => setItems(items.filter((_, j) => j !== i))}><X className="size-4" /></IconBtn>
          </li>
        ))}
      </ul>
      <SaveBar busy={busy} note={note} row={row} onSave={() => save(items)} />
    </Panel>
  )
}

/* ---------- Remove sample content (administrators) ---------- */

type Purge = { stories: string[]; storiesKept: string[]; wire: number; content: string[]; contentKept: string[]; viz: number }
const CONFIRM = 'REMOVE SAMPLE CONTENT'

function SamplePurge({ onDone }: { onDone: () => void }) {
  const [preview, setPreview] = useState<Purge | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const check = () => {
    setNote(null)
    api<Purge>('/admin/demo/purge').then(setPreview).catch((e) => setNote({ kind: 'error', text: (e as ApiError).message }))
  }
  const nothing = preview && !preview.stories.length && !preview.wire && !preview.content.length && !preview.viz
  const run = async () => {
    setBusy(true)
    setNote(null)
    try {
      const r = await api<Purge>('/admin/demo/purge', { body: { confirm: typed } })
      setNote({ kind: 'ok', text: `Removed ${r.stories.length} sample stories, ${r.wire} wire items, ${r.viz} graphics and ${r.content.length} edition sets. It is in the audit log.` })
      setPreview(null)
      setTyped('')
      onDone()
    } catch (e) {
      setNote({ kind: 'error', text: (e as ApiError).message })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Panel kicker="Administrators" title="Remove sample content">
      <p className="text-[14px] text-muted">
        Earlier versions loaded a sample edition (dated November 2026) into a new database, in production too. This removes what is left of it: sample stories nobody has edited, published or unpublished,
        sample wire items nobody filed, and the sample edition sets above that nobody has saved. Anything a person has touched is kept. It cannot be undone.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn size="sm" tone="line" onClick={check}>Check what would be removed</Btn>
      </div>
      {preview && (
        <div className="mt-4 border-t border-rule pt-3 text-[14px]">
          {nothing ? (
            <p>Nothing to remove: no untouched sample content is left.</p>
          ) : (
            <ul className="list-disc space-y-1 pl-5">
              <li>{preview.stories.length} sample {preview.stories.length === 1 ? 'story' : 'stories'}{preview.viz ? `, with ${preview.viz} graphics` : ''}</li>
              <li>{preview.wire} sample wire {preview.wire === 1 ? 'item' : 'items'}</li>
              <li>Edition sets: {preview.content.length ? preview.content.join(', ') : 'none'}</li>
            </ul>
          )}
          {(preview.storiesKept.length > 0 || preview.contentKept.length > 0) && (
            <p className="mt-2 text-muted">
              Kept because someone worked on them: {preview.storiesKept.length} sample {preview.storiesKept.length === 1 ? 'story' : 'stories'}
              {preview.contentKept.length ? ` and ${preview.contentKept.join(', ')}` : ''}. Review them in Stories and above.
            </p>
          )}
          {!nothing && (
            <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,320px)_auto] sm:items-end">
              <Field label={`Type ${CONFIRM} to confirm`}>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} className={small} autoComplete="off" />
              </Field>
              <Btn tone="danger" size="sm" disabled={busy || typed !== CONFIRM} onClick={run}>{busy ? 'Removing…' : 'Remove sample content'}</Btn>
            </div>
          )}
        </div>
      )}
      {note && <Notice kind={note.kind} className="mt-3">{note.text}</Notice>}
    </Panel>
  )
}
