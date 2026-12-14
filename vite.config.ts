import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE_PATH = process.env.VITE_BASE_PATH?.trim() || (process.env.CF_PAGES ? '/' : '/hnue-quiz/');

function resolveBuildNumber(): string {
  const envBuild = process.env.VITE_BUILD_NUMBER?.trim();
  if (envBuild) {
    return envBuild;
  }
  try {
    let count = execSync('git rev-list --count HEAD', { encoding: 'utf8' }).trim();
    if (count === '1') {
      // Cloudflare Pages / CI uses shallow clone (--depth=1); unshallow to get true commit count
      try {
        execSync('git fetch --unshallow --quiet', { stdio: 'ignore' });
        count = execSync('git rev-list --count HEAD', { encoding: 'utf8' }).trim();
      } catch {
        // Fallback below if unshallow is unavailable
      }
    }
    if (count && count !== '1') {
      return count;
    }
    const sha = (
      process.env.CF_PAGES_COMMIT_SHA?.trim() ||
      execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
    ).slice(0, 7);
    if (sha) {
      return sha;
    }
    if (count) {
      return count;
    }
  } catch {
    // Fallback when git history is unavailable
  }
  return process.env.CF_PAGES_COMMIT_SHA?.trim().slice(0, 7) || 'local';
}

const buildNumber = resolveBuildNumber();

function githubPagesSpaPlugin() {
  return {
    name: 'github-pages-spa',
    closeBundle() {
      // Cloudflare Pages serves SPA fallback (index.html with HTTP 200) only when 404.html is absent
      if (process.env.CF_PAGES) return;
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
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@supabase/')) return 'supabase';
          if (id.includes('/katex/') || id.includes('\\katex\\')) return 'katex';
          if (
            id.includes('react-markdown') ||
            id.includes('remark-') ||
            id.includes('rehype-') ||
            id.includes('micromark') ||
            id.includes('mdast-') ||
            id.includes('hast-') ||
            id.includes('unified')
          ) {
            return 'markdown';
          }
          if (id.includes('mammoth') || id.includes('jszip')) return 'docx-mammoth';
          if (id.includes('jsqr') || id.includes('qrcode')) return 'qr-omr';
          if (id.includes('lucide-react')) return 'icons';
          if (
            id.includes('react-dom') ||
            id.includes('react-router') ||
            id.includes('/react/') ||
            id.includes('\\react\\')
          ) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
