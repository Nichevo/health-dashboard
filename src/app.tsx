import { useEffect, useState } from 'preact/hooks';
import { AppProvider, useApp } from './state';
import { Nav } from './ui/Nav';
import { TodayPage } from './pages/Today';
import { LogPage } from './pages/Log';
import { TrendsPage } from './pages/Trends';
import { TestsPage } from './pages/Tests';
import { SetupPage } from './pages/Setup';
import { StatusPage } from './pages/Status';
import { FastPage } from './pages/Fast';
import { SupplementsPage } from './pages/Supplements';
import { QuickPage } from './pages/Quick';
import { ExercisePage } from './pages/Exercise';
import { InsightsPage } from './pages/Insights';
import { applyUpdate, onUpdateReady } from './update';

function useRoute(): string {
  const read = () => location.hash.replace(/^#\/?/, '') || 'today';
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => {
      setRoute(read());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

function Router() {
  const route = useRoute();
  const { config, toastMsg } = useApp();
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => onUpdateReady(setUpdateReady), []);
  // Query strings (#/tests/new?again=s1) are read by the page itself, not the path.
  const [section, ...rest] = route.split('?')[0].split('/');
  const needsSetup = !config.healthSheetId;
  let page;
  if (!needsSetup && section === 'setup' && rest[0] === 'status') page = <StatusPage />;
  else if (needsSetup || section === 'setup') page = <SetupPage />;
  else if (section === 'log' || section === 'track') page = <LogPage date={rest[0]} />;
  else if (section === 'exercise') page = <ExercisePage sub={rest[0]} arg={rest[1]} />;
  else if (section === 'insights') page = <InsightsPage />;
  else if (section === 'fast') page = <FastPage sub={rest[0]} arg={rest[1]} />;
  else if (section === 'quick') page = <QuickPage sub={rest[0]} />;
  else if (section === 'supplements') page = <SupplementsPage sub={rest[0]} rest={rest.slice(1)} />;
  else if (section === 'trends') page = <TrendsPage topic={rest[0] || 'weight'} />;
  else if (section === 'tests') page = <TestsPage sub={rest[0]} />;
  else page = <TodayPage />;
  return (
    <div class="shell">
      {!needsSetup && <Nav route={route} />}
      <main class="main">
        {updateReady && (
          <div class="update-bar" role="status">
            <span>A new version of the app is ready.</span>
            <button class="btn primary" onClick={() => applyUpdate()}>Update now</button>
          </div>
        )}
        {page}
      </main>
      {toastMsg && <div class="toast" role="status">{toastMsg}</div>}
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <Router />
    </AppProvider>
  );
}
