import { useEffect, useState } from 'preact/hooks';
import { Suspense, lazy } from 'preact/compat';
import { AppProvider, useApp } from './state';
import { Nav } from './ui/Nav';
import { TodayPage } from './pages/Today';
import { LogPage } from './pages/Log';
import { FastPage } from './pages/Fast';
import { QuickPage } from './pages/Quick';
import { applyUpdate, onUpdateReady } from './update';

// Today, Log, Fast and the quick actions load with the app; the bigger pages
// load the first time you open them (from the phone's cache, so it's quick).
const InsightsPage = lazy(() => import('./pages/Insights').then((m) => m.InsightsPage));
const ExercisePage = lazy(() => import('./pages/Exercise').then((m) => m.ExercisePage));
const SupplementsPage = lazy(() => import('./pages/Supplements').then((m) => m.SupplementsPage));
const StatusPage = lazy(() => import('./pages/Status').then((m) => m.StatusPage));
const DatabasePage = lazy(() => import('./pages/Database').then((m) => m.DatabasePage));
const SetupPage = lazy(() => import('./pages/Setup').then((m) => m.SetupPage));
const TestsPage = lazy(() => import('./pages/Tests').then((m) => m.TestsPage));
const DayPage = lazy(() => import('./pages/Day').then((m) => m.DayPage));
const ExplorePage = lazy(() => import('./pages/Explore').then((m) => m.ExplorePage));
const ReviewsPage = lazy(() => import('./pages/Reviews').then((m) => m.ReviewsPage));
const TargetsPage = lazy(() => import('./pages/Targets').then((m) => m.TargetsPage));
const TrendsPage = lazy(() => import('./pages/Trends').then((m) => m.TrendsPage));
const DataPage = lazy(() => import('./pages/Data').then((m) => m.DataPage));

/** The route, and how many times one was opened: the same shortcut twice in a row is two visits. */
function useRoute(): { route: string; visit: number } {
  const read = () => location.hash.replace(/^#\/?/, '') || 'today';
  const [at, setAt] = useState(() => ({ route: read(), visit: 0 }));
  useEffect(() => {
    const on = () => {
      setAt((a) => ({ route: read(), visit: a.visit + 1 }));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return at;
}

function Router() {
  const { route, visit } = useRoute();
  const { config, toastMsg } = useApp();
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => onUpdateReady(setUpdateReady), []);
  // Query strings (#/tests/new?again=s1) are read by the page itself, not the path.
  const [section, ...rest] = route.split('?')[0].split('/');
  const needsSetup = !config.healthSheetId;
  let page;
  if (!needsSetup && section === 'setup' && rest[0] === 'status') page = <StatusPage />;
  else if (!needsSetup && section === 'setup' && rest[0] === 'database') page = <DatabasePage />;
  else if (needsSetup || section === 'setup') page = <SetupPage />;
  else if (section === 'log' || section === 'track') page = <LogPage date={rest[0]} />;
  else if (section === 'data') page = <DataPage sub={rest[0]} arg={rest[1]} />;
  else if (section === 'exercise') page = <ExercisePage sub={rest[0]} arg={rest[1]} />;
  else if (section === 'insights') page = <InsightsPage />;
  else if (section === 'fast') page = <FastPage sub={rest[0]} arg={rest[1]} />;
  else if (section === 'quick') page = <QuickPage key={visit} sub={rest[0]} arg={rest[1]} />;
  else if (section === 'supplements') page = <SupplementsPage sub={rest[0]} rest={rest.slice(1)} />;
  else if (section === 'day') page = <DayPage date={rest[0]} />;
  else if (section === 'explore') page = <ExplorePage />;
  else if (section === 'reviews') page = <ReviewsPage kind={rest[0]} />;
  else if (section === 'targets') page = <TargetsPage sub={rest[0]} />;
  else if (section === 'trends') page = <TrendsPage topic={rest[0] || 'weight'} />;
  else if (section === 'tests') page = <TestsPage sub={rest[0]} />;
  else page = <TodayPage date={section === 'today' ? rest[0] : undefined} />;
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
        <Suspense fallback={<div class="card muted" style={{ marginTop: 16 }}>Loading…</div>}>{page}</Suspense>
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
