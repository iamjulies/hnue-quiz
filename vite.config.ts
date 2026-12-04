import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

const BASE_PATH = '/hnue-quiz/';
const STATIC_SPA_ROUTES = [
  'homepage',
  'courses',
  'notes',
  'create',
  'dashboard',
  'user/profile',
  'login',
];

function githubPagesSpaPlugin() {
  return {
    name: 'github-pages-spa',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const indexFile = path.join(distDir, 'index.html');
      const notFoundFile = path.join(distDir, '404.html');
      const noJekyllFile = path.join(distDir, '.nojekyll');
      if (fs.existsSync(indexFile)) {
        fs.copyFileSync(indexFile, notFoundFile);
        for (const route of STATIC_SPA_ROUTES) {
          const routeDir = path.join(distDir, route);
          fs.mkdirSync(routeDir, { recursive: true });
          fs.copyFileSync(indexFile, path.join(routeDir, 'index.html'));
        }
      }
      fs.writeFileSync(noJekyllFile, '');
    },
  };
}

export default defineConfig({
  base: BASE_PATH,
  plugins: [react(), tailwindcss(), githubPagesSpaPlugin()],
});
