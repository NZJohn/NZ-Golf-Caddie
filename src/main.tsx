import '@fontsource-variable/inter/opsz.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { outOfRoom } from './store/courses.ts';
import { App } from './ui/App.tsx';
import { Safety } from './ui/Safety.tsx';
import './ui/styles.css';
import { toast } from './ui/toast.tsx';

// Most things are saved as they are tapped, with nothing waiting to hear that it worked.
window.addEventListener('unhandledrejection', (e) => {
  if (outOfRoom(e.reason)) toast('That didn’t save. This phone is out of room.');
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Safety>
      <App />
    </Safety>
  </StrictMode>,
);
