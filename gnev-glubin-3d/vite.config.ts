import { defineConfig } from 'vite';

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
  return {
    base: './',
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
