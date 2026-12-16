import { defineConfig } from 'vite';
import { createHash, randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';

const { prepareBundledFishingScene } = createRequire(import.meta.url)('./scripts/import-acoustic-fishing.cjs') as {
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

// Version by content, including equal-size edits. Stream the public files once
// in the build process. The player never hashes a large video on its main thread.
async function openingFiles() {
  const files = ['ithaca-menu/tide-1080.mp4', 'ithaca-menu/tide-4k.mp4',
    'ithaca-menu/team/team-cove-1080.mp4', 'ithaca-menu/team/team-cove-4k.mp4',
    'visual-v2/intro/prologue.mp4', 'visual-v2/intro/prologue-720.mp4',
    'visual-v2/intro/prologue-1440.mp4', 'visual-v2/intro/prologue-2160.mp4',
    'visual-v2/acoustic-fishing/signal-v3-1080.mp4', 'visual-v2/acoustic-fishing/signal-v3-720.mp4'];
  const manifest: Record<string, { bytes: number; version: string }> = {};
  for (const file of files) {
    const hash = createHash('sha256');
    const stream = createReadStream(resolve('visual-v2-public', file));
    for await (const chunk of stream) hash.update(chunk);
    manifest[file] = { bytes: stream.bytesRead, version: hash.digest('hex').slice(0, 20) };
  }
  return JSON.stringify(manifest);
}

export default defineConfig(async ({ mode }) => {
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
    define: visual ? { __ITHACA_MOVIES__: await openingFiles() } : {},
    plugins: visual ? [{
      name: 'priliv',
      transformIndexHtml(html, context) {
        if (!context.filename.endsWith('visual-v2.html')) return html;
        // Inline after Vite transforms so SVG uses local fragment references.
        const firstPaint = readFileSync(resolve('src/visual-v2/priliv.html'), 'utf8');
        return html.replace('<body>', () => '<body>\n' + firstPaint);
      },
    }, {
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
        // Only the dev server accepts a local override. Releases use the tracked archive.
        await prepareBundledFishingScene(destination);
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
