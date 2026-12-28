import '@fontsource-variable/inter/opsz.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import { Safety } from './ui/Safety.tsx';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Safety>
      <App />
    </Safety>
  </StrictMode>,
);
import { downloadCourse, loadTerrain } from './store/courses.ts';
Object.assign(window, { downloadCourse, loadTerrain });
