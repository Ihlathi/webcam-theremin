import './styles.css';
import { ThereminApp, type DebugState } from './app';

declare global {
  interface Window {
    __THEREMIN_DEBUG__?: {
      getState: () => DebugState;
      startDemo: () => void;
    };
  }
}

const app = new ThereminApp();
app.init();

if (import.meta.env.DEV) {
  window.__THEREMIN_DEBUG__ = {
    getState: () => app.getDebugState(),
    startDemo: () => app.startDemo(),
  };
}
