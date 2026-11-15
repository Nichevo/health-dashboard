import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import './styles.css';

render(<App />, document.getElementById('app')!);

const updateSW = registerSW({
  onNeedRefresh() {
    // A new version of the app is ready; apply it on the next quiet moment.
    if (document.visibilityState === 'hidden') updateSW(true);
    else document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && updateSW(true), { once: true });
  },
});
