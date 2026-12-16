"use strict";

// The main menu and the pause card use the same vessel, pointer physics and keyboard controls.
const mountIthacaMixer = (() => {
  const original = {
    src: new URL("amphora.webp", document.currentScript.src).href,
    glass: "#20372fea",
    activeGlass: "#355345",
    glassOpacity: 1,
  };
  // The SVG frame and the live glass use the same 144 × 220 coordinate system.
  const amphoraGlass = new Path2D("M51 15H93L90 35Q89 50 110 67C139 93 118 155 94 181L84 197H60L50 181C26 155 5 93 34 67Q55 50 54 35Z");
  const baseY = 192, spanY = 174;

  // Tabulate the right-hand Bézier wall once. Both edges of the meniscus then
  // follow the narrowing shoulder and foot, even while the surface is tilted.
  const wall = new Float32Array(198);
  for (let y=15; y<=197; y++) {
    if (y <= 35) wall[y] = 21 - (y-15)*3/20;
    else if (y >= 181) wall[y] = 22 - (y-181)*10/16;
    else {
      const neck = y < 67;
      let lo = 0, hi = 1;
      for (let i=0; i<16; i++) {
        const t = (lo+hi)/2, s = 1-t;
        const h = neck ? 35*s*s + 100*s*t + 67*t*t :
          67*s*s*s + 3*93*s*s*t + 3*155*s*t*t + 181*t*t*t;
        if (h < y) lo = t;
        else hi = t;
      }
      const t = (lo+hi)/2, s = 1-t;
      wall[y] = neck ? 18*s*s + 34*s*t + 38*t*t :
        38*s*s*s + 3*67*s*s*t + 3*46*s*t*t + 22*t*t*t;
    }
  }
  function radius(y) {
    y = Math.max(15, Math.min(196.999, y));
    const i = Math.floor(y);
    return wall[i] + (wall[i+1] - wall[i]) * (y-i);
  }

  function gradient(c, x1, y1, x2, y2, colors) {
    const g = c.createLinearGradient(x1, y1, x2, y2);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }

  class MenuVessel {
    constructor(canvas, reduced, material) {
      this.material = material;
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.ctx.setTransform(canvas.width/144,0,0,canvas.height/220,0,0);
      this.reduced = reduced;
      this.velocity = -92;
      this.level = this.tilt = this.time = this.frame = 0;
      this.tick = this.tick.bind(this);
      reduced.addEventListener("change", () => this.update());
    }
    valueAt(clientY) {
      const box = this.canvas.getBoundingClientRect();
      const y = 220 * (clientY - box.top) / box.height;
      return (baseY - y) * 100 / spanY;
    }
    fill(level) {
      const delta = level - this.level;
      this.level = level;
      // Keep audio synchronous with the pointer. Only the free surface has inertia.
      if (this.frame) this.velocity = Math.max(-164, Math.min(164, this.velocity + 6*delta));
      if (!this.frame) this.update();
    }
    update() {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      if (!this.canvas.closest(".open")) return;
      if (this.reduced.matches) this.velocity = this.tilt = this.time = 0;
      this.last = performance.now();
      this.tick(this.last);
    }
    tick(now) {
      const dt = Math.max(0, Math.min(.05, (now - this.last) / 1000));
      this.last = now;
      this.time += dt;
      // Closed-form damped oscillator, independent of display refresh rate.
      const freq = 10.5, decay = 3.25;
      const a = this.tilt, b = (this.velocity + decay*a)/freq;
      const co = Math.cos(freq*dt), si = Math.sin(freq*dt), damping = Math.exp(-decay*dt);
      this.tilt = (a*co + b*si)*damping;
      this.velocity = (b*co - a*si)*freq*damping - decay*this.tilt;
      this.render();
      if (!this.reduced.matches) this.frame = requestAnimationFrame(this.tick);
    }
    render() {
      const c = this.ctx;
      c.clearRect(0,0,144,220);
      c.save();
      c.clip(amphoraGlass);
      const active = this.canvas.closest(".adjusting, .track:hover");
      c.globalAlpha = this.material.glassOpacity;
      c.fillStyle = active ? this.material.activeGlass : this.material.glass;
      c.fillRect(0,0,144,220);
      c.globalAlpha = 1;
      if (this.level) this.paintWater(c, baseY - spanY*this.level/100);
      c.fillStyle = gradient(c,20,0,124,0, ["#00101ba8","#8ce4ce15","#91e0c600","#12252516","#02131796"]);
      c.fillRect(0,0,144,220);
      c.restore();
    }

    paintWater(c, y) {
      const t = this.time, r = radius(y);
      const room = Math.min(1, this.level/9, (100-this.level)/9);
      const slope = room*r/52;
      const depth = slope * 6.1;
      // Standing wave plus a smaller reflected ripple. Both have zero mean.
      const wave = u => y + slope * (
        (Math.min(15, Math.max(-15, this.tilt)) + 2.45*Math.sin(2.1*t))*u
        + 1.65*Math.cos(Math.PI*u)*Math.cos(2.7*t)
        + .68*Math.sin(2*Math.PI*u)*Math.sin(3.9*t) - 1.6*(u**6 - 1/7)
      );
      const rear = new Path2D(), front = new Path2D(), face = new Path2D();
      const steps = 160;
      for (let i=0; i<=steps; i++) {
        const angle = Math.PI*i/steps, u = -Math.cos(angle);
        const h = wave(u), half = depth*Math.sin(angle);
        const x = 72 + u*(radius(h-half)+.5);
        face.lineTo(x, h-half);
        rear.lineTo(x, h-half);
        front.lineTo(72 + u*(radius(h+half)+.5), h+half);
      }
      for (let i=steps; i>=0; i--) {
        const angle = Math.PI*i/steps, u = -Math.cos(angle);
        const h = wave(u) + depth*Math.sin(angle);
        face.lineTo(72 + u*(radius(h)+.5), h);
      }
      face.closePath();
      rear.lineTo(144,wave(1));
      rear.lineTo(144,220);
      rear.lineTo(0,220);
      rear.lineTo(0,wave(-1));
      rear.closePath();
      c.save();
      c.clip(rear);
      c.fillStyle = gradient(c,0,y,0,Math.max(201,y+44),
        ["#68bdab","#268987","#096375","#004052"]);
      c.fillRect(0,0,144,220);
      this.bubbles(c,y);
      c.restore();

      const dy = (wave(1)-wave(-1))/(2*r);
      const d = depth + 1.5;
      c.fillStyle = gradient(c,72+dy*d,y-d,72-dy*d,y+d,
        ["#72c6aa","#93dfc2","#bafae0"]);
      c.fill(face);
      c.fillStyle = gradient(c,72-r,0,72+r,0,["#073e5352","#d8fff42e","#dbfff750","#a5ffd921","#0c41414f"]);
      c.fill(face);
      c.strokeStyle = "#e4fff59c";
      c.lineWidth = .55;
      c.stroke(face);
      c.strokeStyle = "#e5fff5";
      c.lineWidth = 1.36;
      c.stroke(front);
    }

    bubbles(c,y) {
      const depth = baseY-y-9;
      if (depth <= 0) return;
      for (let i=0; i<10; i++) {
        const age = (i*.618 + this.time*(.15+.05*(i%3))) % 1;
        const cy = baseY - age*depth;
        const x = 72 + radius(cy)*(.61*Math.sin(i*2.7)+.09*Math.sin(age*7+this.time*2+i));
        const size = (1.1+(i%4)*.64)*Math.min(1,depth/36)*Math.sin(Math.PI*age);
        if (size < .24) continue;
        const gleam = c.createRadialGradient(x,cy,.25*size,x,cy,size);
        gleam.addColorStop(0,"#03424c44");
        gleam.addColorStop(.7,"#76ddca22");
        gleam.addColorStop(1,"#d1fff5cf");
        c.fillStyle = gleam;
        c.beginPath();
        c.arc(x,cy,size,0,2*Math.PI);
        c.fill();
        c.beginPath();
        c.arc(x,cy,size*.68,Math.PI*1.05,Math.PI*1.52);
        c.strokeStyle = "#defff6df";
        c.lineWidth = size*.21;
        c.stroke();
      }
    }
  }

  // Scale the water in the pause artwork in two passes to keep the fine rim continuous.
  class PauseVessel extends MenuVessel {
    constructor(canvas,reduced,material){
      super(canvas,reduced,material);
      this.layers=[];
    }
    update(){
      if(this.canvas.closest(".open"))this.resize();
      super.update();
    }
    resize(){
      const box=this.canvas.getBoundingClientRect();
      const w=Math.max(1,Math.round(box.width*Math.min(2,devicePixelRatio)));
      const h=Math.max(1,Math.round(box.height*Math.min(2,devicePixelRatio)));
      if(this.layers.length && this.canvas.width===w && this.canvas.height===h)return;

      this.canvas.width=w;
      this.canvas.height=h;
      this.layers=[this.canvas.getContext("2d")];
      // Reuse every surface until the display scale changes.
      for(let scale=2;scale<=4 && h*scale<=928;scale*=2){
        const buffer=document.createElement("canvas");
        buffer.width=w*scale;
        buffer.height=h*scale;
        this.layers.push(buffer.getContext("2d"));
      }
      this.ctx=this.layers[this.layers.length-1];
      this.ctx.setTransform(this.ctx.canvas.width/144,0,0,this.ctx.canvas.height/220,0,0);
      for(const layer of this.layers.slice(0,-1)){
        layer.globalCompositeOperation="copy";
        layer.imageSmoothingEnabled=true;
      }
    }
    render(){
      super.render();
      for(let i=this.layers.length-2;i>=0;i--){
        const layer=this.layers[i];
        layer.drawImage(this.layers[i+1].canvas,0,0,layer.canvas.width,layer.canvas.height);
      }
    }
  }

  return function mount(root, {material = original, onLevel, onStart = () => {}, canToggle = () => true}) {
    const vessels = new Map();
    const setters = new Map();
    const template = document.createElement('template');
    template.innerHTML = `<div class="level">
          <div class="track">
            <canvas width="576" height="880" aria-hidden="true"></canvas>
            <img class="amphora" alt="" draggable="false">
            <input type="range" aria-orientation="vertical" min="0" max="100" step="1">
          </div>
        </div>`;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let active = null;
    let dragging = null;
    let pointerId;
    let hoverTimer;

    function show(channel) {
      if (dragging && channel !== dragging) return;
      clearTimeout(hoverTimer);
      if (channel === active) return;
      active?.classList.remove("open");
      vessels.get(active)?.update();
      active = channel;
      if (active) {
        active.classList.add("open");
        vessels.get(active).update();
      }
    }

    document.addEventListener("pointerdown", event => {
      if (active && !active.contains(event.target)) show(null);
    });

    function delayClose() {
      if (dragging || !active) return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (active && !active.matches(":hover") && !active.querySelector(":focus-visible")) show(null);
      }, 300);
    }

    function releaseDrag() {
      if (!dragging) return;
      const slider = dragging.querySelector("input");
      dragging = null;
      document.documentElement.classList.remove("dragging-volume");
      if (slider.hasPointerCapture(pointerId)) slider.releasePointerCapture(pointerId);
      delayClose();
    }
    window.addEventListener("blur", releaseDrag);

    function setupChannel(channel) {
      const name = channel.dataset.audio || channel.id;
      const music = name === "music";
      const button = channel.querySelector("button");
      channel.append(template.content.cloneNode(true));
      channel.querySelector(".amphora").src = material.src;
      const slider = channel.querySelector("input");
      const track = channel.querySelector(".track");
      const Vessel = material === original ? MenuVessel : PauseVessel;
      const vessel = new Vessel(track.querySelector("canvas"), still, material);
      // Without a continuous animation, redraw the glass when the pointer crosses it.
      for (const event of ["pointerenter", "pointerleave"]) {
        track.addEventListener(event, () => { if (still.matches) vessel.update(); });
      }
      vessels.set(channel, vessel);
      let previous = Number(channel.dataset.level);
      let adjustmentTimer;
      slider.id = channel.id + "-volume";
      slider.setAttribute("aria-label", music ? "Громкость музыки" : "Громкость звуков");
      button.setAttribute("aria-controls", slider.id);

      function setLevel(value, animate = true) {
        slider.value = Math.max(0, Math.min(100, Math.round(value)));
        const level = slider.valueAsNumber;
        if (level) previous = level;
        onLevel(name, level, animate);
        slider.setAttribute("aria-valuetext", level + "%");
        button.setAttribute("aria-pressed", level > 0);
        if (animate) {
          channel.classList.add("adjusting");
          clearTimeout(adjustmentTimer);
          adjustmentTimer = setTimeout(() => {
            channel.classList.remove("adjusting");
            if (still.matches) vessel.update();
          }, 360);
        }
        vessel.fill(level);
      }
      setLevel(previous, false);
      setters.set(name, value => {
        if (Number.isFinite(value) && slider.valueAsNumber !== value) setLevel(value, false);
      });

      channel.addEventListener("pointerenter", () => show(channel));
      channel.addEventListener("pointerleave", delayClose);
      channel.addEventListener("focusin", () => show(channel));
      channel.addEventListener("focusout", event => {
        if (!channel.contains(event.relatedTarget) && active === channel && !dragging) show(null);
      });
      channel.addEventListener("keydown", event => {
        if (event.key === "Escape") {
          releaseDrag();
          button.focus({preventScroll: true});
          show(null);
        }
      });
      button.addEventListener("click", () => {
        const enabled = slider.valueAsNumber > 0;
        const next = enabled ? 0 : previous;
        if (canToggle(name, enabled)) setLevel(next);
      });
      channel.addEventListener("wheel", event => {
        if (event.ctrlKey || !event.deltaY || dragging) return;
        event.preventDefault();
        show(channel);
        setLevel(slider.valueAsNumber - Math.sign(event.deltaY) * 5);
      }, {passive: false});

      function follow(event) {
        setLevel(vessel.valueAt(event.clientY));
      }
      slider.addEventListener("pointerdown", event => {
        if (!event.isPrimary || event.button !== 0 || dragging) return;
        event.preventDefault();
        show(channel);
        slider.setPointerCapture(event.pointerId);
        pointerId = event.pointerId;
        dragging = channel;
        document.documentElement.classList.add("dragging-volume");
        slider.focus({preventScroll: true});
        follow(event);
        onStart();
      });
      slider.addEventListener("pointermove", event => {
        if (slider.hasPointerCapture(event.pointerId)) follow(event);
      });
      slider.addEventListener("pointerup", event => {
        // A previous keyboard adjustment can leave :focus-visible on the captured range.
        // When the user releases outside, let the panel close after the usual grace time.
        if (slider.hasPointerCapture(event.pointerId)
            && !channel.contains(document.elementFromPoint(event.clientX, event.clientY))) slider.blur();
      });
      slider.addEventListener("lostpointercapture", event => {
        if (dragging === channel && event.pointerId === pointerId) releaseDrag();
      });
      slider.addEventListener("input", () => {
        setLevel(slider.valueAsNumber);
      });
      slider.addEventListener("keydown", event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        setLevel(slider.valueAsNumber + (event.key === "ArrowRight" ? 1 : -1));
      });
    }

    root.querySelectorAll(".channel").forEach(setupChannel);
    if (material !== original) window.addEventListener("resize", () => vessels.get(active)?.update());
    return {
      setLevel(name, value) { setters.get(name)?.(value); },
      close() {
        releaseDrag();
        show(null);
      }
    };
  };
})();
