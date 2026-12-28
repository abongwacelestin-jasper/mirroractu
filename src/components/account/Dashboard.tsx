/**
 * "Your reading": the reader's own figures and charts, on /account, signed in or not.
 *
 * Every number comes from a record that exists (src/components/account/activity.ts) and says
 * where that record is kept: in this browser, with the account, or both. A chart with nothing
 * behind it is replaced by a line saying so and a way to start; no series is ever made up.
 */
import React from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'

import { type Activity, byWeek, useActivity } from '@/components/account/activity'
import { type Part, PartsBar, RankBars, StreakCalendar, WeekColumns } from '@/components/account/charts'
import { TextLink } from '@/components/ui'
import { getCategory } from '@/data'
import { useFollowedSections, useHiddenOutlets } from '@/lib/store'

export type DatedComment = { status: 'pending' | 'published' | 'rejected' | 'removed'; createdAt: string }

type Kept = 'browser' | 'account' | 'both'
const KEPT: Record<Kept, string> = { browser: 'Kept in this browser', account: 'Kept with your account', both: 'Kept in this browser and with your account' }

/** Where a figure is kept, as a small label. */
function Where({ kept, className = '' }: { kept: Kept; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] text-muted ${className}`}>
      <span aria-hidden="true" className="inline-flex flex-none gap-[2px]">
        {kept !== 'account' && <span className="inline-block size-[7px] border border-ink" />}
        {kept !== 'browser' && <span className="inline-block size-[7px] bg-ink" />}
      </span>
      {KEPT[kept]}
    </span>
  )
}

function Stat({ label, value, note, kept, to }: { label: string; value: React.ReactNode; note?: React.ReactNode; kept: Kept; to?: string }) {
  return (
    <div className="flex min-w-0 flex-col border-t border-rule py-3.5 pr-3">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="m-0 mt-1 flex-1">
        <span className="block text-[clamp(30px,3vw,40px)] font-bold leading-none tracking-[-0.035em] tabular-nums">
          {to ? <Link to={to} className="decoration-signal decoration-2 underline-offset-[6px] hover:underline">{value}</Link> : value}
        </span>
        {note && <span className="mt-1.5 block text-[13px] leading-snug text-muted">{note}</span>}
      </dd>
      <Where kept={kept} className="mt-2" />
    </div>
  )
}

function Panel({ title, kept, note, children, className = '' }: { title: string; kept: Kept; note?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 border-t-2 border-ink pt-3 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-[18px] tracking-[-0.015em]">{title}</h3>
        <Where kept={kept} />
      </div>
      {note && <p className="mt-1 max-w-[64ch] text-[13.5px] leading-snug text-muted">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** In place of a chart that has no data: what is missing, and how it starts. */
function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="border-l-[3px] border-rule-strong bg-paper px-4 py-3 text-[14.5px] leading-snug">{children}</p>
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const score = (n: number) => n.toFixed(1)

export function Dashboard({ signedIn, comments }: { signedIn: boolean; comments: DatedComment[] | null }) {
  const a = useActivity()
  const synced: Kept = signedIn ? 'both' : 'browser'
  const savedInWeeks = a.savedWeeks.reduce((n, k) => n + k.value, 0)

  return (
    <section aria-labelledby="your-reading">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <span aria-hidden="true" className="mb-2 block h-[3px] w-10 bg-ink" />
          <h2 id="your-reading" className="text-[clamp(26px,2.6vw,36px)] font-bold tracking-[-0.03em]">Your reading</h2>
        </div>
        <p className="max-w-[52ch] text-[13.5px] leading-snug text-muted">
          {signedIn
            ? 'Counted from what this browser keeps and what is kept with your account. Each figure says which. Nothing here comes from readership measurement.'
            : 'Counted in this browser, from what it already keeps. None of it is sent to us while you are signed out, and nothing here comes from readership measurement.'}
        </p>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-x-5 border-b border-rule md:grid-cols-4 lg:gap-x-8">
        <Stat label="Stories and headlines opened" value={a.opened} note={a.perDay !== null ? `${a.perDay} for each day you visited` : 'Counted each time you open one'} kept="browser" />
        <Stat label="Days visited" value={a.days} note="Separate days this browser opened MirrorActu" kept="browser" />
        <Stat
          label="For you streak"
          value={a.streak.days}
          note={a.streak.days > 0 ? `${a.streak.days === 1 ? 'day' : 'days'} in a row. Longest: ${a.streak.best}` : a.streak.best > 0 ? `No run today. Longest: ${plural(a.streak.best, 'day', 'days')}` : 'Days in a row you opened For you'}
          kept={synced}
          to="/for-you"
        />
        <Stat label="Saved" value={a.saved.total} note={a.saved.total ? `${plural(a.saved.headlines, 'headline', 'headlines')}, ${plural(a.saved.stories, 'story', 'stories')}` : 'Stories and headlines you keep for later'} kept={synced} to="/saved" />
        <Stat label="Liked" value={a.liked.total} note={a.liked.disliked ? `and ${plural(a.liked.disliked, 'headline', 'headlines')} disliked` : 'Stories and headlines'} kept="browser" />
        <FollowStat kept={synced} />
        <HiddenStat />
        {signedIn ? (
          <Stat label="Comments" value={comments ? comments.length : '…'} note={comments ? (comments.length ? `${comments.filter((c) => c.status === 'published').length} published` : 'Nothing posted yet') : 'Loading'} kept="account" />
        ) : (
          <Stat label="Comments" value="–" note="Commenting needs an account" kept="account" />
        )}
      </dl>

      <div className="mt-9 grid gap-x-8 gap-y-9 lg:grid-cols-12">
        <Panel
          className="lg:col-span-7"
          title="Headlines you saved, week by week"
          kept={synced}
          note="The last 8 weeks, from the date on each saved headline. One you removed since is not counted: its date went with it. Our own stories carry no save date, so they are in the total above and not here."
        >
          {a.saved.headlines === 0 ? (
            <Nothing>No saved headlines yet. Press Save on a headline and it is dated from that moment. <TextLink to="/">Go to the front page</TextLink></Nothing>
          ) : savedInWeeks === 0 ? (
            <Nothing>Nothing saved in the last 8 weeks. Your {plural(a.saved.headlines, 'saved headline is', 'saved headlines are')} older than that. <TextLink to="/saved">Open Saved</TextLink></Nothing>
          ) : (
            <WeekColumns weeks={a.savedWeeks} unit={['headline saved', 'headlines saved']} />
          )}
        </Panel>

        <Panel className="lg:col-span-5" title="For you streak, the last four weeks" kept={synced} note="Only the current run of days is kept, with its last day and your longest run. Days before the run began are not recorded.">
          <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
            <StreakCalendar days={a.streakCalendar} summary={streakSentence(a)} />
            <dl className="m-0 grid min-w-[9rem] flex-1 grid-cols-2 gap-x-6 gap-y-3 text-[13px] sm:grid-cols-1">
              <div><dt className="text-muted">Current run</dt><dd className="m-0 text-[22px] font-bold tabular-nums tracking-[-0.02em]">{plural(a.streak.days, 'day', 'days')}</dd></div>
              <div><dt className="text-muted">Longest run</dt><dd className="m-0 text-[22px] font-bold tabular-nums tracking-[-0.02em]">{plural(a.streak.best, 'day', 'days')}</dd></div>
              {a.streak.days === 0 && <p className="col-span-2 text-[13.5px] sm:col-span-1"><TextLink to="/for-you">Open For you</TextLink> today to start a run.</p>}
            </dl>
          </div>
        </Panel>

        <Panel
          className="lg:col-span-4"
          title="Desks you read most"
          kept={synced}
          note="For you's score for each desk, from what you open, like, save and discuss there, or set yourself. From −20 to 20; it fades by half every two weeks."
        >
          {a.desks.more.length ? (
            <>
              <RankBars rows={a.desks.more.slice(0, 7)} max={20} format={score} label="Desks, by For you score" />
              {a.desks.less.length > 0 && <p className="mt-3 text-[13.5px] text-muted">Shown less: {a.desks.less.map((d) => d.name).join(', ')}.</p>}
            </>
          ) : (
            <Nothing>For you has learned nothing about desks in this browser yet. It learns as you open, like and save there. <TextLink to="/for-you">Open For you</TextLink></Nothing>
          )}
        </Panel>

        <Panel className="lg:col-span-4" title="Outlets you read most" kept={synced} note="The same score, for each outlet whose headlines you open, like or save in For you.">
          {a.outlets.more.length ? (
            <>
              <RankBars rows={a.outlets.more.slice(0, 7)} max={20} format={score} label="Outlets, by For you score" />
              {a.outlets.less.length > 0 && <p className="mt-3 text-[13.5px] text-muted">Shown less: <span translate="no">{a.outlets.less.slice(0, 6).map((d) => d.name).join(', ')}</span>.</p>}
            </>
          ) : (
            <Nothing>No outlet has a score yet. Open or like a headline in For you and its outlet appears here. <TextLink to="/for-you">Open For you</TextLink></Nothing>
          )}
        </Panel>

        <Panel className="lg:col-span-4" title="Saved headlines, by outlet" kept={synced} note="How many of the headlines you keep came from each outlet.">
          {a.savedOutlets.length ? (
            <RankBars rows={a.savedOutlets.slice(0, 7)} label="Saved headlines, by outlet" />
          ) : (
            <Nothing>Nothing to count yet: you have no saved headlines. <TextLink to="/">Find one to save</TextLink></Nothing>
          )}
        </Panel>

        {signedIn && <CommentCharts comments={comments} />}
      </div>

      <Lists kept={synced} />
    </section>
  )
}

function streakSentence(a: Activity) {
  if (a.streak.days > 0) return `You have opened For you ${plural(a.streak.days, 'day', 'days')} in a row, up to ${new Date(`${a.streak.last}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}. Your longest run is ${plural(a.streak.best, 'day', 'days')}.`
  return a.streak.best > 0 ? `No run at the moment. Your longest run is ${plural(a.streak.best, 'day', 'days')}.` : 'No run yet.'
}

function FollowStat({ kept }: { kept: Kept }) {
  const [follows] = useFollowedSections()
  const known = follows.filter((id) => getCategory(id))
  return <Stat label="Desks followed" value={known.length} note={known.length ? known.slice(0, 3).map((id) => getCategory(id)!.name).join(', ') + (known.length > 3 ? ` and ${known.length - 3} more` : '') : 'Follow a desk on its page'} kept={kept} />
}
function HiddenStat() {
  const [hidden] = useHiddenOutlets()
  return <Stat label="Outlets hidden" value={hidden.length} note={hidden.length ? 'Left out of every list of headlines' : 'None: you see every outlet'} kept="browser" />
}

/** Comments over time and by status, from the account's own list (GET /account/comments). */
function CommentCharts({ comments }: { comments: DatedComment[] | null }) {
  if (!comments) return <div aria-hidden="true" className="shimmer h-40 bg-paper-2 lg:col-span-12" />
  const weeks = byWeek(comments.map((c) => Date.parse(c.createdAt)))
  const inWeeks = weeks.reduce((n, k) => n + k.value, 0)
  const count = (s: DatedComment['status']) => comments.filter((c) => c.status === s).length
  const parts: Part[] = [
    { name: 'Published', value: count('published'), tone: 'ink' },
    { name: 'Pending review', value: count('pending'), tone: 'mid' },
    { name: 'Not published', value: count('rejected'), tone: 'signal' },
    { name: 'Removed by a moderator', value: count('removed'), tone: 'pale' },
  ]
  return (
    <>
      <Panel className="lg:col-span-7" title="Comments you posted, week by week" kept="account" note="The last 8 weeks, from the time on each comment. A comment you deleted is not counted.">
        {comments.length === 0 ? (
          <Nothing>You have not commented yet. The discussion is under each story and headline. <TextLink to="/community">Community guidelines</TextLink></Nothing>
        ) : inWeeks === 0 ? (
          <Nothing>No comments in the last 8 weeks. Your {plural(comments.length, 'comment is', 'comments are')} older than that, and listed below.</Nothing>
        ) : (
          <WeekColumns weeks={weeks} unit={['comment posted', 'comments posted']} />
        )}
      </Panel>
      <Panel className="lg:col-span-5" title="Where your comments stand" kept="account" note={comments.length >= 200 ? 'Your 200 most recent comments.' : 'Every comment you posted and have not deleted.'}>
        {comments.length ? <PartsBar parts={parts} label="Comments by status" /> : <Nothing>Nothing to show until you post a comment.</Nothing>}
      </Panel>
    </>
  )
}

/** Followed desks and hidden outlets, each with the control that undoes it. */
function Lists({ kept }: { kept: Kept }) {
  const [follows, toggleFollow] = useFollowedSections()
  const [hidden, , unhide] = useHiddenOutlets()
  const desks = follows.filter((id) => getCategory(id))
  const chip = 'inline-flex items-center gap-1 rounded-full border border-rule-strong py-1 pl-3.5 pr-1 text-[14px]'
  const remove = 'flex size-8 items-center justify-center rounded-full text-muted transition-colors duration-150 hover:bg-ink/5 hover:text-ink'
  return (
    <div className="mt-9 grid gap-x-8 gap-y-9 lg:grid-cols-12">
      <Panel className="lg:col-span-6" title="Desks you follow" kept={kept} note="Followed desks come first in the masthead and weigh more in For you.">
        {desks.length ? (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {desks.map((id) => (
              <li key={id} className={chip}>
                <Link to={`/${id}`} className="font-semibold decoration-signal decoration-2 underline-offset-4 hover:underline">{getCategory(id)!.name}</Link>
                <button type="button" onClick={() => toggleFollow(id)} aria-label={`Stop following ${getCategory(id)!.name}`} className={remove}><X className="size-4" /></button>
              </li>
            ))}
          </ul>
        ) : (
          <Nothing>You follow no desk yet. Open a desk and press Follow on its page.</Nothing>
        )}
      </Panel>
      <Panel className="lg:col-span-6" title="Outlets you hid" kept="browser" note="Their headlines are left out of every list. Removing one here shows it again.">
        {hidden.length ? (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {hidden.map((name) => (
              <li key={name} className={chip}>
                <span translate="no" className="font-semibold">{name}</span>
                <button type="button" onClick={() => unhide(name)} aria-label={`Show ${name} again`} className={remove}><X className="size-4" /></button>
              </li>
            ))}
          </ul>
        ) : (
          <Nothing>No outlet is hidden. To hide one, open the menu on any of its headlines.</Nothing>
        )}
      </Panel>
    </div>
  )
}
