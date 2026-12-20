import { jsx as _jsx, jsxs as _jsxs } from "preact/jsx-runtime";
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
const SetupPage = lazy(() => import('./pages/Setup').then((m) => m.SetupPage));
const TestsPage = lazy(() => import('./pages/Tests').then((m) => m.TestsPage));
const DayPage = lazy(() => import('./pages/Day').then((m) => m.DayPage));
const ExplorePage = lazy(() => import('./pages/Explore').then((m) => m.ExplorePage));
const ReviewsPage = lazy(() => import('./pages/Reviews').then((m) => m.ReviewsPage));
const TrendsPage = lazy(() => import('./pages/Trends').then((m) => m.TrendsPage));
function useRoute() {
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
    if (!needsSetup && section === 'setup' && rest[0] === 'status')
        page = _jsx(StatusPage, {});
    else if (needsSetup || section === 'setup')
        page = _jsx(SetupPage, {});
    else if (section === 'log' || section === 'track')
        page = _jsx(LogPage, { date: rest[0] });
    else if (section === 'exercise')
        page = _jsx(ExercisePage, { sub: rest[0], arg: rest[1] });
    else if (section === 'insights')
        page = _jsx(InsightsPage, {});
    else if (section === 'fast')
        page = _jsx(FastPage, { sub: rest[0], arg: rest[1] });
    else if (section === 'quick')
        page = _jsx(QuickPage, { sub: rest[0], arg: rest[1] });
    else if (section === 'supplements')
        page = _jsx(SupplementsPage, { sub: rest[0], rest: rest.slice(1) });
    else if (section === 'day')
        page = _jsx(DayPage, { date: rest[0] });
    else if (section === 'explore')
        page = _jsx(ExplorePage, {});
    else if (section === 'reviews')
        page = _jsx(ReviewsPage, { kind: rest[0] });
    else if (section === 'trends')
        page = _jsx(TrendsPage, { topic: rest[0] || 'weight' });
    else if (section === 'tests')
        page = _jsx(TestsPage, { sub: rest[0] });
    else
        page = _jsx(TodayPage, {});
    return (_jsxs("div", { class: "shell", children: [!needsSetup && _jsx(Nav, { route: route }), _jsxs("main", { class: "main", children: [updateReady && (_jsxs("div", { class: "update-bar", role: "status", children: [_jsx("span", { children: "A new version of the app is ready." }), _jsx("button", { class: "btn primary", onClick: () => applyUpdate(), children: "Update now" })] })), _jsx(Suspense, { fallback: _jsx("div", { class: "card muted", style: { marginTop: 16 }, children: "Loading\u2026" }), children: page })] }), toastMsg && _jsx("div", { class: "toast", role: "status", children: toastMsg })] }));
}
export function App() {
    return (_jsx(AppProvider, { children: _jsx(Router, {}) }));
}
