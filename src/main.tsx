import { createRoot } from 'react-dom/client';
import { App } from './components/App';
import { startEngine } from './stats/engine';
import './styles.css';
import { startTheme } from './model/prefs';

startEngine();
startTheme();
createRoot(document.getElementById('root')!).render(<App />);
