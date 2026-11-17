import { IconFast, IconLog, IconSettings, IconTests, IconToday, IconTrends } from './icons';

const items = [
  { href: '#/today', label: 'Today', Icon: IconToday, match: 'today' },
  { href: '#/log', label: 'Log', Icon: IconLog, match: 'log' },
  { href: '#/fast', label: 'Fast', Icon: IconFast, match: 'fast' },
  { href: '#/trends/weight', label: 'Trends', Icon: IconTrends, match: 'trends' },
  { href: '#/tests', label: 'Tests', Icon: IconTests, match: 'tests' },
];

export function Nav({ route }: { route: string }) {
  const section = route.split('/')[0];
  return (
    <nav class="nav" aria-label="Main">
      {items.map(({ href, label, Icon, match }) => (
        <a key={href} href={href} aria-current={section === match ? 'page' : undefined}>
          <Icon />
          {label}
        </a>
      ))}
      <a class="settings-link" href="#/setup" aria-current={section === 'setup' ? 'page' : undefined}>
        <IconSettings />
        Settings
      </a>
    </nav>
  );
}
