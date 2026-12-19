import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// 多入口 MPA：每个页面一个 HTML、一个独立入口，产物是纯静态文件，
// 由项目根目录的 serve_next.py 托管（接口仍走 server.py 的实现）。
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 8841,
    proxy: {
      '/api': 'http://127.0.0.1:8830',
      '/img': 'http://127.0.0.1:8830',
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    emptyOutDir: true,
    // CSP 是 script-src 'self'，不能往 HTML 里塞内联脚本；现代浏览器都支持 modulepreload，不需要垫片。
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        studio: 'index.html',
        shop: 'shop.html',
        market: 'market.html',
        admin: 'admin.html',
        trace: 'trace.html',
        notfound: '404.html',
      },
    },
  },
});
