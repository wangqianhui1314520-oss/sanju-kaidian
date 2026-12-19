import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/app.css';
import { Providers } from '@/lib/providers';
import { NotFound } from '@/notfound/NotFound';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      <NotFound />
    </Providers>
  </StrictMode>,
);
