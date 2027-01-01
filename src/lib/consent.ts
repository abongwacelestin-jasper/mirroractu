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
 *                 pages opened, time and scroll depth, clicks and named actions, the site or
 *                 campaign a reader arrived from, searches, and days since the last visit
 *                 (src/lib/track.ts). Also the only thing that lets 'ma-seen' be written.
 *   ads           Google AdSense and Google video adverts. Denied: no Google adverts (house adverts only, if switched on).
 *   translation   Google Translate, which receives the page text
 *   video         YouTube's player, on the Video desk and among the headlines. Until allowed, no
 *                 video is loaded from YouTube: pressing play asks first, in place. Once allowed,
 *                 a video on screen also starts by itself, with its sound where it can, unless the reader has
 *                 switched autoplay off (src/components/video/YouTubePlayer.tsx)
 */
import { useStoredValue } from '@/lib/store'

export type Purpose = 'measurement' | 'ads' | 'translation' | 'video'
export type Consent = { v: number; at: number } & Record<Purpose, boolean>

/** Raise this when the notice changes in a way readers should see again. */
// 3: measurement now also covers pages opened, clicks, the site a reader arrived from and searches.
// 4: and how long a page was on screen, the kind of device, and a code linking the pages of one visit.
// 5: and how far down a page is read, whether the reader was active, things done on the site by
//    name (listened, saved, voted, signed up…), the campaign of a tagged link, and two dates kept in
//    the browser (first and latest visit) from which it reports "days since last visit" and
//    "week of first visit", so visitors can be counted over a week or month and as new or returning.
// "Video by YouTube" was added without a new version: a choice made before it existed simply has
// it off, and the reader is asked in place the first time they press play.
// 6: "Video by YouTube" now also lets videos start by themselves as they come on
//    screen, so YouTube's player loads without a press. Readers who allowed video under the old
//    words ("when you press play") are asked again before that happens.
export const CONSENT_VERSION = 6
const MAX_AGE_MS = 182 * 24 * 60 * 60 * 1000
const KEY = 'ma-consent'

/** `short`: the one line the first, small notice shows; `about` is the whole of it, one press away ("Choose one by one"). */
export const PURPOSES: { id: Purpose; name: string; short: string; about: string }[] = [
  { id: 'measurement', name: 'Readership measurement', short: 'Counts what is read and pressed, with no IP address kept.', about: 'Counts which pages and stories are opened, for how long and how far down they are read, what is pressed and done (such as listening, saving, voting or signing up, by name only), which site or campaign you arrived from, what is searched for, and the kind of device (such as “phone, Android, Chrome”), so editors know what is useful. The pages of one visit are linked to each other by a random code that ends when you close the tab or after half an hour. So that readers can be counted once over a week or a month, and as new or returning, your browser keeps the dates of your first and latest visit and tells us only how many days it has been and which week you first came. It is not linked to you or to an IP address, which is not stored, and no code links one visit to the next.' },
  { id: 'ads', name: 'Advertising by Google', short: 'Lets Google choose and measure adverts.', about: 'Lets Google choose and measure adverts, including video adverts. If you deny it, Google shows you no adverts and nothing is shared with Google for advertising.' },
  { id: 'translation', name: 'Translation by Google', short: 'Sends page text to Google to read it in another language.', about: 'Needed to read MirrorActu in another language, including the one we offer for your country. The page text is sent to Google Translate.' },
  { id: 'video', name: 'Video by YouTube', short: 'Plays broadcasters’ videos in YouTube’s player, also by themselves as you scroll.', about: 'Needed to play videos, which come from broadcasters’ channels on YouTube and play in YouTube’s own player. If you allow it, a video starts by itself when you scroll to it, with its sound where your browser allows that (you can mute it, or switch this off on any video with “Autoplay”), and when you press play. YouTube (Google) then receives your IP address and what you watch, and may store cookies or similar data and show its own adverts. If you deny it, nothing is loaded from YouTube’s player and each video still has a link to watch it on YouTube.' },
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
  const save = (choice: Record<Purpose, boolean>) => {
    // Measurement refused or withdrawn: the two visit dates it kept on this device go too.
    if (!choice.measurement) {
      try {
        localStorage.removeItem('ma-seen')
      } catch {
        /* storage is off: there is nothing to remove */
      }
    }
    setRaw(JSON.stringify({ v: CONSENT_VERSION, at: Date.now(), ...choice }))
  }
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
