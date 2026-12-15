// Serve this build on loopback with the same cache contract used by the tests.
const { existsSync } = require('node:fs');
const hashed = /^\/(?:visual-v2\/acoustic-fishing\/(?:art\/([\da-f]{64})\.webp|(?:engine|shipwreck|trident)-([\da-f]{16})\.json)|assets\/[\w-]+-([\da-f]{10})\.glb)$/;
function cachePolicy(path) {
  return hashed.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache';
}

async function serve(port=4174) {
  if (!existsSync('dist/index.html')) throw new Error('Сначала выполни npm run build.');
  const { preview } = await import('vite');
  return preview({
    configFile: false, build: {outDir:'dist'},
    preview: {host:'127.0.0.1', port, strictPort:true, open:false},
    plugins: [{
      name:'local-asset-cache',
      configurePreviewServer(server) {
        server.middlewares.use((req,res,next)=>{
          res.setHeader('Cache-Control',cachePolicy(req.url.split('?')[0]));
          next();
        });
      }
    }]
  });
}
if (require.main === module) serve().then(server=>server.printUrls())
  .catch(error=>{console.error(error);process.exitCode=1;});
module.exports = { cachePolicy, serve };
