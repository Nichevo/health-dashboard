import { useApp } from '../state';
import { todayIso } from '../data/dates';
import { doneCount, suppNow, todayTodo } from '../calc/today';
import { RightNow } from '../pages/TodayParts';
import { findingNews } from '../pages/useFindings';
import { IconFast, IconLog, IconPill, IconSettings, IconTests, IconToday, IconTrends } from './icons';

// Bottom tabs on phones; an icon rail on mid-size screens; a labelled side
// menu with counts and a "Right now" block on wide screens. Supplements only
// appears from the rail up, so the phone keeps its five tabs.

const items = [
  { href: '#/today', label: 'Today', Icon: IconToday, match: 'today' },
  { href: '#/log', label: 'Log', Icon: IconLog, match: 'log' },
  { href: '#/fast', label: 'Fast', Icon: IconFast, match: 'fast' },
  { href: '#/supplements', label: 'Supplements', Icon: IconPill, match: 'supplements', wideOnly: true },
  { href: '#/trends/weight', label: 'Trends', Icon: IconTrends, match: 'trends' },
  { href: '#/tests', label: 'Tests', Icon: IconTests, match: 'tests' },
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
  const news = findingNews(model, today).length;
  if (news) out.tests = `${news} new`;
  return out;
}

export function Nav({ route }: { route: string }) {
  const section = route.split('/')[0];
  const badges = useBadges();
  return (
    <nav class="nav" aria-label="Main">
      {items.map(({ href, label, Icon, match, wideOnly }) => (
        <a key={href} href={href} class={wideOnly ? 'wide-only' : undefined} aria-current={section === match ? 'page' : undefined}>
          <Icon />
          <span class="nav-label">{label}</span>
          {badges[match] && <span class="nav-badge">{badges[match]}</span>}
        </a>
      ))}
      <div class="nav-now"><RightNow /></div>
      <a class="settings-link" href="#/setup" aria-current={section === 'setup' ? 'page' : undefined}>
        <IconSettings />
        <span class="nav-label">Settings</span>
      </a>
    </nav>
  );
}
