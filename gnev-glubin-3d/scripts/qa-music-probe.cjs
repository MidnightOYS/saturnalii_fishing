// Observe the browser's real decoder, source schedule and post-mixer output.
// Runs only in the isolated Playwright context, never in the game bundle.
function installMusicProbe() {
  if (window !== window.top) return;
  const labels = new WeakMap(), destinations = new WeakMap(), voices = [];
  const read = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function(...args) {
    const bytes = await read.apply(this,args);
    const match = new URL(this.url || document.baseURI).pathname.match(/\/(harbour|day|evening|night)-(\d+)(?:-[\w-]+)?\.ogg$/);
    if (match) labels.set(bytes,{part:match[1], index:Number(match[2])});
    return bytes;
  };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function(bytes,...args) {
    const id = labels.get(bytes);
    const result = decode.call(this,bytes,...args);
    if (id) result.then(buffer=>labels.set(buffer,id),()=>{});
    return result;
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function(node,...args) {
    destinations.set(this,node);
    return connect.call(this,node,...args);
  };
  const start = AudioBufferSourceNode.prototype.start;
  const stop = AudioBufferSourceNode.prototype.stop;
  const entries = new WeakMap();
  let volume, duck, meter, pcm;
  AudioBufferSourceNode.prototype.start = function(at, offset, duration) {
    const id = labels.get(this.buffer);
    if (id) {
      const bus = destinations.get(this);
      volume = destinations.get(bus);
      duck = destinations.get(volume);
      if (!meter) {
        meter = this.context.createAnalyser();
        pcm = new Float32Array(meter.fftSize);
        connect.call(duck,meter);
      }
      const entry = {...id, bus, at, offset, duration, until:at+duration};
      voices.push(entry);
      entries.set(this,entry);
    }
    return start.apply(this,arguments);
  };
  AudioBufferSourceNode.prototype.stop = function(at) {
    const entry = entries.get(this);
    if (entry) entry.until = Math.min(entry.until, at ?? this.context.currentTime);
    return stop.apply(this,arguments);
  };
  window.readMusic = () => {
    const now = meter?.context.currentTime ?? 0;
    const active = voices.filter(v=>v.at <= now && now < v.until && v.bus.gain.value > 0);
    const last = active.at(-1);
    const base = {harbour:0,day:0,evening:135,night:180};
    const position = last ? base[last.part]+last.index*(last.part==='harbour'?18:15)+last.offset-.2+now-last.at : 0;
    meter?.getFloatTimeDomainData(pcm);
    return {
      active:active.map(v=>v.part), part:last?.part, position,
      running: !!last && meter.context.state==='running',
      level: volume?.gain.value, duck:duck?.gain.value,
      audible:!!last && meter.context.state==='running' && pcm.some(x=>Math.abs(x)>.0001),
      schedule: voices.map(({part,index,at,offset,until})=>({part,index,at,offset,until})),
    };
  };
}

module.exports = {installMusicProbe};
