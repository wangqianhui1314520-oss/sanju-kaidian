import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/app.css';
import { Providers } from '@/lib/providers';
import { TraceApp } from '@/trace/TraceApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      <TraceApp />
    </Providers>
  </StrictMode>,
);
