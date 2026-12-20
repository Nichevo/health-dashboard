import { jsx as _jsx } from "preact/jsx-runtime";
import { render } from 'preact';
import './update';
import { App } from './app';
import './styles.css';
// Safari on iPad only shows a button's pressed look when a touch listener exists.
document.addEventListener('touchstart', () => { }, { passive: true });
// Ask the browser to keep the app's saved data (cached sheet, queued taps)
// even when the phone is low on space. Installed apps are usually allowed.
void navigator.storage?.persist?.().catch(() => false);
render(_jsx(App, {}), document.getElementById('app'));
