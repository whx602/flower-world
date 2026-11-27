import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 前端开发服务器；生产构建产物为静态站点，部署到 Cloudflare Pages。
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
