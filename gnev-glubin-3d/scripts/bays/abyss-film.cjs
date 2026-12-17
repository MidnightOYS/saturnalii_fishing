// Lives inside the fishing iframe. The game owns input, pausing and death.
module.exports = class AbyssFilm {
  constructor() {
    const bay = new URLSearchParams(location.search).get("bay") === "shipwreck" ? "shipwreck" : "trident";
    const files = {shoal: "./shoal-" + bay + "-v1.mp4", abyss: "./undertow-" + bay + "-v4.mp4"};
    const layer = this.layer = document.createElement("div");
    layer.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#000;pointer-events:none;overflow:hidden";
    layer.setAttribute("aria-hidden", "true");
    this.videos = {};
    for (const kind of Object.keys(files)) {
      const v = this.videos[kind] = document.createElement("video");
      v.style.cssText = "display:none;width:100%;height:100%;object-fit:cover";
      v.playsInline = v.disablePictureInPicture = true;
      v.preload = "auto";
      v.setAttribute("fetchpriority", "low");
      v.addEventListener("error", () => {
        if (this.active && this.video === v && v.error) this.fail();
      });
      layer.append(v);
    }
    this.revision = 0;
    this.stop();
    document.body.append(layer);
    this.prepare = kind => {
      const v = this.videos[kind];
      if (!v.hasAttribute("src")) v.src = files[kind];
    };
    const warm = () => {
      const prepare = () => {
        if (this.active || this.finished) return;
        this.prepare("shoal");
        this.prepare("abyss");
      };
      if (window.requestIdleCallback) window.requestIdleCallback(prepare, {timeout:1400});
      else setTimeout(prepare, 0);
    };
    // Never hold up window.load, which starts the deferred night transfer.
    if (document.querySelector("img[data-night-slot]:not([src])"))
      window.addEventListener("night-art-ready", warm, {once:true});
    else if (document.readyState === "complete") warm();
    else window.addEventListener("load", warm, {once:true});
    document.addEventListener("visibilitychange", () => this.sync());
  }
  start(kind = "abyss") {
    if (this.active || this.finished) return;
    this.active = true;
    const v = this.video = this.videos[kind];
    window.GDFishingScene?.abyssFilm?.();
    this.elapsed = this.stall = this.lastTime = 0;
    this.prepare(kind);
    v.style.display = "block";
    this.layer.hidden = false;
    if (v.error) this.fail();
    else this.sync();
  }
  get paused() { return this.held || document.hidden || window.GDFishingScene?.paused; }
  suspend(paused) { this.held = paused; this.sync(); }
  volume() {
    const v = this.video, level = Math.min(1, Math.max(0, gdFishingVolume()));
    if (v.volume !== level) v.volume = level;
    const muted = this.silent || !level;
    if (v.muted !== muted) v.muted = muted;
  }
  async sync() {
    if (!this.active || this.failed) return;
    const v = this.video;
    if (this.paused) { ++this.revision; v.pause(); return; }
    this.volume();
    if (!v.paused || v.ended) return;
    const token = ++this.revision;
    try { await v.play(); }
    catch (error) {
      if (token !== this.revision || this.video !== v || this.paused) return;
      if (error.name === "NotAllowedError" && !v.muted && !this.silent) {
        this.silent = true;
        this.sync();
      } else this.fail();
    }
  }
  fail() {
    ++this.revision;
    this.failed = true;
    this.video.pause();
    this.video.style.display = "none";
  }
  advance(dt) {
    if (!this.active || this.paused) return false;
    this.elapsed += dt;
    const v = this.video;
    if (!this.failed && !v.ended) {
      this.volume();
      this.stall = v.currentTime > this.lastTime ? 0 : this.stall + dt;
      this.lastTime = v.currentTime;
      if (this.stall > .65 || this.elapsed > 2.8) this.fail();
      else return false;
    }
    if (this.failed && this.elapsed < 1.8) return false;
    this.active = false;
    this.finished = true;
    // Retain black until the host dismisses the scene. Never flash the deck.
    ++this.revision;
    v.style.display = "none";
    return true;
  }
  stop() {
    ++this.revision;
    this.active = this.finished = this.failed = this.held = this.silent = false;
    this.layer.hidden = true;
    this.video = null;
    for (const v of Object.values(this.videos)) {
      v.pause();
      v.muted = true;
      v.style.display = "none";
      if (v.readyState && v.currentTime) v.currentTime = 0;
    }
  }
  reset() { this.stop(); }
};
