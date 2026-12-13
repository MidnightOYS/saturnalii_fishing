// Dev-server WebGL test: compile the real volumetric shader and inspect its opacity, not a CPU sketch.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {seedSaveOnFirstLoad,gotoGame}=require('./qa-game-entry.cjs');
const url=process.env.GG_QA_URL||'http://127.0.0.1:48257/visual-v2.html';
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname));
(async()=>{
 const b=await chromium.launch({executablePath:process.env.PW_CHROMIUM_PATH,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await b.newPage();await seedSaveOnFirstLoad(page);await gotoGame(page,url);
  const stats=await page.evaluate(async()=>{
    const {cloudVertex,crownFragment}=await import('/src/visual-v2/clouds/shaders.ts');
    const c=document.createElement('canvas'), gl=c.getContext('webgl2',{premultipliedAlpha:false});
    c.width=160;c.height=100;gl.viewport(0,0,c.width,c.height);
    const prog=gl.createProgram();
    for(const [type,src] of [[gl.VERTEX_SHADER,cloudVertex],[gl.FRAGMENT_SHADER,crownFragment]]){
      const o=gl.createShader(type);gl.shaderSource(o,'#version 300 es\n'+src);gl.compileShader(o);
      if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(o));gl.attachShader(prog,o);
    }
    gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));gl.useProgram(prog);
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    const loc=gl.getAttribLocation(prog,'position');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
    const u=k=>gl.getUniformLocation(prog,'u'+k);
    for(const k of ['Height','Thickness','Reach','ClumpSize','Swells','Detail','Softness','Light','ShadowDepth'])gl.uniform1f(u(k),1);
    gl.uniform1f(u('Density'),.83);gl.uniform1f(u('Travel'),.25);
    for(const k of ['BankView','View'])gl.uniform4f(u(k),0,0,1,1);
    gl.uniform4f(u('Rim'),1,1,1,1);gl.uniform1i(u('Samples'),24);gl.uniform1i(u('LightSamples'),2);
    gl.uniform3f(u('Highlight'),.97,.9,.77);gl.uniform3f(u('Shadow'),.5,.54,.53);gl.uniform3f(u('LightDirection'),-.57,-.32,.76);
    const data=new Uint8Array(c.width*c.height*4),results=[];
    for(const seed of [1,275,4093]){
      gl.uniform1f(u('Seed'),seed);gl.uniform1f(u('Progress'),1);
      const rgba=(mode)=>{gl.uniform1i(u('RoundedVignette'),mode);gl.drawArrays(gl.TRIANGLES,0,3);gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,data);};
      const idx=(x,y)=>(y*c.width+x)*4+3;rgba(0);const old=data.slice();rgba(1);
      let perimeter=255,core=0,different=0;
      for(let x=0;x<c.width;x++)for(let y=0;y<c.height;y++){
        const a=data[idx(x,y)];
        if(x===1||x===c.width-2||y===1||y===c.height-2)perimeter=Math.min(perimeter,a);
        if(Math.abs(x/c.width-.5)<.2&&Math.abs(y/c.height-.5)<.2)core=Math.max(core,a);
        if(Math.abs(a-old[idx(x,y)])>24)different++;
      }
      gl.uniform1f(u('Progress'),0);rgba(1);
      let hidden=0;for(let i=3;i<data.length;i+=4)hidden=Math.max(hidden,data[i]);
      results.push({seed,perimeter,core,different,hidden});
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();return results;
  });
  for (const {perimeter,core,different,hidden} of stats){ assert(perimeter>80);assert(core<10);assert(different>120);assert.equal(hidden,0);}
  console.log('PASS one connected opaque perimeter, clear center, distinct from banks, hidden on zoom, 3 seeds:',JSON.stringify(stats));
 }finally{await b.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
