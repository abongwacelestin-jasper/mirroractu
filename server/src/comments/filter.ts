/**
 * The automatic first look at a comment, before any person sees it. It never publishes
 * anything a moderator would not: it can only let a comment through, hold it for a
 * moderator, or refuse it outright.
 *
 *   reject   words that are never acceptable here (unambiguous slurs, sexual spam sites)
 *   hold     links, email addresses, phone numbers, shouting, insults, threats, adult and
 *            betting names, and the newsroom's own "hold" words
 *   publish  everything else (the caller still holds new readers and high-risk stories)
 *
 * Text is compared after folding: Unicode NFKC, lower case, accents removed, common
 * look-alike digits and symbols turned back into letters (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a,
 * $→s), and runs of the same letter shortened, so "fr33 c4sh!!!!" and "freeeee cash" match.
 */
import { q } from '../db'
import { ALWAYS_BLOCKED, GAMBLING } from '../webtrends/engine'

export type Verdict = { verdict: 'publish' | 'hold' | 'reject'; reasons: string[] }

/**
 * Built-in lists, English and French. Kept deliberately short and unambiguous: a word that
 * also has an innocent meaning belongs in "hold", where a person decides. Slurs are matched
 * as whole words after folding.
 */
const REJECT_WORDS = [
  // Slurs and dehumanising terms (EN)
  'nigger', 'nigga', 'faggot', 'kike', 'wetback', 'raghead',
  // Slurs (FR)
  'bougnoule', 'youpin', 'bicot', 'tarlouze', 'encule',
  // Sexual spam
  'onlyfans', 'xvideos', 'xnxx', 'xhamster', 'camgirl',
]
/** Unambiguous enough to catch even when spelled out with spaces ("f a g g o t"). */
const SPACED = ['nigger', 'faggot', 'onlyfans', 'xvideos', 'bougnoule']
const HOLD_WORDS = [
  // Threats and incitement: a person must read these in context.
  'kill you', 'kill them', 'should be shot', 'hang them', 'burn them', 'gas them', 'deserve to die', 'je vais te tuer', 'il faut les tuer', 'a mort les',
  // Insults that are usually, not always, abuse.
  'idiot', 'moron', 'scum', 'vermin', 'cockroach', 'cafard', 'connard', 'connasse', 'salope', 'pute', 'fdp', 'ntm', 'nique',
  'fuck', 'shit', 'bitch', 'cunt', 'merde', 'putain',
  // Words that are slurs in one use and ordinary in another ("a chink in the armour").
  'fag', 'chink', 'spic', 'tranny', 'negro', 'negre', 'pede', 'retarded',
  // Money and spam.
  'whatsapp me', 'telegram me', 'dm me', 'crypto signal', 'forex signal', 'investment opportunity', 'earn money from home', 'gagner de l argent',
  // Personal information about others.
  'home address', 'lives at', 'habite au', 'son adresse',
]

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'l', '€': 'e' }

/** Folded text: what the word lists are compared with. */
export function fold(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    // Look-alikes only inside words that have letters, so "2026" and "stop!" stay as they are.
    .split(/\s+/)
    .map((tok) => (/\p{L}/u.test(tok) ? tok.replace(/^[!.,?;:]+|[!.,?;:]+$/g, '').replace(/[0134578@$!|€]/g, (c) => LEET[c] ?? c) : tok))
    .join(' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/(\p{L})\1{2,}/gu, '$1$1')
    .replace(/\s+/g, ' ')
    .trim()
}
/** Words spelled out one letter at a time ("f a g g o t"), joined back up. */
const spelledOut = (folded: string) => (folded.match(/(?:^| )((?:\p{L} ){2,}\p{L})(?= |$)/gu) ?? []).map((m) => m.replace(/ /g, ''))

let custom: { at: number; terms: { term: string; action: 'hold' | 'reject' }[] } = { at: 0, terms: [] }
/** The newsroom's own terms (moderation_terms), looked up at most once a minute. */
export async function loadCustomTerms(force = false) {
  if (!force && Date.now() - custom.at < 60000) return custom.terms
  try {
    const rows = await q<{ term: string; action: 'hold' | 'reject' }>('SELECT term, action FROM moderation_terms')
    custom = { at: Date.now(), terms: rows.map((r) => ({ term: fold(r.term), action: r.action })).filter((r) => r.term.length >= 2) }
  } catch {
    custom.at = Date.now()
  }
  return custom.terms
}
export const forgetCustomTerms = () => {
  custom.at = 0
}

const hasWord = (folded: string, word: string) => {
  const w = fold(word)
  if (!w) return false
  // Whole words or phrases only, so "Scunthorpe" is not "cunt".
  return new RegExp(`(^| )${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`, 'u').test(folded)
}

const URL = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]{2,}\.(com|net|org|io|co|info|biz|xyz|top|ly|me|tv|app|site|online|link|fr|uk|ng|ke|za|rw|be|ch|ca|de|ru|cn|in)\b/i
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i
const PHONE = /(?:\+|00)?\d[\d\s().-]{7,}\d/

/**
 * Look at a comment (or a display name, with `name: true`). Synchronous: the newsroom's own
 * terms are those last loaded by loadCustomTerms.
 */
export function checkText(text: string, o: { name?: boolean } = {}): Verdict {
  const folded = fold(text)
  const spelled = spelledOut(folded)
  const reasons: string[] = []

  if (REJECT_WORDS.some((w) => hasWord(folded, w)) || SPACED.some((w) => spelled.some((x) => x.includes(w)))) return { verdict: 'reject', reasons: ['blocked_words'] }
  for (const t of custom.terms) if (t.action === 'reject' && hasWord(folded, t.term)) return { verdict: 'reject', reasons: ['newsroom_terms'] }
  if (o.name) return { verdict: HOLD_WORDS.some((w) => hasWord(folded, w)) || URL.test(text) || EMAIL.test(text) || ALWAYS_BLOCKED.test(folded) || GAMBLING.test(text) ? 'hold' : 'publish', reasons: [] }

  if (URL.test(text)) reasons.push('link')
  if (EMAIL.test(text)) reasons.push('email')
  if (PHONE.test(text.replace(/\b(19|20)\d\d\b/g, ''))) reasons.push('phone')
  const letters = text.replace(/[^\p{L}]/gu, '')
  if (letters.length >= 12 && letters.replace(/[^\p{Lu}]/gu, '').length / letters.length > 0.7) reasons.push('caps')
  if (HOLD_WORDS.some((w) => hasWord(folded, w))) reasons.push('words')
  // The web-trends blocklists (adult and betting sites). Held, not refused: "casino" can be news.
  if (ALWAYS_BLOCKED.test(folded) || GAMBLING.test(text)) reasons.push('spam')
  if (custom.terms.some((t) => t.action === 'hold' && hasWord(folded, t.term))) reasons.push('newsroom_terms')
  return reasons.length ? { verdict: 'hold', reasons } : { verdict: 'publish', reasons }
}

/** The same, with the newsroom's terms brought up to date first. */
export async function checkComment(text: string) {
  await loadCustomTerms()
  return checkText(text)
}
