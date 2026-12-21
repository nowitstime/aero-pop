import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function computeBuildId(): string {
  const sha = process.env.GITHUB_SHA;
  if (sha && sha.length >= 7) {
    return sha.slice(0, 7);
  }
  const iso = new Date().toISOString();
  return `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 16).replace(/:/g, '')}`;
}

function collectRelativeFiles(dir: string, baseDir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectRelativeFiles(full, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      results.push(`./${rel}`);
    }
  }
  return results.sort();
}

export default defineConfig(() => {
  const buildId = computeBuildId();

  return {
    base: process.env.BASE_PATH ?? './',
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'stamp-pwa-service-worker',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const swPath = path.join(distDir, 'sw.js');
          if (!fs.existsSync(swPath)) {
            return;
          }

          const assetFiles = collectRelativeFiles(path.join(distDir, 'assets'), distDir);
          const iconFiles = collectRelativeFiles(path.join(distDir, 'icons'), distDir);
          const precacheUrls = Array.from(
            new Set(['./', './index.html', './manifest.webmanifest', ...iconFiles, ...assetFiles])
          );

          const hash = crypto.createHash('sha256');
          for (const relUrl of ['./index.html', './manifest.webmanifest', ...assetFiles]) {
            const fullPath = path.join(distDir, relUrl.slice(2));
            if (fs.existsSync(fullPath)) {
              hash.update(relUrl);
              hash.update(fs.readFileSync(fullPath));
            }
          }
          const cacheVersion = `aero-pop-${hash.digest('hex').slice(0, 12)}`;

          const rawSw = fs.readFileSync(swPath, 'utf8');
          const stampedSw = rawSw
            .replace('__AERO_POP_CACHE_VERSION__', cacheVersion)
            .replace('__AERO_POP_PRECACHE_URLS__', JSON.stringify(precacheUrls, null, 2));
          fs.writeFileSync(swPath, stampedSw, 'utf8');
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
