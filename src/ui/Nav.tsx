import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { doneCount, suppNow, todayTodo } from '../calc/today';
import { RightNow } from '../pages/TodayParts';
import { findingNews } from '../pages/useFindings';
import { unseenNew } from '../pages/WhatsNew';
import { IconData, IconExercise, IconInsights, IconPill, IconSettings, IconToday, IconTrack } from './icons';

// Bottom tabs on phones; an icon rail on mid-size screens; a labelled side
// menu with counts and a "Right now" block on wide screens. Five tabs:
// Track holds the fast and the day log, Insights holds Trends and Tests.
// The Data page has its own place where there's room; on phones it's under Track.

const items: { href: string; label: string; short?: string; Icon: () => preact.JSX.Element; match: string[] }[] = [
  { href: '#/today', label: 'Today', Icon: IconToday, match: ['today'] },
  { href: '#/track', label: 'Track', Icon: IconTrack, match: ['track', 'log', 'fast'] },
  { href: '#/supplements', label: 'Supplements', short: 'Supps', Icon: IconPill, match: ['supplements'] },
  { href: '#/exercise', label: 'Exercise', Icon: IconExercise, match: ['exercise'] },
  { href: '#/insights', label: 'Insights', Icon: IconInsights, match: ['insights', 'trends', 'tests', 'day', 'explore', 'reviews'] },
];

function useBadges(): Record<string, string> {
  const { model } = useApp();
  if (!model) return {};
  const today = todayIso();
  const hour = new Date().getHours();
  const out: Record<string, string> = {};
  const { done, total } = doneCount(todayTodo(model, today, hour));
  if (total > done) out.today = `${total - done} left`;
  const sn = suppNow(model, today, hour);
  if (sn && sn.view.due) out.supplements = `${sn.view.done} of ${sn.view.due}`;
  const news = findingNews(model, today).length + unseenNew(today).length;
  if (news) out.insights = `${news} new`;
  return out;
}

export function Nav({ route }: { route: string }) {
  const section = route.split('/')[0];
  const badges = useBadges();
  return (
    <nav class="nav" aria-label="Main">
      {items.map(({ href, label, short, Icon, match }) => (
        <a key={href} href={href} aria-current={match.includes(section) ? 'page' : undefined}>
          <Icon />
          <span class="nav-label">{short ? <><span class="label-short">{short}</span><span class="label-long">{label}</span></> : label}</span>
          {badges[match[0]] && <span class="nav-badge">{badges[match[0]]}</span>}
        </a>
      ))}
      <a class="data-link" href="#/data" aria-current={section === 'data' ? 'page' : undefined}>
        <IconData />
        <span class="nav-label">Data</span>
      </a>
      <div class="nav-now"><RightNow /></div>
      <a class="settings-link" href="#/setup" aria-current={section === 'setup' ? 'page' : undefined}>
        <IconSettings />
        <span class="nav-label">Settings</span>
      </a>
    </nav>
  );
}
