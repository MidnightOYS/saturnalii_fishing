import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import art from './fishing-art.cjs';
import preview from './preview-cache.cjs';

test('adjacent location slots select exactly one shore', () => {
  const template = '__ITHACA_BAY_wrecks____ITHACA_BAY_houses__ __ITHACA_BAY_clouds0__';
  assert.equal(art.assembleBay(template,{houses:'temple',clouds0:'clouds'}),'temple clouds');
  assert.equal(art.assembleBay(template,{wrecks:'ship',clouds0:'clouds'}),'ship clouds');
});

test('only content-addressed paths are eligible for a long cache', () => {
  for (const name of ['/', '/index.html', '/fishing-art.js', '/visual-v2/acoustic-fishing/boot.js',
    '/visual-v2/ithaca-shop/assets/column.webp', '/visual-v2/acoustic-fishing/engine-bad.json']) {
    assert.equal(preview.cachePolicy(name),'no-cache');
  }
  for (const name of ['art/' + 'a'.repeat(64) + '.webp', 'engine-0123abcdef456789.json']) {
    assert.match(preview.cachePolicy('/visual-v2/acoustic-fishing/'+name),/immutable/);
  }
});

test('fishing reloads an outdated shared image before rejecting the scene', async () => {
  const handlers = {}, requests = [];
  const manifest = [['./visual-v2/ithaca-shop/catch-atlas.webp', 7, 'image/webp']];
  const frame = {
    src:'https://local.test/?bay=trident', contentWindow:{}, isConnected:true,
    hasAttribute:()=>false, dispatchEvent(){},
  };
  const document = {baseURI:'https://local.test/', querySelector:()=>frame};
  const window = {addEventListener(key,handler){handlers[key]=handler;}};
  const fetch = async (file, { cache }) => {
    requests.push([file, cache]);
    return {ok:true, blob:async()=>new Blob([cache==='reload' ? 'current' : 'old'])};
  };
  runInNewContext('('+art.serveArt+')(manifest)', {window,document,manifest,URL,AbortController,Event,fetch,
    MutationObserver:class {observe(){}},clearTimeout,setTimeout});
  const response = await new Promise(resolve => {
    handlers.message({origin:'null',source:frame.contentWindow,data:'ithaca:request-art',ports:[{
      postMessage:resolve,close(){}
    }]});
  });
  assert.deepEqual(requests, [[manifest[0][0], 'default'], [manifest[0][0], 'reload']]);
  assert.equal(await response.blobs[0].text(), 'current');
});

test('changing course ignores a late A response and an early click shares the B transfer', async () => {
  const handlers = {}, requests = [], replies = [];
  let releaseA, releaseB;
  const waitA = new Promise(r=>{ releaseA=r; }), waitB = new Promise(r=>{ releaseB=r; });
  const window = {addEventListener(key,handler){handlers[key]=handler;}};
  const frame = {
    src:'https://local.test/?bay=shipwreck', contentWindow:{}, isConnected:true, dataset:{},
    hasAttribute:()=>true, dispatchEvent(){},
  };
  const manifest = [['engine',1],['A',1,'image/webp','trident'],['B',1,'image/webp','shipwreck'],['night',1,'image/webp','night']];
  const fetch = async (file,opts)=>{
    requests.push({file, signal:opts.signal});
    if (file==='A') await waitA;
    if (file==='B') await waitB;
    return {ok:true,blob:async()=>new Blob(['x'])};
  };
  const document = {querySelector:()=>frame, querySelectorAll:()=>[frame],getElementById:()=>frame};
  runInNewContext('('+art.serveArt+')(manifest)', {window,document,manifest,URL,AbortController,Event,fetch,
    MutationObserver:class {observe(){}},clearTimeout,setTimeout});
  const select=detail=>handlers['ithaca:prepare-fishing']({detail});
  select('trident');
  select('shipwreck');
  assert(requests.find(r=>r.file==='A').signal.aborted);
  handlers.message({origin:'null',source:frame.contentWindow,data:'ithaca:request-art',ports:[{
    postMessage:data=>replies.push(data),close(){}
  }]});
  releaseA();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(replies.length,0);
  releaseB();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests.map(r=>r.file).sort(),['A','B','engine']);
  assert.equal(replies.length,1);
  assert.equal(replies[0].bay,'shipwreck');
  assert.deepEqual(Array.from(replies[0].blobs, Boolean),[true,false,true,false]);
});
