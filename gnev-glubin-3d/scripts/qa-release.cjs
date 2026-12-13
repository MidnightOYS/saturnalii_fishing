// Serve the exact directory the workflow uploads. Keep the port local and temporary.
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const {preview} = await import('vite');
  fs.mkdirSync('.generated',{recursive:true});
  const folder = fs.mkdtempSync(path.resolve('.generated','release-qa-'));
  const logs = path.resolve('.generated','release-qa');
  fs.mkdirSync(logs,{recursive:true});
  assert(fs.statSync('dist/visual-v2/acoustic-fishing/index.html').size < 4096);
  assert(fs.statSync('dist/visual-v2/acoustic-fishing/boot.js').size < 4500000);
  assert(fs.statSync('dist/visual-v2/ithaca-shop/assets/shop-wallet-coin.webp').size < 65536);
  const server = await preview({
    configFile:false,build:{outDir:'dist'},
    preview:{host:'127.0.0.1',port:4177,strictPort:false,open:false},
  });
  const url = server.resolvedUrls.local[0];
  const summary = [];
  try {
    for (const [name,extra] of [
      ['game-flow',{}], ['locked-camera',{}], ['pause',{}], ['recovery',{}], ['graphics',{}],
    ]) {
      console.log('Checking '+name);
      const code = await new Promise((resolve,reject) => {
        const child = spawn(process.execPath,['scripts/qa-'+name+'.cjs'],{stdio:'inherit',
          env:{...process.env,GG_QA_URL:url,GG_QA_SHOTS:logs,GG_QA_DESKTOP:'1',GG_QA_TRACES:folder,...extra}});
        child.on('error',reject);
        child.on('exit',resolve);
      });
      summary.push({name,code});
      fs.writeFileSync(path.join(logs,'summary.json'),JSON.stringify(summary,null,2));
      if (code !== 0) {
        fs.cpSync(folder,logs,{recursive:true});
        throw Error(name+' failed');
      }
    }
  } finally {
    if (server.close) await server.close();
    else server.httpServer.close();
  }
}

run().catch(error=>{console.error(error);process.exitCode=1;});
