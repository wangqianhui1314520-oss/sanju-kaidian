import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/app.css';
import { Providers } from '@/lib/providers';
import { MarketApp } from '@/market/MarketApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      <MarketApp />
    </Providers>
  </StrictMode>,
);
