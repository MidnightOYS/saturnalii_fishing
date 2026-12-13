import { defineConfig } from 'vite';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';

const { copyScene, prepareBundledFishingScene } = createRequire(import.meta.url)('./scripts/import-acoustic-fishing.cjs') as {
  copyScene(source: string, destination: string): void;
  prepareBundledFishingScene(destination: string): Promise<string>;
};
const acousticOverride = '.generated/acoustic-fishing.html';
// Each dev server owns its HTML. Windows can keep a previously streamed file locked.
const bundledAcousticScene = `.generated/bundled-acoustic-fishing-${randomUUID()}.html`;
const acousticEntry = 'visual-v2/acoustic-fishing/index.html';

const waterEntries: Record<string, string> = {
  'water-demo': 'water',
  'watercolor-demo': 'watercolor',
  'water-lab': 'water-lab',
  'water-layers': 'water-layers',
  'water-collection': 'water-collection',
};

export default defineConfig(({ mode }) => {
  const demo = waterEntries[mode];
  const visual = mode === 'visual-v2';
  let preparingScene: Promise<string> | undefined;
  function acousticScene() {
    if (existsSync(acousticOverride)) return Promise.resolve(acousticOverride);
    preparingScene ??= prepareBundledFishingScene(bundledAcousticScene).catch(error => {
      preparingScene = undefined;
      throw error;
    });
    return preparingScene;
  }
  return {
    base: './',
    plugins: visual ? [{
      name: 'acoustic-fishing-scene',
      configureServer(server) {
        server.httpServer?.once('close', () => {
          // A manual override is never assigned to preparingScene.
          void preparingScene?.then(file => unlink(file)).catch(error => {
            server.config.logger.warn(`Could not release the fishing preview: ${error}`);
          });
        });
        server.middlewares.use('/' + acousticEntry, (_request, response, next) => {
          void acousticScene().then(source => {
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.setHeader('Content-Length', statSync(source).size);
            createReadStream(source).on('error', next).pipe(response);
          }).catch(next);
        });
      },
      async writeBundle(output) {
        if (!output.dir) return;
        // A running dev server may still be streaming its cached HTML on
        // Windows. Build the bundled scene directly in the output directory.
        const destination = resolve(output.dir, acousticEntry);
        mkdirSync(dirname(destination), { recursive: true });
        if (existsSync(acousticOverride)) copyScene(acousticOverride, destination);
        else await prepareBundledFishingScene(destination);
      },
    }] : [],
    publicDir: visual ? 'visual-v2-public' : 'public',
    server: { fs: { allow: ['..'] } },
    build: {
      license: { fileName: 'third-party-licenses.md' },
      chunkSizeWarningLimit: 600,
      ...(visual && { outDir: 'dist/visual-v2', rolldownOptions: { input: 'visual-v2.html' } }),
      ...(demo && { outDir: `dist/${demo}`, rolldownOptions: { input: `${mode}.html` } }),
    },
  };
});
