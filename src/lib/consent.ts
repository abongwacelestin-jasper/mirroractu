/**
 * Privacy consent. One record in this browser says what the reader allowed, when, and under
 * which version of the notice.
 *
 * Rules this file enforces:
 *  - Nothing optional is on until the reader says so. There are no pre-ticked boxes.
 *  - Denying is one tap, the same size as accepting.
 *  - A choice lasts six months, then the reader is asked again. So is a new notice version.
 *  - The browser's Global Privacy Control signal is shown to the reader and treated as a
 *    request to deny advertising until they decide otherwise here.
 *  - The choice can be changed at any time (Cookie settings, in the footer).
 *
 * What each purpose gates:
 *   measurement   readership counting, sent to our own API with no IP address kept: stories and
 *                 pages opened, clicks, the site a reader arrived from, and searches (src/lib/track.ts)
 *   ads           Google AdSense and Google video adverts. Denied: no Google adverts (house adverts only, if switched on).
 *   translation   Google Translate, which receives the page text
 *   video         YouTube's player on the Video desk. Until allowed, no video is loaded from YouTube:
 *                 pressing play asks first, in place (src/components/video/YouTubePlayer.tsx)
 */
import { useStoredValue } from '@/lib/store'

export type Purpose = 'measurement' | 'ads' | 'translation' | 'video'
export type Consent = { v: number; at: number } & Record<Purpose, boolean>

/** Raise this when the notice changes in a way readers should see again. */
// 3: measurement now also covers pages opened, clicks, the site a reader arrived from and searches.
// 4: and how long a page was on screen, the kind of device, and a code linking the pages of one visit.
// "Video by YouTube" was added without a new version: a choice made before it existed simply has
// it off, and the reader is asked in place the first time they press play.
export const CONSENT_VERSION = 4
const MAX_AGE_MS = 182 * 24 * 60 * 60 * 1000
const KEY = 'ma-consent'

export const PURPOSES: { id: Purpose; name: string; about: string }[] = [
  { id: 'measurement', name: 'Readership measurement', about: 'Counts which pages and stories are opened and for how long, what is pressed, which site you arrived from, what is searched for, and the kind of device (such as “phone, Android, Chrome”), so editors know what is useful. The pages of one visit are linked to each other by a random code that ends when you close the tab. It is not linked to you, to your other visits or to an IP address, which is not stored.' },
  { id: 'ads', name: 'Advertising by Google', about: 'Lets Google choose and measure adverts, including video adverts. If you deny it, Google shows you no adverts and nothing is shared with Google for advertising.' },
  { id: 'translation', name: 'Translation by Google', about: 'Needed to read MirrorActu in another language, including the one we offer for your country. The page text is sent to Google Translate.' },
  { id: 'video', name: 'Video by YouTube', about: 'Needed to play videos on the Video desk, which come from broadcasters’ channels on YouTube and play in YouTube’s own player. When you press play, YouTube (Google) receives your IP address and what you watch, and may store cookies or similar data and show its own adverts. If you deny it, each video still has a link to watch it on YouTube.' },
]

function parse(raw: string): Consent | null {
  try {
    const c = JSON.parse(raw) as Consent
    if (c?.v !== CONSENT_VERSION || typeof c.at !== 'number' || Date.now() - c.at > MAX_AGE_MS) return null
    return c
  } catch {
    return null
  }
}

/** Read the stored choice outside React (start-up code). */
export function readConsent(): Consent | null {
  try {
    return parse(localStorage.getItem(KEY) ?? '')
  } catch {
    return null
  }
}

/** True if the browser sends the Global Privacy Control signal. */
export const hasGlobalPrivacyControl = () => typeof navigator !== 'undefined' && (navigator as any).globalPrivacyControl === true

export function useConsent() {
  const [raw, setRaw] = useStoredValue(KEY, '')
  const consent = parse(raw)
  const save = (choice: Record<Purpose, boolean>) => setRaw(JSON.stringify({ v: CONSENT_VERSION, at: Date.now(), ...choice }))
  return {
    /** The reader has made a choice that is still valid. */
    decided: !!consent,
    consent,
    allows: (p: Purpose) => !!consent?.[p],
    save,
    acceptAll: () => save({ measurement: true, ads: true, translation: true, video: true }),
    denyAll: () => save({ measurement: false, ads: false, translation: false, video: false }),
    /** Allow one more purpose, keeping the rest. Used when a reader asks for a feature that needs it. */
    grant: (p: Purpose) => save({ measurement: !!consent?.measurement, ads: !!consent?.ads, translation: !!consent?.translation, video: !!consent?.video, [p]: true }),
  }
}
