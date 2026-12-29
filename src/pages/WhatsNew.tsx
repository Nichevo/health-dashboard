import { useState } from 'preact/hooks';
import { daysBetween, type IsoDate } from '../data/dates';

// "New in the app": each new way of looking at your data is listed once at the
// top of Insights, with a direct link, so it doesn't get lost. An item goes
// once you've opened it, after "Got it", or three weeks after it arrived.
// Which items you've seen is kept on this device only.

export interface NewThing { id: string; date: IsoDate; title: string; text: string; href: string; link: string }

export const NEW_THINGS: NewThing[] = [
  {
    id: 'targets',
    date: '2026-12-29',
    title: 'Targets for the year, with rewards',
    text: 'Set what you aim for: a weight by a date, a level to hold for some months, or days a week for anything you track. You see your own history while you pick a number, and get told when it does not fit. Rewards come from your Reward Centre, and every month can be looked back on.',
    href: '#/targets',
    link: 'Open Targets',
  },
  {
    id: 'mood-time-pages',
    date: '2026-12-29',
    title: 'Mood and time spent have their own pages',
    text: 'See your LifeHelper mood above your stress, and where your hours go from LifeData. Both put your better and lower days side by side from the first week on, before Findings has enough days to check anything.',
    href: '#/trends/mood',
    link: 'Open Mood',
  },
  {
    id: 'lifehelper-swap',
    date: '2026-12-29',
    title: 'Your LifeHelper mood, next to your health',
    text: 'The dashboard and LifeHelper can now swap days through Dropbox: your stress, recovery, HRV and readiness go there, and your average mood per day comes here. Findings then checks what goes with better and worse days. It takes a few steps to connect once, in Settings.',
    href: '#/setup',
    link: 'Open Settings',
  },
  {
    id: 'time-spent',
    date: '2026-12-28',
    title: 'How you spend your time, next to your health',
    text: 'LifeData can now send how many minutes a day went to Home, Work and your other groups. Findings then checks whether long or short days in each go with your sleep, weight, stress and the rest. It takes a few steps to connect once, in Settings.',
    href: '#/setup',
    link: 'Open Settings',
  },
  {
    id: 'days-activity',
    date: '2026-12-28',
    title: "Your day's activity has its own section",
    text: 'Habits, chores and comments now sit together, on Today and on the Data page. Tick a habit with one tap, or tap what you often write for a chore. "+ Add an activity" puts something new on the list whenever you like.',
    href: '#/today',
    link: 'Open Today',
  },
  {
    id: 'likely-numbers',
    date: '2026-12-28',
    title: 'Type your weight, and the rest fills in',
    text: 'Once your weight is in, body fat, water, muscle and the rest show in grey as your scale most likely has them, going by your own last weigh-ins. Put muscle right first and the others follow from it. Correct what differs, then tap Save: grey numbers are never saved by themselves. On Today they have their own button next to Weight.',
    href: '#/data',
    link: 'Open today\'s numbers',
  },
  {
    id: 'night-water',
    date: '2026-12-27',
    title: 'Water in the night',
    text: 'The wake-up check-in now asks how much water you drank during the night: none, sips, a glass, or 2+ glasses. Over time Findings can show what the thirsty nights have in common. It isn\'t added to the day\'s drinks.',
    href: '#/quick/checkin/morning',
    link: 'Open the wake-up check-in',
  },
  {
    id: 'supp-yesterday',
    date: '2026-12-27',
    title: 'Add a missed supplement to an earlier day',
    text: 'Supplements now has the same Yesterday / Today switch as Today. Go back a day, tap what you took and give the time. Tap one that\'s already there to change or delete it.',
    href: '#/supplements',
    link: 'Open Supplements',
  },
  {
    id: 'fast-walk',
    date: '2026-12-26',
    title: 'Fast walking counts towards Legs',
    text: 'Add "Fast-interval walk" to your routine and log the fast minutes: 15 of them are one session for Legs. Normal walking now shows beside Legs, but isn\'t counted, because studies find it does little for leg strength.',
    href: '#/exercise/move/fastwalk',
    link: 'See the fast-interval walk',
  },
  {
    id: 'yesterday',
    date: '2026-12-26',
    title: 'Go back to yesterday from Today',
    text: 'A switch at the top of Today opens yesterday, and the arrows go further back. You get the same list with that day\'s values and gaps, to fill in or put right. When yesterday has gaps, a line on Today says how many.',
    href: '#/today',
    link: 'Open Today',
  },
  {
    id: 'todo-learns',
    date: '2026-12-26',
    title: 'To do today shows your values and learns your times',
    text: 'Every answer, number and supplement shows on the list itself, and what isn\'t entered yet is a dashed button you fill in right there. It asks around the time you usually enter something, going by your last four weeks. What comes later, or what you only do some days, is folded away at the bottom.',
    href: '#/today',
    link: 'Open Today',
  },
  {
    id: 'phone-key',
    date: '2026-12-24',
    title: 'The widgets on your phone can use your own database',
    text: 'With the newest Android app and a key that you make once, the widgets, tiles and reminders save in your sheet and in your own database. Your phone also tells you when Oura and FatSecret didn\'t come in, instead of an email.',
    href: '#/setup/database',
    link: 'Open your own database',
  },
  {
    id: 'healthsync',
    date: '2026-12-24',
    title: 'Oura and FatSecret straight into your own database',
    text: 'The program on your computer that fetches these can now put them in your sheet and in your own database. Once it\'s connected, Status shows how its last run went and how many days of food are still to come.',
    href: '#/setup/database',
    link: 'Open your own database',
  },
  {
    id: 'database-leads',
    date: '2026-12-24',
    title: 'When your own database can take over',
    text: 'Settings now shows what still has to be true before the app can do without your sheet, such as two weeks without a miss. "Try it out" goes through everything the switch needs and leaves your sheet as it is. Your sheet leads until you say otherwise.',
    href: '#/setup/database',
    link: 'See how far it is',
  },
  {
    id: 'data-tables',
    date: '2026-12-24',
    title: 'Data: every table of your sheet',
    text: 'The Data page now opens all of your sheet: every column of Tracking, your drinks, fasts, check-ins and any other tab. Search, or tap a heading to sort and filter. Type over any cell, add or remove rows, and undo any of it. Paste rows or upload an Excel or CSV file, save what you see as Excel, and add columns of your own.',
    href: '#/data/t/Tracking',
    link: 'Open all of Tracking',
  },
  {
    id: 'data-page',
    date: '2026-12-24',
    title: 'Data: your daily numbers, easy to put right',
    text: 'Everything you type from the scale, with your chores and comments, one day at a time or many days at once. Type over any number, move or swap days that got mixed up, paste a block, and undo any of it. Days that look mixed up are marked. Open it from the menu, from "Weigh in" on Today, or in Track.',
    href: '#/data',
    link: 'Open Data',
  },
  {
    id: 'backup',
    date: '2026-12-23',
    title: 'Daily backup to Dropbox',
    text: 'Settings can now save a copy of your whole sheet to your own Dropbox the first time you open the dashboard each day: one for each weekday and one for each month. It needs a few minutes of setting up once.',
    href: '#/setup',
    link: 'Set it up in Settings',
  },
  {
    id: 'training-load',
    date: '2026-12-23',
    title: 'Training load per muscle group',
    text: 'Exercise has a Load tab: how much work your chest, shoulders, arms, back, core and legs got in the last 7 days against your usual week, and week by week.',
    href: '#/exercise/load',
    link: 'See your load',
  },
  {
    id: 'body-signals',
    date: '2026-12-23',
    title: 'Body signals in one line',
    text: 'Today now says how many of last night\'s signals (sleep score, time asleep, HRV, lowest heart rate, readiness) are in your usual range, and names the ones that aren\'t.',
    href: '#/today',
    link: 'See Today',
  },
  {
    id: 'offline-checkins',
    date: '2026-12-23',
    title: 'Check-ins without signal, and when logins run out',
    text: 'A check-in is now kept on the device and sent when you\'re back online, like drinks and fasts. Status, under Settings, shows when this device\'s dashboard login runs out.',
    href: '#/setup/status',
    link: 'Open Status',
  },
  {
    id: 'reviews',
    date: '2026-12-16',
    title: 'Reviews: week, month, quarter and year',
    text: 'All your reviews now live on one Reviews page, so Today stays short: the weekly summary and Sunday review, plus month, quarter and year reviews with month-by-month bars, goals, new findings and life events. Each longer review takes one optional "one thing for next ..." note, saved to the Reviews tab. Today keeps one Reviews line that says when a review is ready.',
    href: '#/reviews/month',
    link: 'Open Reviews',
  },
  {
    id: 'explore',
    date: '2026-11-30',
    title: 'Explore: compare any two',
    text: 'Pick any two measures, like steps and the next night\'s sleep score, and see them over time and as a scatter, with a plain sentence on how closely they move together. The Explore button sits at the top of Insights.',
    href: '#/explore',
    link: 'Open Explore',
  },
  {
    id: 'slow-changes',
    date: '2026-11-30',
    title: 'Slow changes',
    text: 'Insights now spots lasting steps up or down in HRV, heart rate, sleep, readiness and steps, good and bad, and says which week each started. The start is marked on the Heart and Sleep charts.',
    href: '#/insights',
    link: 'See Insights',
  },
  {
    id: 'day-why',
    date: '2026-11-30',
    title: 'Why was this day like this?',
    text: 'When sleep, HRV, heart rate or readiness is outside your usual, the one-day view now lists what you did the day before that your findings say moves it, how much each usually does, and how much is left unexplained.',
    href: '#/day',
    link: 'Open today',
  },
  {
    id: 'pins',
    date: '2026-11-30',
    title: 'Notes on charts',
    text: 'Daily charts on Weight, Sleep, Heart, Blood pressure and How you feel now mark the days you wrote a check-in note, tagged the day, or started or stopped a supplement. Tap the day to read it; tap a kind under the chart to hide it.',
    href: '#/trends/weight',
    link: 'See weight',
  },
  {
    id: 'sleep-debt',
    date: '2026-11-30',
    title: 'Sleep debt',
    text: "Sleep now keeps a running sleep debt over the last 14 nights, against a need taken from your own best-rested weeks. When it's 3 hours or more, your daily plan says so.",
    href: '#/trends/sleep',
    link: 'See sleep debt',
  },
  {
    id: 'weight-trend',
    date: '2026-11-30',
    title: 'Trend weight and real pace',
    text: 'Weight now has a smooth trend line through your weigh-ins, the pace it has really kept over 5 weeks, when that pace reaches your goal (with a likely range), and your daily energy use worked out from calories logged.',
    href: '#/trends/weight',
    link: 'See weight',
  },
  {
    id: 'normal-band',
    date: '2026-11-30',
    title: 'Your usual range on charts',
    text: "Sleep score, overnight HRV and lowest heart rate now shade the range that's normal for you, and ring nights outside it. The Sleep tile says if last night was usual.",
    href: '#/trends/heart',
    link: 'See heart, night by night',
  },
  {
    id: 'one-day',
    date: '2026-11-30',
    title: 'One day, everything',
    text: 'Any day on one page: sleep, eating, drinks, supplements, walks and check-ins on a 24-hour strip, then that day\'s numbers. Open it from the Day button at the top of Insights, "See the whole day" on Today or in Track, or "Open this day" under a chart. "Pick a day" jumps to any date.',
    href: '#/day',
    link: 'Open today',
  },
  {
    id: 'calendar',
    date: '2026-11-30',
    title: 'Calendar view',
    text: 'Sleep score, night-by-night heart, walking and fasting cards have a Chart / Calendar switch: a square per day, coloured against your usual or your target. Tap a square to open that day.',
    href: '#/trends/sleep',
    link: 'See the sleep calendar',
  },
  {
    id: 'timing',
    date: '2026-11-30',
    title: 'Sleep and eating timing',
    text: 'Weeks of nights and eating windows stacked noon to noon, so drift and late nights stand out, with how regular your sleep is and how much it shifts at weekends. On the Sleep and Fasting pages.',
    href: '#/trends/sleep',
    link: 'See your timing',
  },
  {
    id: 'evidence',
    date: '2026-11-30',
    title: 'The days behind a finding',
    text: 'Open any finding and tap "Show the days": every day of the last year as a dot, with and without the habit, and whether the effect shows the same day or a few days later.',
    href: '#/tests',
    link: 'Open your findings',
  },
  {
    id: 'glucose-curves',
    date: '2026-11-30',
    title: 'Glucose from your 5-minute readings',
    text: 'Your typical day (all sensor days folded onto one, overnight included), time in range, how steady it is, an estimated HbA1c, and the rise after each time you broke a fast.',
    href: '#/trends/glucose',
    link: 'See glucose',
  },
];

const SHOW_DAYS = 21;
const KEY = 'hd.seenNew';

function loadSeen(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; }
}
function saveSeen(ids: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* storage off: shows again next time */ }
}

export function unseenNew(today: IsoDate, seen = loadSeen()): NewThing[] {
  return NEW_THINGS.filter((n) => !seen.includes(n.id) && n.date <= today && daysBetween(n.date, today) < SHOW_DAYS);
}

export function WhatsNewCard({ today }: { today: IsoDate }) {
  const [seen, setSeen] = useState(loadSeen);
  const items = unseenNew(today, seen);
  if (!items.length) return null;
  const mark = (ids: string[]) => {
    const next = [...new Set([...seen, ...ids])];
    saveSeen(next);
    setSeen(next);
  };
  return (
    <div class="card new-card">
      <div class="between"><b>New in the app</b><button class="btn small-btn" onClick={() => mark(items.map((i) => i.id))}>Got it</button></div>
      {items.map((n) => (
        <a key={n.id} class="new-row" href={n.href} onClick={() => mark([n.id])}>
          <div style={{ fontWeight: 600 }}>{n.title}</div>
          <div class="small muted">{n.text}</div>
          <div class="small" style={{ fontWeight: 600, marginTop: '2px' }}>{n.link} ›</div>
        </a>
      ))}
    </div>
  );
}
