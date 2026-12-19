import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/app.css';
import { Providers } from '@/lib/providers';
import { ShopApp } from '@/shop/ShopApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      <ShopApp />
    </Providers>
  </StrictMode>,
);
