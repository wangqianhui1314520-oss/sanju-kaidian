import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/app.css';
import { Providers } from '@/lib/providers';
import { StudioApp } from '@/studio/StudioApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      <StudioApp />
    </Providers>
  </StrictMode>,
);
