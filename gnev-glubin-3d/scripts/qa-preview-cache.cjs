// Real packaged bytes, independent browser profiles, no interception of HTTP caching.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const { chromium }=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const { serve, cachePolicy }=require('./preview-cache.cjs');

async function run(){
  const source=fs.readFileSync('dist/fishing-art.js','utf8');
  const files=JSON.parse(source.slice(source.lastIndexOf('})([')+3,source.lastIndexOf(');')));
  const urls=files.filter(([file,,,group])=>(!group||group==='shipwreck')&&
    cachePolicy(file.slice(1)).includes('immutable')).map(([file])=>file.slice(1));
  assert(urls.some(p=>p.endsWith('.json')) && urls.length>20);
  const bytes=urls.reduce((n,p)=>n+fs.statSync('dist'+p).size,0);
  const server=await serve(4193);
  const root=server.resolvedUrls.local[0].slice(0,-1);
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH});
    const check=async (page)=>{
      await page.goto(root+'/visual-v2/acoustic-fishing/fullscreen.css');
      return page.evaluate(async list=>{
        const start=performance.now();
        const results=await Promise.all(list.map(async path=>{
          const response=await fetch(path);
          const size=(await response.arrayBuffer()).byteLength;
          if (!response.ok || !response.headers.get('cache-control')?.includes('immutable')) throw Error(path);
          return size;
        }));
        const fetched=performance.getEntriesByType('resource').filter(e=>list.includes(new URL(e.name).pathname));
        return {count:fetched.length, network:fetched.filter(t=>t.transferSize>0).length,
          bytes:results.reduce((n,r)=>n+r,0),
          ms:Math.round(performance.now()-start)};
      },urls);
    };
    const first=await browser.newPage();
    const cold=await check(first), repeat=await check(first);
    const fresh=await check(await browser.newPage());
    for(const result of [cold,repeat,fresh]){
      assert.equal(result.bytes,bytes);
      assert.equal(result.count,urls.length);
    }
    assert.equal(cold.network,urls.length);
    assert.equal(repeat.network,0);
    assert.equal(fresh.network,urls.length);
    const art='/visual-v2/adaptive/1080/shop/workshop-art.webp';
    const initial=await fetch(root+art);
    const tag=initial.headers.get('etag');
    assert.equal(initial.headers.get('cache-control'),'no-cache');
    assert((await initial.arrayBuffer()).byteLength>0 && tag);
    const cached=await fetch(root+art,{headers:{'if-none-match':tag}});
    assert.equal(cached.status,304);
    const changed=await fetch(root+art,{headers:{'if-none-match':'"earlier-build"'}});
    assert.equal(changed.status,200);
    await changed.arrayBuffer();
    console.log('PASS', {cold,repeat,fresh}, 'revalidate 304, replace 200');
  } finally {await browser?.close();await server.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
