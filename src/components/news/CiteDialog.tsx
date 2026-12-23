import React, { useMemo, useState } from 'react'
import { Check, Copy, Download } from 'lucide-react'
import { twMerge } from 'tailwind-merge'

import { Modal } from '@/components/overlays/Modal'
import { useToast } from '@/components/overlays/Toast'
import { ChoiceMenu } from '@/components/ui/ChoiceMenu'
import { FILES, FileId, STYLES, StyleId, Work, coins, formatFile, formatStyle, today } from '@/lib/cite'

/**
 * Cite: the work in eight styles and three reference-manager files, each one click to copy, with
 * the access date (today unless changed). `origin` is for a headline from another outlet: the
 * citation is of the outlet's article, and our page can be added as a note.
 */
export function CiteDialog({ open, onClose, work, origin }: { open: boolean; onClose: () => void; work: Omit<Work, 'accessed'>; origin?: { outlet: string; viaUrl: string } }) {
  const [accessed, setAccessed] = useState(today())
  const [via, setVia] = useState(false)
  const [tab, setTab] = useState<StyleId | FileId>('apa')
  const toast = useToast()
  const [copied, setCopied] = useState<string | null>(null)
  const w: Work = useMemo(() => ({ ...work, accessed: /^\d{4}-\d{2}-\d{2}$/.test(accessed) ? accessed : today(), note: via && origin ? `Found via MirrorActu: ${origin.viaUrl}` : work.note ?? null }), [work, accessed, via, origin])
  const isFile = FILES.some((f) => f.id === tab)
  const text = isFile ? formatFile(tab as FileId, w) : formatStyle(tab as StyleId, w)
  const file = FILES.find((f) => f.id === tab)

  const copy = async (value: string, what: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(what)
      toast(`${what} copied`)
      window.setTimeout(() => setCopied(null), 2000)
    } catch {
      toast('Copying is blocked here. Select the text instead.')
    }
  }
  const download = (id: FileId) => {
    const f = FILES.find((x) => x.id === id)!
    const blob = new Blob([formatFile(id, w)], { type: `${f.mime};charset=utf-8` })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${w.id}.${f.ext}`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const label = STYLES.find((s) => s.id === tab)?.name ?? file?.name ?? ''

  return (
    <Modal open={open} onClose={onClose} title="Cite" className="sm:max-w-[680px]">
      <h2 className="pr-8 text-[26px] font-bold tracking-[-0.03em]">Cite</h2>
      {origin ? (
        <p className="mt-2 max-w-[56ch] text-[14.5px] text-muted">
          These cite <b className="font-semibold text-ink">{origin.outlet}</b>’s original article, which is what you should cite. MirrorActu did not report it. Check the article itself before you rely on it.
        </p>
      ) : (
        <p className="mt-2 max-w-[56ch] text-[14.5px] text-muted">Cite the permanent address below. Stories can be updated: the citation gives the version and the date you read it.</p>
      )}

      <ChoiceMenu
        className="mt-5 sm:hidden"
        label="Format"
        value={tab}
        options={[...STYLES.map((s) => ({ value: s.id as string, label: s.name })), ...FILES.map((f) => ({ value: f.id as string, label: f.name }))]}
        onChange={(id) => setTab(id as typeof tab)}
      />
      <div role="tablist" aria-label="Citation format" className="-mx-1 mt-5 hidden flex-wrap gap-1 px-1 pb-1 sm:flex">
        {[...STYLES.map((s) => [s.id, s.name] as const), ...FILES.map((f) => [f.id, f.name] as const)].map(([id, name], i) => (
          <React.Fragment key={id}>
            {i === STYLES.length && <span aria-hidden="true" className="mx-1 w-px flex-none self-stretch bg-rule" />}
            <button
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={twMerge('flex-none rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold transition-colors', tab === id ? 'bg-ink text-white' : 'text-muted hover:bg-paper hover:text-ink')}
            >
              {name}
            </button>
          </React.Fragment>
        ))}
      </div>

      <div role="tabpanel" aria-label={label} className="mt-3 rounded-[var(--radius-media)] bg-paper p-4 sm:p-5">
        <p className="text-[12.5px] text-muted">{STYLES.find((s) => s.id === tab)?.edition ?? (tab === 'bibtex' ? 'biblatex @online, with url and urldate' : tab === 'ris' ? 'For EndNote, Zotero, Mendeley and RefWorks' : 'For Zotero, Mendeley and pandoc')}</p>
        {isFile ? (
          <pre className="scroll-quiet mt-2 max-h-[240px] overflow-auto whitespace-pre-wrap break-all font-mono text-[12.5px] leading-[1.55] text-ink">{text}</pre>
        ) : (
          <p className="mt-2 break-words font-serif text-[18px] leading-[1.5] text-ink [hanging-punctuation:first]">{text}</p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => copy(text, label)} className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-ink-3">
            {copied === label ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} Copy {label}
          </button>
          {file && file.id !== 'csl' && (
            <button type="button" onClick={() => download(file.id)} className="inline-flex items-center gap-1.5 rounded-full border border-rule-strong px-4 py-2 text-[14px] font-semibold transition-colors hover:border-ink">
              <Download className="size-4" aria-hidden="true" /> Download .{file.ext}
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
        <label className="text-[13.5px]">
          <span className="block font-semibold">Accessed</span>
          <input type="date" value={accessed} max={today()} onChange={(e) => setAccessed(e.target.value)} className="mt-1 rounded-full border border-rule-strong px-3 py-1.5 text-[14px]" />
        </label>
        {origin && (
          <label className="flex cursor-pointer items-center gap-2.5 pb-1.5 text-[14px]">
            <input type="checkbox" checked={via} onChange={(e) => setVia(e.target.checked)} className="size-4 accent-[var(--color-ink)]" />
            <span>Add “Found via MirrorActu” as a note</span>
          </label>
        )}
        <span className="flex gap-2 pb-1 sm:ml-auto">
          {(['bibtex', 'ris'] as const).map((id) => (
            <button key={id} type="button" onClick={() => download(id)} className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold underline decoration-signal decoration-2 underline-offset-4">
              Download .{FILES.find((f) => f.id === id)!.ext}
            </button>
          ))}
        </span>
      </div>
    </Modal>
  )
}

/** The COinS span Zotero's browser connector looks for: invisible, one per citable page. */
export function Coins({ work }: { work: Omit<Work, 'accessed'> }) {
  return <span className="Z3988 hidden" title={coins({ ...work, accessed: today() })} />
}
