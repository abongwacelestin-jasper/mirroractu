/**
 * The reader's account.
 *   /account            display name, your comments (and appeals), export, delete, sign out
 *   /account/verify?t=  where the sign-in email's link lands. The page sends the token to the
 *                       API itself (a mail program that opens links to scan them signs nobody
 *                       in), and takes it out of the address bar at once. In the browser that
 *                       asked for the link it signs in straight away; anywhere else it first
 *                       asks "Sign in as …?", so a link sent by a stranger signs nobody in to
 *                       the stranger's account unnoticed.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Check, Download, LogOut } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { NameForm, OwnComment, timeAgo } from '@/components/comments/Comments'
import { SignInDialog } from '@/components/comments/SignInDialog'
import { Button, ButtonLink, Container, PageHeader, TextLink, buttonClass } from '@/components/ui'
import { ApiError, api } from '@/lib/api'
import { takeSignInToken } from '@/lib/signinToken'
import { currentReader, refreshReader, signOut, updateReader, useReader } from '@/lib/reader'
import { useToast } from '@/components/overlays/Toast'
import { useSiteActions } from '@/lib/actions'
import { useEdition } from '@/lib/edition'
import { getStory } from '@/data'
import { useHiddenOutlets, useSavedHeadlines, useSavedStories } from '@/lib/store'
import { NotFoundPage } from '@/pages/NotFoundPage'

export function AccountPage() {
  const { action } = useParams()
  if (action === 'verify') return <Verify />
  if (action) return <NotFoundPage />
  return <Account />
}

type VerifyAnswer = { ok: boolean; next?: string; confirm?: boolean; email?: string }
/**
 * The link's token and the first request made with it, kept outside the component: the page can
 * be mounted more than once while it loads, and the token leaves the address bar the first time.
 */
let heldToken = ''
let opening: Promise<VerifyAnswer> | null = null

function Verify() {
  const navigate = useNavigate()
  const toast = useToast()
  const [failed, setFailed] = useState('')
  /** The masked address to confirm, when the link was opened outside the browser that asked for it. */
  const [asking, setAsking] = useState('')
  const [busy, setBusy] = useState(false)
  const alive = useRef(false)

  const follow = (request: Promise<VerifyAnswer>) => {
    request
      .then(async (r) => {
        if (!alive.current) return
        if (!r.ok) {
          setBusy(false)
          return r.confirm && r.email ? setAsking(r.email) : setFailed('Something went wrong. Try again.')
        }
        heldToken = ''
        opening = null
        await refreshReader()
        if (!alive.current) return
        // Say so, and take the reader back to where they were: on a story, straight to its comments.
        const name = currentReader()?.displayName
        toast(name ? `Signed in as ${name}.` : "You're signed in. Choose a display name to start commenting.", undefined, 6000)
        const next = r.next && r.next !== '/' ? r.next : '/account'
        navigate(next.startsWith('/story/') && !next.includes('#') ? `${next}#comments` : next, { replace: true })
      })
      .catch((e) => {
        heldToken = ''
        opening = null
        if (!alive.current) return
        setAsking('')
        setFailed(e instanceof ApiError ? e.message : 'Something went wrong. Try again.')
      })
  }

  useEffect(() => {
    alive.current = true
    const url = new URL(location.href)
    heldToken = takeSignInToken() ?? url.searchParams.get('t') ?? heldToken
    url.searchParams.delete('t')
    history.replaceState(history.state, '', url.pathname + url.search + url.hash)
    if (!heldToken) setFailed('This link is incomplete. Open it again from the email, or ask for a new one.')
    else follow((opening ??= api<VerifyAnswer>('/account/verify', { body: { token: heldToken } })))
    return () => {
      alive.current = false
    }
  }, [])

  const confirm = () => {
    setBusy(true)
    follow(api<VerifyAnswer>('/account/verify', { body: { token: heldToken, confirm: true } }))
  }

  return (
    <>
      <PageHeader title={failed || asking ? 'Sign in' : 'Signing in'} />
      <Container className="py-8 lg:py-10">
        <div className="max-w-[62ch]" aria-live="polite">
          {asking && !failed ? (
            <section aria-labelledby="signin-confirm">
              <h2 id="signin-confirm" className="font-serif text-[32px] font-normal leading-[1.08] sm:text-[40px] sm:leading-[1.05]">
                Sign in as <span translate="no" className="[overflow-wrap:anywhere]">{asking}</span>?
              </h2>
              <p className="mt-3 border-l-[3px] border-signal bg-paper px-4 py-3 text-[16px]">This link was opened in a different browser from the one that asked for it, so we are checking before signing you in.</p>
              <p className="mt-4 text-[16px] text-muted">Continue only if this is your address and you asked for the link. What you saved and follow in this browser is then kept with that account. If someone sent you this link, do not continue.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button disabled={busy} onClick={confirm} className="disabled:opacity-60">{busy ? 'Signing in' : 'Continue'}</Button>
                <ButtonLink to="/" variant="line">This is not me</ButtonLink>
              </div>
            </section>
          ) : !failed ? (
            <>
              <div className="shimmer h-9 w-[70%] bg-paper-2" />
              <div className="shimmer mt-4 h-5 w-full bg-paper-2" />
            </>
          ) : (
            <>
              <h2 className="font-serif text-[40px] font-normal leading-[1.05]">That link did not work.</h2>
              <p role="alert" className="mt-3 border-l-[3px] border-signal bg-paper px-4 py-3 text-[16px]">{failed}</p>
              <p className="mt-4 text-[16px] text-muted">Sign-in links work once, for 15 minutes. Ask for a new one and open it on the device you want to use.</p>
              <div className="mt-6 flex flex-wrap gap-3"><ButtonLink to="/account">Ask for a new link</ButtonLink><ButtonLink to="/" variant="line">Go to the front page</ButtonLink></div>
            </>
          )}
        </div>
      </Container>
    </>
  )
}

/** What this browser already keeps without an account: saved items, hidden outlets, the edition. */
function OnThisDevice() {
  const [stories] = useSavedStories()
  const [headlines] = useSavedHeadlines()
  const [hidden] = useHiddenOutlets()
  const [country] = useEdition()
  const { openEdition } = useSiteActions()
  // Saved stories that are no longer published are not counted.
  const saved = stories.filter((id) => getStory(id)).length + headlines.length
  return (
    <section aria-labelledby="device" className="mt-8 border-t border-ink pt-3">
      <h2 id="device" className="text-[15px] font-semibold tracking-normal">Already in this browser, no account needed</h2>
      <dl className="mt-3 grid grid-cols-3 gap-4">
        <div>
          <dt className="text-[12.5px] text-muted">Saved</dt>
          <dd className="mt-0.5"><Link to="/saved" className="-my-2 inline-flex min-h-10 min-w-10 items-center text-[22px] font-bold tabular-nums tracking-[-0.02em] decoration-signal decoration-2 underline-offset-4 hover:underline">{saved}</Link></dd>
        </div>
        <div>
          <dt className="text-[12.5px] text-muted">Outlets hidden</dt>
          <dd className="mt-0.5 text-[22px] font-bold tabular-nums tracking-[-0.02em]">{hidden.length}</dd>
        </div>
        <div>
          <dt className="text-[12.5px] text-muted">Edition</dt>
          <dd className="mt-0.5"><button type="button" onClick={openEdition} className="-my-2 min-h-10 text-left text-[17px] font-bold leading-tight tracking-[-0.015em] decoration-signal decoration-2 underline-offset-4 hover:underline">{country.name}</button></dd>
        </div>
      </dl>
      <p className="mt-3 text-[13.5px] text-muted">Kept on this device, and never sent to us while you are signed out. Signed in, your saved items are also kept with your account. <TextLink to="/legal#your-data">See or erase it</TextLink></p>
    </section>
  )
}

/** Where each comment is: one of our stories, or a headline from another outlet (/news/:id). */
type Mine = OwnComment & { page: { kind: 'story' | 'headline'; title: string; path: string; outlet: string | null } }

function Account() {
  const { loaded, reader } = useReader()
  const [signIn, setSignIn] = useState(false)
  const [comments, setComments] = useState<Mine[] | null>(null)
  const [params] = useSearchParams()
  const appealId = Number(params.get('appeal')) || null
  const navigate = useNavigate()

  const load = () => {
    api<{ comments: Mine[] }>('/account/comments').then((d) => setComments(d.comments)).catch(() => setComments([]))
  }
  useEffect(() => {
    if (reader) load()
  }, [reader?.id])
  useEffect(() => {
    if (appealId && comments) document.getElementById(`comment-${appealId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [appealId, comments])

  if (!loaded) {
    return (
      <>
        <PageHeader title="Your account" />
        <Container className="py-8 lg:py-10" aria-busy="true">
          <div aria-hidden="true" className="grid gap-8 lg:grid-cols-12 lg:gap-x-8">
            <div className="space-y-3 lg:col-span-7">
              <div className="shimmer h-6 w-1/2 bg-paper-2" />
              <div className="shimmer h-4 w-full bg-paper-2" />
              <div className="shimmer h-10 w-64 rounded-full bg-paper-2" />
            </div>
            <div className="shimmer h-36 bg-paper-2 lg:col-span-5" />
          </div>
        </Container>
      </>
    )
  }
  if (!reader) {
    return (
      <>
        <PageHeader title="Your account" intro="Sign in to comment under our stories and other outlets' headlines. We email you a link: there is no password." />
        <Container className="grid gap-x-8 gap-y-8 py-8 lg:grid-cols-12 lg:py-10">
          <div className="min-w-0 lg:col-span-7">
            <p className="text-[18px] text-muted">You are not signed in on this device.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button onClick={() => setSignIn(true)}>Sign in or create an account</Button>
              <ButtonLink to="/community" variant="line">Community guidelines</ButtonLink>
            </div>
            {appealId && <p className="mt-5 border-l-[3px] border-signal bg-paper px-4 py-3 text-[15px]">To appeal a moderation decision, sign in with the address the email was sent to.</p>}
            <OnThisDevice />
          </div>
          <aside aria-labelledby="account-what" className="min-w-0 lg:col-span-5 lg:border-l lg:border-rule lg:pl-8">
            <h2 id="account-what" className="border-t-2 border-ink pt-3 text-[17px] tracking-[-0.01em]">With an account you can</h2>
            <ul className="mt-1 text-[15px]">
              {[
                ['Comment and reply', 'Under our stories and under other outlets’ headlines, with a display name you choose.'],
                ['See and appeal decisions', 'Every comment you post, its status, and a moderator’s reason if it was not published.'],
                ['Keep your place on every device', 'Saved stories and headlines, followed desks, your For you tuning and your streak are kept with your account while you are signed in.'],
                ['Take your data with you', 'Download everything we hold about your account, or delete it, at any time.'],
              ].map(([t, d]) => (
                <li key={t} data-reveal className="border-b border-rule py-2.5 last:border-b-0">
                  <b className="font-semibold">{t}</b>
                  <span className="mt-0.5 block text-[14px] text-muted">{d}</span>
                </li>
              ))}
            </ul>
          </aside>
        </Container>
        <SignInDialog open={signIn} onClose={() => setSignIn(false)} next={`/account${appealId ? `?appeal=${appealId}` : ''}`} reason="Sign in to your reader account." />
      </>
    )
  }

  return (
    <>
      <PageHeader title="Your account" intro={reader.displayName ? <>Signed in as<span translate="no">{` ${reader.displayName}`}</span>.</> : 'Choose a display name to start commenting.'} />
      <Container className="py-8 lg:py-10">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-x-8">
          <div className="min-w-0 lg:col-span-7">
            <section className="border-t-2 border-ink pt-4">
              <h2 className="text-[22px]">Profile</h2>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-[15px]">
                <dt className="text-muted">Email</dt><dd translate="no">{reader.email} <span className="text-[13px] text-muted">(never shown to others)</span></dd>
                <dt className="text-muted">Morning email</dt><dd>{reader.isSubscriber ? <span className="inline-flex items-center gap-1.5"><Check className="size-4 text-signal" />Confirmed subscriber</span> : 'Not subscribed'}</dd>
                <dt className="text-muted">Comments</dt><dd>{reader.status === 'banned' ? 'This account can no longer post.' : reader.status === 'muted' ? 'Paused by a moderator for now.' : reader.trusted ? 'Published straight away (except on high-risk stories).' : 'Checked by a moderator before they appear.'}</dd>
                <dt className="text-muted">Member since</dt><dd>{new Date(reader.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
              </dl>
              <div className="mt-6 max-w-[460px]"><NameForm /></div>
            </section>

            <section className="mt-10 border-t-2 border-ink pt-4">
              <h2 className="text-[22px]">Your comments</h2>
              {!comments ? <div className="shimmer mt-4 h-20 bg-paper-2" /> : comments.length === 0 ? <p className="mt-3 text-[15px] text-muted">You have not commented yet.</p> : (
                <ol className="mt-3">
                  {comments.map((c) => <MyComment key={c.id} comment={c} highlight={c.id === appealId} onChanged={load} />)}
                </ol>
              )}
            </section>
          </div>

          <aside className="min-w-0 lg:col-span-5 lg:border-l lg:border-rule lg:pl-8">
            <section className="border-t-2 border-ink pt-4">
              <h2 className="text-[19px]">Your data</h2>
              <p className="mt-2 text-[15px] text-muted">Download everything we hold about your reader account: your profile, your comments, your reports and blocks, and the saved items, follows, For you tuning and streak kept with your account.</p>
              <a href="/api/v1/account/export" download="mirroractu-account.json" className={buttonClass({ variant: 'line', size: 'sm', className: 'mt-3 gap-2' })}><Download className="size-4" />Download my data</a>
            </section>
            <section className="mt-8 border-t border-rule pt-4">
              <h2 className="text-[19px]">Sign out</h2>
              <p className="mt-2 text-[15px] text-muted">Signs this device out. Your comments stay.</p>
              <Button variant="line" size="sm" className="mt-3 gap-2" onClick={() => signOut().then(() => navigate('/'))}><LogOut className="size-4" />Sign out</Button>
            </section>
            <DeleteAccount onDone={() => navigate('/')} />
            <p className="mt-8 text-[13.5px] text-muted">How we handle your account and comments is set out in the <TextLink to="/legal">privacy notice</TextLink> and the <TextLink to="/community">community guidelines</TextLink>.</p>
          </aside>
        </div>
      </Container>
    </>
  )
}

const STATUS: Record<OwnComment['status'], string> = { pending: 'Pending review', published: 'Published', rejected: 'Not published', removed: 'Removed by a moderator' }

function MyComment({ comment: c, highlight, onChanged }: { comment: Mine; highlight: boolean; onChanged: () => void }) {
  const [text, setText] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const canAppeal = (c.status === 'rejected' || c.status === 'removed') && !c.appealed
  return (
    <li id={`comment-${c.id}`} className={`border-t border-rule py-4 ${highlight ? 'bg-paper px-4' : ''}`}>
      <p className="flex flex-wrap items-center gap-x-2.5 text-[13px]">
        <b className={c.status === 'published' ? 'font-semibold' : 'font-semibold text-signal'}>{STATUS[c.status]}</b>
        <span className="text-muted">{timeAgo(c.createdAt)}</span>
        <span className="min-w-0 text-muted">
          on <Link to={c.status === 'published' ? `${c.page.path}?c=${c.id}#c${c.id}` : c.page.path} className="underline underline-offset-2 hover:text-ink">{c.page.title}</Link>
          {c.page.kind === 'headline' && <span>{c.page.outlet ? <>, a headline from<span translate="no">{` ${c.page.outlet}`}</span></> : ', a headline from another outlet'}</span>}
        </span>
      </p>
      <p className="mt-1.5 whitespace-pre-wrap break-words text-[15.5px] leading-relaxed">{c.body}</p>
      {c.reason && <p className="mt-2 text-[14px] text-muted"><b className="text-ink">Moderator’s reason:</b> {c.reason}</p>}
      {c.appealed && <p className="mt-2 text-[14px] text-muted">You appealed. A moderator will look again and email you if it is published.</p>}
      {canAppeal && (
        <form
          noValidate
          className="mt-3"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              await api(`/comments/${c.id}/appeal`, { body: { text } })
              onChanged()
            } catch (err) {
              setMessage(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
            } finally {
              setBusy(false)
            }
          }}
        >
          <label htmlFor={`appeal-${c.id}`} className="block text-sm font-semibold">Appeal this decision</label>
          <span className="block text-[13px] text-muted">Say why you think it follows the guidelines. You can appeal once.</span>
          <textarea id={`appeal-${c.id}`} rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} autoFocus={highlight} className="mt-1.5 w-full border border-ink/35 bg-white px-3 py-2.5 text-[15px]" />
          <button type="submit" disabled={busy} className={buttonClass({ size: 'sm', className: 'mt-2 disabled:opacity-60' })}>Send appeal</button>
          <p role="status" className="mt-2 min-h-5 text-sm text-signal">{message}</p>
        </form>
      )}
    </li>
  )
}

function DeleteAccount({ onDone }: { onDone: () => void }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  return (
    <section className="mt-8 border-t border-rule pt-4">
      <h2 className="text-[19px]">Delete your account</h2>
      <p className="mt-2 text-[15px] text-muted">Deletes your account, your comments and what is kept with your account (saved items, follows, For you tuning and streak) for good. The copies on this device stay until you erase them. Comments that others replied to stay as “[deleted]”, without your name, so the replies still make sense. Your morning email subscription, if any, is separate.</p>
      {!asking ? (
        <Button variant="line" size="sm" className="mt-3" onClick={() => setAsking(true)}>Delete my account</Button>
      ) : (
        <div role="alertdialog" aria-label="Delete your account?" className="mt-3 border-l-[3px] border-signal bg-paper px-4 py-3">
          <p className="text-[15px] font-semibold">Delete your account and comments? This cannot be undone.</p>
          <div className="mt-3 flex gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await api('/account/me', { method: 'DELETE', body: {} })
                  updateReader(null)
                  onDone()
                } catch (e) {
                  setMessage(e instanceof ApiError ? e.message : 'Something went wrong. Try again.')
                  setBusy(false)
                }
              }}
            >
              Yes, delete everything
            </Button>
            <Button size="sm" variant="line" onClick={() => setAsking(false)}>Keep my account</Button>
          </div>
          <p role="status" className="mt-2 min-h-5 text-sm text-signal">{message}</p>
        </div>
      )}
    </section>
  )
}
