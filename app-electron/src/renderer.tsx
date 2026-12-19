import { createRoot } from 'react-dom/client';
import App from './App';
import './globals.css';

const container = document.getElementById('app');
if (!container) throw new Error('index.html has no #app element');
const root = createRoot(container);
root.render(<App />);
