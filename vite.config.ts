import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE_PATH = '/hnue-quiz/';

function resolveBuildNumber(): string {
  const envBuild = process.env.VITE_BUILD_NUMBER?.trim();
  if (envBuild) {
    return envBuild;
  }
  try {
    const count = execSync('git rev-list --count HEAD', { encoding: 'utf8' }).trim();
    if (count) {
      return count;
    }
  } catch {
    // Fallback when git history is unavailable
  }
  return 'local';
}

const buildNumber = resolveBuildNumber();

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
      }
      fs.writeFileSync(noJekyllFile, '');
    },
  };
}

export default defineConfig({
  base: BASE_PATH,
  define: {
    __BUILD_NUMBER__: JSON.stringify(buildNumber),
  },
  plugins: [react(), tailwindcss(), githubPagesSpaPlugin()],
});
