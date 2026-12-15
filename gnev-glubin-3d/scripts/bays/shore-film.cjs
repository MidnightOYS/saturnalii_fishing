// Imported into the trident fragment, not run by Node or by the wreck scene.
module.exports = class ShoreFilm {
  constructor() {
    this.film = byId("shore-house-film");
    this.playing = false;
    this.seen = false;
    this.ready = false;
    this.testNight = null;
    const film = this.film;
    film.preload = "auto";
    film.disablePictureInPicture = true;
    film.addEventListener("canplay", () => { this.ready = true; });
    film.addEventListener("playing", () => {
      if (!this.playing) return;
      clearTimeout(this.watchdog);
      film.hidden = false;
    });
    film.addEventListener("ended", () => this.finish(true));
    film.addEventListener("error", () => {
      if (film.hasAttribute("src")) this.finish(false);
    });
    document.addEventListener("visibilitychange", () => this.suspend(document.hidden));
  }

  prepare(blob) {
    if (this.playing || this.seen || this.film.hasAttribute("src")) return;
    this.film.src = URL.createObjectURL(blob);
  }

  start(bow) {
    if (!this.ready || this.playing || this.spent) return;
    this.playing = true;
    this.bow = bow;
    this.shot = bow.arrows.at(-1);
    this.shot.resolved = true;
    this.delay = 500;
    window.GDFishingScene.shoreFilm("start");
    this.suspend(false);
  }

  // Keep the flight visible while all other simulation clocks are frozen.
  drawFlight() {
    if (!this.shot) return;
    const elapsed = this.delay ? performance.now() - this.started : 0;
    this.shot.age = this.bow.recoilAge = Math.min(.5, (500 - this.delay + elapsed) / 1000);
  }

  suspend(paused) {
    if (!this.playing) return;
    if (paused || document.hidden || window.GDFishingScene.paused) {
      if (this.timer) this.delay = Math.max(0, this.delay - (performance.now() - this.started));
      clearTimeout(this.timer);
      this.timer = 0;
      clearTimeout(this.watchdog);
      this.film.pause();
      return;
    }
    if (this.timer || !this.film.paused) return;
    this.started = performance.now();
    this.timer = setTimeout(() => {
      this.timer = this.delay = 0;
      if (document.hidden || window.GDFishingScene.paused) return;
      this.drawFlight();
      this.film.volume = gdFishingVolume("sound");
      this.film.muted = !this.film.volume;
      this.watchdog = setTimeout(() => this.finish(false), 5000);
      this.film.play().catch(() => {
        if (this.playing && !document.hidden && !window.GDFishingScene.paused) this.finish(false);
      });
    }, this.delay);
  }

  finish(completed) {
    const active = this.playing;
    if (!active && completed) return;
    clearTimeout(this.timer);
    clearTimeout(this.watchdog);
    this.timer = 0;
    this.playing = this.ready = false;
    this.shot = this.bow = null;
    const film = this.film;
    film.hidden = true;
    film.pause();
    URL.revokeObjectURL(film.src);
    film.removeAttribute("src");
    film.load();
    if (completed) {
      this.seen = true;
      this.glow.hidden = true;
    }
    window.GDFishingScene.shoreFilm(completed ? "ended" : "failed");
    if (active) byId("inlet").focus({preventScroll:true});
  }
};
