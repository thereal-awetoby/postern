import { createRoot } from 'react-dom/client';
import { App } from './App';
import { DESK, prepare } from './lib/network';
import './styles.css';

if (DESK) {
  prepare();
  // This is needed when a wallet connects, and prepare() says why it is loaded now.
  void import('./lib/live').catch(() => {});
}
createRoot(document.getElementById('root')!).render(<App />);
