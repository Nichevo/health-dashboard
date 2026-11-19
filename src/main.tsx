import { render } from 'preact';
import './update';
import { App } from './app';
import './styles.css';

// Safari on iPad only shows a button's pressed look when a touch listener exists.
document.addEventListener('touchstart', () => {}, { passive: true });

render(<App />, document.getElementById('app')!);
