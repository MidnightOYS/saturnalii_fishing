'use strict';

/** Injects the host bridge into the original acoustic page's private control closure. */
module.exports = function patchScene(edit, source) {
  if (typeof edit !== 'function') throw new TypeError('patchScene expects an edit(marker, replacement) function.');

  // Keep the camera inside the panorama as the player aims closer to the boat.
  edit('  bowAimBounds() {', '  bowAimBounds(zoom = this.bowZoom) {');
  edit('const halfW = this.frameWidth / (2 * this.bowZoom), halfH = 450 / this.bowZoom;',
    'const halfW = this.frameWidth / (2 * zoom), halfH = 450 / zoom;');
  edit('    this.zoom = ithacaMix(1, ithacaMix(1.13, this.bowZoom, weapon), k);\n    const aim = this.bowAimBounds();',
    `    const nearZoom = 1.57;
    const bowZoom = ithacaMix(this.bowZoom, nearZoom, Math.max(0, this.pitch));
    this.zoom = ithacaMix(1, ithacaMix(1.13, bowZoom, weapon), k);
    const aim = this.bowAimBounds(bowZoom);`);
  edit('this.horizon + 230, top + h - halfH', 'this.horizon + 370, top + h - halfH');
  // Use one lower endpoint. Interpolating projected distance keeps the same
  // mouse motion equally responsive while the view zooms toward the water.
  edit('    const bowY = ithacaMix(pitchCentre, this.pitch < 0 ? aim.top : aim.bottom, Math.abs(this.pitch));',
    `    const bowY = this.pitch <= 0
      ? ithacaMix(pitchCentre, aim.top, -this.pitch)
      : ithacaMix(pitchCentre, this.bowAimBounds(nearZoom).bottom, this.pitch * nearZoom / bowZoom);`);

  edit('    const surface=this.arrowSurface ||= this.perspective.ownerDocument.createElement("canvas");',
    `    if(!this.arrowSurface) {
      this.arrowSurface=this.perspective.ownerDocument.createElement("canvas");
      this.arrowSurface.getContext("2d",{willReadFrequently:true});
    }
    const surface=this.arrowSurface;`);
  // Sample a single native-resolution pose for all 32 projection strips.
  // The hand returns after 0.6s. Don't upload the entire 3392 x 3165 atlas
  // again on that frame. Use the same crop for registered poses, too.
  edit('    if(Math.abs(draw-anchor)<1e-8) {',
    `    if(!this.arrowCrop) {
      this.arrowCrop=this.perspective.ownerDocument.createElement("canvas");
      this.arrowCrop.width=width;
      this.arrowCrop.height=Math.max(...regions.map(region=>region[3]));
    }
    const crop=this.arrowCrop;
    if(this.arrowCropIndex!==index) {
      const tile=crop.getContext("2d",{willReadFrequently:true});
      tile.clearRect(0,0,crop.width,crop.height);
      tile.drawImage(image,sx,sy,sw,sh,ox,0,sw,sh);
      this.arrowCropIndex=index;
    }
    if(Math.abs(draw-anchor)<1e-8) {`);
  edit('ctx.drawImage(image,sx,sy,sw,sh,distance*ox/width,',
    'ctx.drawImage(crop,ox,0,sw,sh,distance*ox/width,');
  edit('pen.drawImage(image,sx-ox+source,sy,end-source,sh,',
    'pen.drawImage(crop,source,0,end-source,sh,');

  // When the worker is still preparing the arm poses, only the fallback
  // tile in use needs to reach the GPU. Keep the original atlas coordinates.
  edit('      ctx.drawImage(this.readyAtlas.bowBitmap || this.readyAtlas,sx,sy,sw,sh,dx,dy,dw,dh);',
    `      const atlas=this.readyAtlas.bowBitmap || this.readyAtlas;
      if(part.y<1732) {
        ctx.drawImage(atlas,sx,sy,sw,sh,dx,dy,dw,dh);
        return;
      }
      const tile=this.armCrop ||= this.readyAtlas.ownerDocument.createElement("canvas");
      if(this.armPart!==part) {
        if(tile.width!==sw)tile.width=sw;
        if(tile.height!==sh)tile.height=sh;
        const pen=tile.getContext("2d",{willReadFrequently:true});
        pen.clearRect(0,0,sw,sh);
        pen.drawImage(atlas,sx,sy,sw,sh,0,0,sw,sh);
        this.armPart=part;
      }
      ctx.drawImage(tile,0,0,sw,sh,dx,dy,dw,dh);`);

  // Replace obsolete frame-based methods in the archive, without embedding a
  // second copy of their full bodies here. edit() also checks uniqueness.
  function replaceRange(first, after, replacement) {
    const start = source.indexOf(first);
    const end = source.indexOf(after, start + first.length);
    if (start < 0 || end < 0) throw new Error('Missing combat section: ' + first);
    edit(source.slice(start, end), replacement);
  }

  replaceRange('class WaveAtlas {', '  width(e) {', `const AbyssRig = ${require('./bays/abyss-rig.cjs').toString()};
const ShoalRig = ${require('./bays/shoal-rig.cjs').toString()};
const AbyssFilm = ${require('./bays/abyss-film.cjs').toString()};
class BoatCombatArt {
  constructor() {
    this.deep = new AbyssRig(byId("wave-abyss"),byId("wave-abyss-grab"),byId("wave-abyss-carry"),byId("wave-abyss-fangs"));
    this.shallow = new ShoalRig(byId("wave-shoal"),byId("wave-shoal-grab"),byId("wave-shoal-carry"),byId("wave-shoal-fangs"));
    this.film = new AbyssFilm();
    this.ripple = byId("bite-crest");
  }
  rig(e) { return e.kind === "shoal" ? this.shallow : this.deep; }
`);
  replaceRange('  pose(e) {\n    let atlas=this.atlas[e.kind];', '  surfaceY(x, center, water, width, time) {',
    '  pose(e) { return this.rig(e).pose(e,this.width(e)); }\n');
  replaceRange('  hitPoint(e,x,y) {', '  embeddedArrow(ctx,p,wound,impactAge,', `  hitPoint(e,x,y) {
    const p=this.pose(e);
    if (y>this.surfaceY(x,e.x,e.y,p.w,e.age)) return null;
    const wound=p.atlas.hit(p,x,y);
    if (wound) wound.atlas=e.kind;
    return wound;
  }
  attachment(p,wound) { return p.atlas.anchor(p,wound); }
`);
  // The moving hands, wakes and arrow positions all use the same pose.
  edit('      if (!diving && p.atlas.paddles) this.paddleWater(ctx,e,p);',
    '      if (!diving && p.hands) this.paddleWater(ctx,e,p);');
  replaceRange('    const hands=p.atlas.paddles, start=p.atlas.tracks.swim[0];', '    const w=p.w;',
    '    if (e.age<1.34 || e.dodge || e.sinkAge!==null || e.hurtAge<.53) return;\n');
  edit('      const force=ithacaMix(a[hand+2],b[hand+2],p.mix);\n      const x=p.left+w*ithacaMix(a[hand],b[hand],p.mix);',
    '      const force=p.hands[hand+2], x=p.left+w*p.hands[hand];');
  edit('      if (!diving && p.atlas.plant) this.dodgeWake(ctx,e,p);',
    '      if (!diving && p.plantX!=null) this.dodgeWake(ctx,e,p);');
  edit('    const hand=p.atlas.plant, x=p.left+p.w*ithacaMix(hand[p.key],hand[p.next],p.mix);',
    '    const x=p.left+p.w*p.plantX;');
  edit('      p.atlas.paint(ctx,p);\n      for (const hit of e.wounds) this.embeddedArrow(ctx,p,hit,bow.time-hit.at);',
    '      p.atlas.paint(ctx,p,this,e,bow.time);');

  // Both grips use the same Argos and the equipped cloak from this voyage.
  edit('  const actors = new BoatCombatArt(stage);',
    `  const actors = new BoatCombatArt(stage);
  actors.deep.cloaked = actors.shallow.cloaked = () => !!run.cloakEquipped;
  actors.deep.drawDog = actors.shallow.drawDog = artwork?.drawCapturedDog ?? (ctx=>{
    const dog=byId("argos"), {center,top,height}=boatLayout.dog;
    const w=height*dog.naturalWidth/dog.naturalHeight;
    ctx.drawImage(dog,center-w/2,top,w,height);
  });`);
  replaceRange('  drawCapture(ctx,bow) {', '\n}\n\n</script>',
    `  drawCapture(ctx,bow) {
    if (!bow.captor || bow.rescueAge<boatGrabDive) return;
    this.rig(bow.captor).capture(ctx,bow,this);
  }`);
  edit('  get standingDogOpacity() { return 1-ithacaEase((this.rescueAge-boatGrabDive)/boatGrabReveal); }',
    '  get standingDogOpacity() { return this.rescueAge<boatGrabDive ? 1 : 0; }');

  // Keep the lunge event for pointer release and music cleanup. Only the
  // attacking swimmer's film supplies the image, audio and final frame.
  edit('    effects: actors.effects?.(painting,bow),\n', '');
  edit('const boatGrabReveal = .22;\nconst boatLungeTime = 1.08;\n', '');
  edit('      this.events.push({type:enemy.kind + "-lunge", x:enemy.x});',
    `      this.art.film.start(enemy.kind);
      this.events.push({type:enemy.kind + "-lunge", x:enemy.x});`);
  edit('      if (this.pounce.age >= boatLungeTime)', '      if (this.art.film.advance(dt))');
  edit('          music.stop();\n          result.hidden = true;\n        }\n        const worldX = event.type === "rescue"',
    '          music.stop();\n          result.hidden = true;\n          continue;\n        }\n        const worldX = event.type === "rescue"');
  replaceRange('  "shoal-lunge": "UklG', '  "bark": "UklG', '');

  // Match horizontal travel on both sides of the float, including on ultrawide
  // windows where the panoramic image would otherwise clip only the right pan.
  edit('    let lookX = ithacaMix(960 + 775 * this.yaw, bowX, weapon);',
    `    const room = Math.max(0, (this.bounds.w - this.frameWidth / 1.13) / 2);
    const rodTravel = Math.min(775, room);
    const rodCentre = 800 + Math.min(160, room - rodTravel);
    let lookX = ithacaMix(rodCentre + rodTravel * this.yaw, bowX, weapon);`);
  // With pointer lock denied, a cast away from the centre used different
  // horizontal gains for left and right. Use the same available travel for both.
  edit('      return (value - start) / (value < start ? start : 1 - start);',
    `      if (!bow.equipped && i === 0) return (value - start) / Math.min(start, 1 - start);
      return (value - start) / (value < start ? start : 1 - start);`);

  edit(`    const [x,y]=anchor, length=p.w*.23;
    ctx.save(); ctx.translate(x,y);
    ctx.rotate(wound.angle + .055*Math.exp(-15*impactAge)*Math.sin(65*impactAge));
    ctx.lineCap="round";
    for (const [color,width] of [["#15151b",.025],["#bd9062",.012]]) {
      ctx.strokeStyle=color; ctx.lineWidth=Math.max(.65,p.w*width);
      ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(length,0); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(length*.7,0); ctx.lineTo(length*.88,-length*.12);
    ctx.lineTo(length*1.04,-length*.11); ctx.lineTo(length,0); ctx.lineTo(length*1.01,length*.105);
    ctx.lineTo(length*.86,length*.07); ctx.closePath();
    ctx.fillStyle="#d6b985"; ctx.fill(); ctx.strokeStyle="#342a24"; ctx.lineWidth=Math.max(.5,p.w*.006); ctx.stroke();
    ctx.restore();
    if (impactAge<.24) {
      const t=impactAge/.24;
      ctx.save(); ctx.globalAlpha*=1-t; ctx.fillStyle="#badcd1";
      for (let i=0;i<5;i++) {
        const angle=(i-2)*.69, dist=p.w*(.018+.12*t);
        ctx.beginPath(); ctx.ellipse(x+Math.sin(angle)*dist,y-Math.cos(angle)*dist+p.w*.095*t*t,
          Math.max(.45,p.w*.009*(1-t)),Math.max(.7,p.w*.016*(1-t)),angle,0,2*Math.PI); ctx.fill();
      }
      ctx.restore();
    }`,
    `    const [x,y]=anchor;
    // Foreshortened towards the viewer. Keep the end visible as the pose changes.
    const size = p.w / 100, lift = 5.4 + 1.4 * Math.max(0, 1 - impactAge / .07) ** 2;
    ctx.save(); ctx.translate(x,y); ctx.scale(size,size);
    // The short burst follows the sprite's clock, lighting and waterline clip.
    // Seed the uneven strands from the hit so a redraw never rerolls them.
    if (impactAge < .46) {
      const t = Math.max(0, impactAge / .46);
      const bias = Math.sin(wound.at*23 + wound.u*9);
      const opacity = ctx.globalAlpha;
      const spread = 1 - (1 - Math.min(1,t*1.6))**4;
      ctx.save();
      ctx.rotate(.26*bias);
      ctx.globalAlpha = opacity * (1-t*t);
      ctx.beginPath(); ctx.moveTo(-3,-.6);
      ctx.quadraticCurveTo(-7,-3,-5,-4); ctx.lineTo(-2,-2.5);
      ctx.lineTo(1,-4); ctx.lineTo(4,-1); ctx.lineTo(6,-2);
      ctx.quadraticCurveTo(3,.8,2,1.3);
      ctx.quadraticCurveTo(1.7,3+6*t,1,2.1+3*t);
      ctx.lineTo(-.7,1.5); ctx.lineTo(-3,2.7); ctx.closePath();
      ctx.fillStyle="#315b17"; ctx.fill();
      ctx.beginPath(); ctx.moveTo(-4,-2.8); ctx.lineTo(.4,-1); ctx.lineTo(4.5,-1.6);
      ctx.lineTo(1.4,.8); ctx.lineTo(1.2,2+4*t); ctx.lineTo(-1,.5); ctx.closePath();
      ctx.fillStyle="#89ad25"; ctx.fill();
      for (let i=0; i<7; i++) {
        const seed = Math.sin(i*19.7+bias*3);
        const life = t / (.64+.16*seed);
        if (life >= 1) continue;
        const a = (i-3)*.52 + .21*seed;
        const reach = 14 + 5*Math.cos(i*4+bias) + (i%2 ? 3 : 0);
        const vx = Math.sin(a)*reach, vy = -Math.cos(a)*reach;
        const r = (i%2 ? 1.45 : .78) * (1+.28*seed) * (1-life**3);
        const tail = Math.min(1+reach*spread, r*(1.65+14*(1-life)**5));
        ctx.save();
        ctx.translate(vx*spread, vy*spread + 14*t*t);
        ctx.rotate(Math.atan2(vy*(1-t*1.6)**3+4.4*t,vx*(1-t*1.6)**3));
        ctx.globalAlpha = opacity * (1-life**3);
        if (i%2 && life<.58) {
          ctx.beginPath(); ctx.moveTo(-tail,.1*r);
          ctx.quadraticCurveTo(-tail*.55,seed*r,-.6*r,0);
          ctx.strokeStyle="#72a51d"; ctx.lineWidth=.48*r; ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(-tail,0);
        ctx.quadraticCurveTo(-tail*.44,.2*r,-1.4*r,-.68*r);
        ctx.lineTo(-.75*r,-1.2*r);
        ctx.bezierCurveTo(.8*r,-1.4*r,1.6*r,.4*r,.45*r,r);
        ctx.quadraticCurveTo(-.4*r,1.3*r,-tail*.4,.47*r);
        ctx.closePath(); ctx.fillStyle="#315514"; ctx.fill();
        ctx.beginPath(); ctx.moveTo(-tail*.92,0);
        ctx.quadraticCurveTo(-1.4*r,.45*r,-.6*r,-1.02*r);
        ctx.bezierCurveTo(.8*r,-1.2*r,1.22*r,.15*r,.52*r,.65*r);
        ctx.lineTo(-.35*r,.42*r); ctx.closePath();
        ctx.fillStyle = i%2 ? "#87bc24" : "#acd639"; ctx.fill();
        if (i%2) {
          ctx.beginPath(); ctx.moveTo(-tail*.55,-.16*r); ctx.lineTo(-.56*r,-.86*r);
          ctx.lineTo(.35*r,-.61*r); ctx.lineTo(-.4*r,-.34*r); ctx.closePath();
          ctx.fillStyle="#d8eb62"; ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.lineJoin="round"; ctx.lineCap="round";
    ctx.beginPath(); ctx.ellipse(0,0,2.1,1.5,0,0,2*Math.PI);
    ctx.fillStyle="#15151b"; ctx.fill();
    const dx = -.95 + (0.5 - wound.u) * 3;
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(dx,-lift);
    ctx.lineWidth=2.3; ctx.strokeStyle="#181819"; ctx.stroke();
    ctx.lineWidth=1.35; ctx.strokeStyle="#b88553"; ctx.stroke();
    ctx.translate(dx,-lift);
    ctx.rotate(-.16);
    ctx.strokeStyle="#2a1c17"; ctx.lineWidth=.6;
    for(const side of [-1,1]){
      ctx.beginPath(); ctx.moveTo(0,3.8); ctx.lineTo(side*2.15,1.9);
      ctx.lineTo(side*2.75,-1.15); ctx.lineTo(side*.55,-.25); ctx.closePath();
      ctx.fillStyle=side<0?"#b47648":"#fae1ab"; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(side*.55,1.9); ctx.lineTo(side*2.55,-.12);
      ctx.lineWidth=.5; ctx.stroke();
    }
    ctx.beginPath();ctx.moveTo(-.56,.62);ctx.lineTo(-.67,-2.4);ctx.lineTo(.64,-1.5);
    ctx.lineTo(.68,.55);ctx.closePath();ctx.fillStyle="#f1c585";ctx.fill();ctx.stroke();
    ctx.restore();`);

  // Decode the opening cues one per idle slice after an audio gesture. The
  // regular playback path remains the fallback if the wave starts sooner.
  edit('      this.master.connect(this.context.destination);',
    `      this.master.connect(this.context.destination);
      if (window.requestIdleCallback && gdFishingVolume()) {
        const cues = ["shoal-surface", "shoal-swim", "bark"];
        const prepare = deadline => {
          if (this.context.state === "closed" || !gdFishingVolume()) return;
          if (deadline.timeRemaining() < 4 || document.hidden) return;
          this.sample(cues.shift());
          if (cues.length) requestIdleCallback(prepare);
        };
        requestIdleCallback(prepare);
      }`);

  // Scale canvas backing stores only. Input, fishing positions and timers stay in design units.
  edit('const w = Math.max(2, Math.min(2560, Math.round(box.width * Math.min(devicePixelRatio, 2))));',
    `const budget = Number(new URLSearchParams(location.search).get("render-height"));
    const limit = [1080, 1440, 2160].includes(budget) ? budget : 2160;
    const density = Math.min(devicePixelRatio || 1, limit / Math.max(1, box.height));
    const w = Math.max(2, Math.min(2560, Math.round(box.width * Math.min(density, 2))));`);
  edit('Math.min(artwork.nativeStageWidth, Math.round(box.width * devicePixelRatio))',
    'Math.min(artwork.nativeStageWidth, Math.round(box.width * density))');
  edit('Math.min(3840, Math.round(byId("sea-window").clientWidth * devicePixelRatio))',
    'Math.min(3840, Math.round(byId("sea-window").clientWidth * density))');
  edit('if (bay) bay.resize(box.width * devicePixelRatio / 1600);',
    'if (bay) bay.resize(box.width * density / 1600);');

  // The water reuses its last frame while paused or still. Keep its pixels
  // when the browser recomposites the zoomed scene.
  edit('this.canvas.getContext("webgl", {alpha:false, antialias:false, depth:false, stencil:false})',
    'this.canvas.getContext("webgl", {alpha:true, antialias:false, depth:false, stencil:false, preserveDrawingBuffer:true})');
  edit('      this.uniforms = Object.fromEntries(["view","shore","light","flowTime"].map(k => [k,gl.getUniformLocation(program,k)]));',
    `      if (gl.getError() !== gl.NO_ERROR) { this.useCanvas2D(); return; }
      this.uniforms = Object.fromEntries(["view","shore","light","flowTime"].map(k => [k,gl.getUniformLocation(program,k)]));`);
  edit('  useCanvas2D() {\n    this.gl = null;',
    '  useCanvas2D() {\n    if (this.fallback) return;\n    this.gl = null;');
  edit('  draw(view, shore, lighting, time) {',
    '  draw(view, shore, lighting, time, casting = false, aiming = false) {');
  edit('    this.water.draw([left,top,width,900/c.zoom],this.shore,lighting,this.elapsedFlow);',
    '    this.water.draw([left,top,width,900/c.zoom],this.shore,lighting,this.elapsedFlow,c.run.phase === "cast",c.bow.equipped);');
  edit('    if (this.last && state.every((v,i) => v === this.last[i])) return;\n    this.last = state;',
    `    if (this.last && state.every((v,i) => v === this.last[i])) return;
    // getError can wait for the GPU. Keep it off the moving bow's frame path.
    // Test the first frame and recheck when leaving aim, even at the same view.
    const checkWater = !this.last || casting ||
      (!aiming && (this.wasAiming || view.some((value, i) => value !== this.last[i])));
    this.wasAiming = aiming;
    this.last = state;`);
  edit('    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);',
    `    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (gl.isContextLost() || (checkWater && gl.getError() !== gl.NO_ERROR)) {
      this.useCanvas2D();
      this.draw(view, shore, lighting, time);
    }`);

  // The host can provide the first daytime deck before the night illustrations.
  edit('if ([...stage.querySelectorAll("img")].some(img => !img.naturalWidth))',
    'if ([...stage.querySelectorAll("img:not([data-night-slot])")].some(img => !img.naturalWidth))');
  edit('const bow = new BoatBow(painting, actors), bowArt = new IthacaNightBow(document);',
    `const bow = new BoatBow(painting, actors);
  let bowArt = new IthacaNightBow(document);
  let pendingScale;
  if (bowArt.art?.hasAttribute("data-night-slot")) {
    window.addEventListener("night-art-ready", () => {
      // Recompute atlas coordinates from the real image dimensions.
      bowArt = new IthacaNightBow(document);
      if (pendingScale) bowArt.prepareTextures(pendingScale);
    }, {once:true});
  }`);
  edit('prepareBowTextures(scale) { bowArt.prepareTextures(scale); }',
    `prepareBowTextures(scale) {
      pendingScale = scale;
      if (bowArt.art?.naturalWidth) bowArt.prepareTextures(scale);
    }`);

  // Composite the cloak once, then animate and light the dressed tile exactly
  // like the original painting. The bare dog keeps its existing canvas.
  edit('  function drawArgos(ctx, time) {\n    if (time === 0) { drawTile(ctx, dog); return; }',
    `  let dressedDog;
  async function setArgosCloakArt(blob) {
    if (dressedDog) return;
    const overlay = await createImageBitmap(blob);
    try {
      const {x, y, canvas: original} = dog;
      if (overlay.width !== original.width || overlay.height !== original.height) {
        throw new Error("Размер плаща не совпадает с рисунком Аргоса.");
      }
      const canvas = original.cloneNode();
      const pen = canvas.getContext("2d");
      pen.drawImage(original, 0, 0);
      pen.translate(-x, -y);
      pen.clip(rail);
      pen.drawImage(overlay, x, y);
      dressedDog = {canvas, x, y};
    } finally { overlay.close(); }
  }

  function drawArgos(ctx, time) {
    const tile = run.cloakEquipped && dressedDog ? dressedDog : dog;
    if (time === 0) { drawTile(ctx, tile); return; }`);
  edit('    drawPaintedBands(ctx, dog, 16,', '    drawPaintedBands(ctx, tile, 16,');
  edit('  return {\n    nativeStageWidth: Math.round(1600 / scale),',
    `  return {
    setArgosCloakArt,
    drawCapturedDog(ctx) {
      ctx.save();
      ctx.translate(left,top);
      ctx.scale(scale,scale);
      drawArgos(ctx,reduced.matches ? 0 : run.time);
      ctx.restore();
    },
    nativeStageWidth: Math.round(1600 / scale),`);

  // Run once before the first render, outside gameplay and its clocks.
  edit('  if (set) controls.prepareNightView(bowView);',
    `  if (set && byId("night-bow-art")?.naturalWidth) controls.prepareNightView(bowView);
  if (set) {
    // Keep the coast composited as the view zooms in. Warm both source
    // images on the existing foreground while the transition covers it.
    camera.plates.style.willChange = "transform";
    const pen = actors.overlay;
    for (const sprite of [byId("cast-pole"), actors.assets["rod-hand"]]) {
      if (!sprite?.naturalWidth) continue;
      pen.drawImage(sprite, 0, 0, sprite.naturalWidth / 2, sprite.naturalHeight / 2);
    }
    pen.clearRect(0, 0, pen.canvas.width, pen.canvas.height);
  }`);

  // The standalone deck embeds a second copy of the old trade table.
  edit(' "ocean-sunfish":40,', '');
  // A landed moon fish is a story flag in either bay, never a basket item.
  // Practice and failed fights are handled by resolveFight before land().
  edit('  get pinnedCatch() {',
    `  land() {
    if (this.fish !== "ocean-sunfish") return super.land();
    this.fish = null;
    this.enter("idle");
    if (this.moonSecured) return;
    this.moonSecured = true;
    this.caught++;
    this.inventoryVersion++;
    window.GDFishingScene?.publish?.();
  }

  get pinnedCatch() {
    if (this.automaticCatch) return false;
    const kind = this.rhythmFishAt(this.rhythmIndex);
    if (this.moonSecured && kind === "ocean-sunfish") return false;
    if (kind === "common-stingray" && !this.isNight(kind)) return false;`);
  // Keep the original lure weights and rotation for all ordinary catches.
  // Choose the two night fish separately so a second ray is possible even
  // on consecutive casts and a secured moon cannot inflate the ray rate.
  const sceneClass = 'class AcousticFishingRun extends withIthacaBasket(BoatRhythmRun) {';
  edit(sceneClass, require('./bays/night-catch.cjs').toString() + '\n\n' + sceneClass);
  edit('    if (this.pinnedCatch) return this.rhythmIndex;', `    if (this.pinnedCatch) return this.rhythmIndex;
    const special = nightCatch(this);
    if (special) {
      const index = this.rhythmCharts.findIndex((_, i) => this.rhythmFishAt(i) === special);
      if (index >= 0) {
        this.lastWildCatch = index;
        return index;
      }
    }`);
  edit('kind !== "ocean-sunfish" || this.isNight()',
    'kind !== "ocean-sunfish" && kind !== "common-stingray"');
  // Studio basket autofill must not manufacture a quest item either.
  edit('for (const {kind} of IthacaCatches) for (let turns=0; turns<4; turns++) {',
    'for (const {kind} of IthacaCatches) if (kind !== "ocean-sunfish") for (let turns=0; turns<4; turns++) {');
  edit('      if (item.kind === "ocean-sunfish") this.moonSecured = true;\n', '');
  edit('        if (this.phase === "catch" && item.kind === "ocean-sunfish") this.moonSecured = true;\n', '');

  // A shop gift lasts until the next cast. The basket cannot discard it on the boat.
  edit('  discard() {\n    const item = this.held;\n    if (!this.bag || !item) return;\n    this.items = this.items.filter(other => other !== item);',
    `  discard() {
    const item = this.held;
    if (!this.bag || !item || item.id===this.freeWormId) return;
    this.items = this.items.filter(other => other !== item);`);

  edit('      noBait.hidden = !empty || !onDeck || urgent;',
    `      noBait.hidden = !empty || !onDeck || urgent;
      if (empty && !run.bag && !stop) window.GDFishingScene?.publish?.();
      if (!noBait.hidden) {
        const free = !run.items.length && run.coins < window.GDFishingScene?.settings?.wormPrice;
        const hint = free ? "В ЛАВКЕ МОЖНО ВЗЯТЬ ЧЕРВЯ БЕСПЛАТНО" : "НЕТ НАЖИВКИ. ЗАГЛЯНИ В ЛАВКУ";
        if (noBait.textContent !== hint) noBait.textContent = hint;
      }`);

  edit('      house.start();', '      house.start(bow);');
  edit('      // Show the released arrow while the first film frame is decoding.',
    '      bay.house.drawFlight();');
  // Freeze both the simulation and the independent rhythm clock. Never charge
  // the elapsed time in the menu to the next frame.
  edit('  function tick(now) {\n    if (document.hidden) return;',
    `  function tick(now) {
    if (document.hidden) return;
    if (window.GDFishingScene?.paused) {
      lastTime = null;
      frame = requestAnimationFrame(tick);
      return;
    }`);
  edit('    else music.resume();', '    else if (!window.GDFishingScene?.paused) music.resume();');

  edit('  get equipped() { return this.bow; }', `  get equipped() { return this.bow; }
  get light() { return this.hostLight ?? super.light; }`);
  edit('    if (this.phaseTime + 1e-8 >= this.timing[this.phase]) {',
    '    if (!this.hostLight && this.phaseTime + 1e-8 >= this.timing[this.phase]) {');

  // Unlock the deck action for this playthrough. Lighting is independent of the current view.
  edit('    if (phase !== "night") { this.lowerBow(); this.arrows.length = 0; }',
    '    if (!this.bowAvailable) { this.lowerBow(); this.arrows.length = 0; }');
  edit('  toggleBow(center) {',
    `  get bowAvailable() { return this.phase === "night" || !!this.nightSeen; }
  toggleBow(center) {`);
  edit('    if (this.inputBlocked || this.phase !== "night") return false;',
    '    if (this.inputBlocked || !this.bowAvailable) return false;');
  edit('    if (blocked() || !bow.equipped || !bow.drawing || bow.phase !== "night") return;',
    '    if (blocked() || !bow.equipped || !bow.drawing || !bow.bowAvailable) return;');
  edit('    const weapon = this.bow.phase === "night" ? ithacaEase(this.bowBlend) : 0;',
    '    const weapon = this.bow.bowAvailable ? ithacaEase(this.bowBlend) : 0;');

  // Phase changes reset phaseTime. Queued arrivals instead use the continuous scene clock,
  // so dawn cannot erase or restart a group. Only night may schedule a new group.
  edit('    return this.phase === "night" && !this.over &&',
    '    return !this.over &&');
  edit(`    this.arrivals.length = 0;
    this.enemies = this.captor ? [this.captor] : [];`,
    `    if (!this.nightSeen) {
      this.arrivals.length = 0;
      this.enemies = this.captor ? [this.captor] : [];
    }`);
  edit('      at, kind, sector:this.reverseSectors ? lastBoatSector-sector : sector',
    '      at:this.time - this.phaseTime + at, kind, sector:this.reverseSectors ? lastBoatSector-sector : sector');
  edit('    this.reverseSectors = !this.reverseSectors;',
    `    this.arrivals.sort((a,b) => a.at - b.at);
    this.reverseSectors = !this.reverseSectors;`);
  edit('    if (this.nextWave < boatWaveTimes.length && this.phaseTime + 1e-8 >= boatWaveTimes[this.nextWave]) {',
    `    if (this.phase === "night" && this.nextWave < boatWaveTimes.length &&
        this.phaseTime + 1e-8 >= boatWaveTimes[this.nextWave]) {`);
  edit('    while (this.arrivals.length && this.phaseTime + 1e-8 >= this.arrivals[0].at) {',
    '    while (this.arrivals.length && this.time + 1e-8 >= this.arrivals[0].at) {');
  edit(`    if (this.phase !== "night") return;
    this.releaseArrivals();`,
    `    if (this.phase !== "night" && !this.enemies.length && !this.arrivals.length && !this.arrows.length) return;
    this.releaseArrivals();`);

  // A hosted deck has one fixed bay until the player returns to the map.
  edit('  mountLocations() {', '  mountLocations() {\n    if (new URL(location.href).searchParams.get("bay")==="trident") return;');
  edit('if (pen===this.sail.pen)', 'if (pen===this.sail?.pen)');
  edit(`    // Keep the display surface GPU-backed after sampling the sail and foam.
    // Switching to software mid-flight also resamples the stationary hull.
    const pen = canvas.getContext("2d",{willReadFrequently:false});`,
    `    // The light blend repaints the wreck before the sail and foam read it
    // back. Keep that canvas in software to avoid synchronizing with the GPU.
    const pen = canvas.getContext("2d",{willReadFrequently:canvas.id === "wreck-trireme"});`);
  edit('function mountBoatControls(run, painting, rhythmBoard, openWater = point => point[1] > painting.horizon, house) {',
    'function mountBoatControls(run, painting, rhythmBoard, openWater = point => point[1] > painting.horizon, house, selectLocation, artwork) {');
  edit('const controls = mountBoatControls(run, camera, rhythmBoard, bay ? point => bay.openWater(point) : undefined, bay?.house);',
    'const controls = mountBoatControls(run, camera, rhythmBoard, bay ? point => bay.openWater(point) : undefined, bay?.house, bay?.selectLocation, artwork);');
  edit(`    for (const button of buttons) button.addEventListener("click", () => {
      const bow = this.camera.bow;
      if (toolbar.hidden || bow.inputBlocked || this.house.playing) return;
      byId("inlet").focus({preventScroll:true});
      const bay = bays[button.dataset.location];
      if (this.tiles===bay.tiles) return;`,
    `    this.selectLocation = location => {
      const bow = this.camera.bow, bay = bays[location];
      if (!bay || this.tiles===bay.tiles) return;`);
  edit('for (const item of buttons) item.setAttribute("aria-pressed",String(item===button));',
    'for (const item of buttons) item.setAttribute("aria-pressed",String(item.dataset.location===location));');
  edit(`      this.draw(bow.light,bow.phase,0);
    });
  }
  paintStars() {`,
    `      this.draw(bow.light,bow.phase,0);
    };
    for (const button of buttons) button.addEventListener("click", () => {
      if (toolbar.hidden || this.camera.bow.inputBlocked || this.house.playing) return;
      byId("inlet").focus({preventScroll:true});
      this.selectLocation(button.dataset.location);
    });
  }
  paintStars() {`);

  edit('    const trackValue = run.automaticCatch ? -1 : run.rhythmIndex;',
    `    const trackValue = run.automaticCatch ? -1 : run.rhythmIndex;
    const showEnding = bow.over && end.hidden && !window.GDFishingScene?.died;`);
  edit('&& !(bow.over && end.hidden)) return;', '&& !showEnding) return;');
  edit('    if (bow.over && end.hidden) {', '    if (showEnding) {');
  edit(`      else if (event.type === "shore" || event.type === "over") {
        releasePointer();
        clearFishing();
      }`,
    `      else if (event.type === "shore" || event.type === "over") {
        releasePointer();
        clearFishing();
        if (event.type === "over") window.GDFishingScene?.died?.();
      }`);

  edit(
    '  const guideLights = acoustic && makeGuideLights(guide);',
    `  const guideLights = acoustic && makeGuideLights(guide);
  if (acoustic) {
    function bindGuideButton(key, label, action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "boat-guide-action";
      button.setAttribute("aria-label", label);
      key.append(button);
      button.addEventListener("click", () => {
        if (guide.hidden) return;
        stage.focus({preventScroll:true});
        action();
      });
    }
    bindGuideButton(guide.querySelector("#guide-cast kbd"), "Закинуть удочку", act);
    bindGuideButton(guide.querySelector("#guide-shift"), "Достать лук", () => {
      sound.unlock();
      toggleBow();
    });
  }`
  );

  edit(
    '  if (acoustic) {\n    window.IthacaLocation = {',
    `  if (acoustic) {
    function snapshotForHost() {
      try {
        const state = IthacaTrade.snapshot(run);
        const activeBait = state.activeBait || run.activeBait || "bait-worm";
        return {...state, activeBait, freeWormId: run.freeWormId,
          ownsCloak: run.ownsCloak === true, cloakEquipped: run.cloakEquipped === true};
      } catch { return null; }
    }
    function setHostTime(time) {
      const phases = ["day", "evening", "night"];
      if (!time || !phases.includes(time.from) || !phases.includes(time.to) || !Number.isFinite(time.mix)) return false;
      const mix = Math.max(0, Math.min(1, time.mix));
      const weight = phase => (time.from === phase ? 1 - mix : 0) + (time.to === phase ? mix : 0);
      bow.hostLight = [weight("evening"), weight("night")];
      if (bow.phase !== time.from) {
        if (bow.phase === "night") firstAttack = false;
        if (time.from === "night" && bow.liveDeck) bow.nightSeen = true;
        bow.setPhase(time.from, true);
        if (!bow.equipped) releasePointer();
        playSounds();
        sync();
        window.GDFishingScene?.publish?.();
      }
      return true;
    }
    window.IthacaLocation = {`
  );

  edit(
    '        sync();\n      }\n    };\n  }\n  for (const button of skyButtons)',
    `        run.ownsCloak = state?.ownsCloak === true;
        run.cloakEquipped = run.ownsCloak && (state.cloakEquipped === undefined || state.cloakEquipped === true);
        run.freeWormId = state?.freeWormId;
        sync();
      },
      async setArgosCloakArt(blob) {
        if (run.cloakEquipped) await artwork?.setArgosCloakArt?.(blob);
      },
      status() {
        const end = byId("night-end"), basketDialog = byId("bag");
        const occupiedCells = run.items.reduce((cells, item) => cells + Items[item.kind].cells.length, 0);
        return {
          phase: run.phase,
          oarReturnHint: run.outOfBait || occupiedCells >= .8 * run.gridWidth * run.gridHeight,
          firstCasts: run.firstCasts,
          nightSeen: !!bow.nightSeen,
          waveActive: bow.waveActive,
          waveNumber: bow.nextWave,
          pendingArrivals: bow.arrivals.length,
          swimmers: bow.enemies.length,
          waitSeconds: run.waitSeconds,
          hookSeconds: run.hookSeconds,
          finished: !!run.finished || !!bow.over,
          dead: !!bow.over,
          bag: !!run.bag,
          basketVisible: !!basketDialog && !basketDialog.hidden,
          endVisible: !!end && !end.hidden,
          firstPerson: !!run.firstPerson,
          bowEquipped: !!bow.equipped,
          gameMouse: viewport.classList.contains("game-mouse"),
          inventoryVersion: run.inventoryVersion,
          caught: run.caught,
          repelled: run.repelled,
          currentFish: run.pending?.kind ?? run.fish ?? null,
          chartId: run.rhythmFight?.chart?.id ?? null,
          state: snapshotForHost()
        };
      },
      prepareShoreFilm(clip) { house?.prepare(clip); },
      setPaused(paused) {
        actors.film.suspend(paused);
        if (paused) {
          loseFocus();
          music.pause();
          house?.suspend(true);
        } else {
          if (!document.hidden) music.resume();
          house?.suspend(false);
          if (!run.bag) stage.focus({preventScroll:true});
        }
      },
      setTime: setHostTime,
      open(payload = {}) {
        if (!payload || typeof payload !== "object") return {ok:false, reason:"Некорректная команда."};
        if (run.phase !== "idle" || run.bag || bow.equipped || blocked()) {
          return {ok:false, reason:"Сначала завершите текущую рыбалку и закройте корзину."};
        }
        const settings = payload.settings && typeof payload.settings === "object" ? payload.settings : {};
        window.GDFishingScene = window.GDFishingScene || {};
        window.GDFishingScene.settings = settings;
        run.firstCasts = Number.isInteger(settings.firstCasts) ? settings.firstCasts : undefined;
        if (typeof IthacaAcoustic.configure === "function") IthacaAcoustic.configure(settings);
        if (payload.state) {
          try {
            IthacaLocation.importState(payload.state);
          } catch (error) {
            return {ok:false, reason:error instanceof Error ? error.message : "Не удалось загрузить корзину."};
          }
        }
        actors.film.reset();
        bow.liveDeck = payload.intent === "deck";
        bow.nightSeen = bow.liveDeck && settings.nightSeen === true;
        firstAttack = !bow.nightSeen;
        const hosted = setHostTime(payload.time);
        const requestedPhase = payload.phase || settings.phase;
        if (hosted) {
          document.documentElement.dataset.hostedFishing = "true";
          sky.setAttribute("aria-label", "Музыка рыбалки");
          selectLocation?.(payload.location === "shipwreck" ? "2" : "1");
        } else if (["day", "evening", "night"].includes(requestedPhase)) {
          bow.setPhase(requestedPhase, true);
          playSounds();
        }
        const intent = payload.intent || payload.mode || "cast";
        const trackId = payload.track || payload.chartId || settings.track || "";
        let trackIndex = -1;
        if (trackId) {
          trackIndex = run.rhythmCharts.findIndex(chart => chart.id === trackId);
          if (trackIndex < 0) return {ok:false, reason:"Партитура не найдена."};
        } else if (intent === "preview" || intent === "practice") {
          trackIndex = Math.max(0, run.rhythmCharts.findIndex(chart => chart.id === "axel-f"));
        }
        if (trackIndex >= 0) {
          if (!run.chooseRhythmFish(trackIndex)) return {ok:false, reason:"Не удалось выбрать партитуру."};
        } else {
          run.chooseRhythmFish(-1);
        }
        if (intent === "preview") {
          const chart = run.rhythmCharts[trackIndex >= 0 ? trackIndex : run.rhythmIndex];
          const previewButton = soundPanel?.querySelector("[data-listen]");
          if (previewButton && !previewButton.disabled) previewButton.click();
          else {
            void music.unlock().then(() => {
              if (!music.ctx || music.ctx.state !== "running") return;
              music.stop();
              const start = music.ctx.currentTime + .06;
              const lead = chart.beats?.[0] ?? 2.45;
              for (const note of chart.notes) music.pluck(chart, note.lane, start + note.time - lead);
            });
          }
          sync();
          return {ok:true, intent, state:snapshotForHost()};
        }
        if (intent === "practice") {
          if (run.phase !== "idle" || run.bag || bow.equipped || blocked()) {
            return {ok:false, reason:"Тренировка сейчас недоступна."};
          }
          void music.unlock();
          run.landing = [960, 525];
          run.startRhythm();
          if (run.rhythmFight) run.rhythmFight.practice = true;
          sync();
          stage.focus({preventScroll:true});
          return {ok:true, intent, state:snapshotForHost()};
        }
        if (intent !== "cast" && intent !== "deck") return {ok:false, reason:"Неизвестный режим рыбалки."};
        if (intent === "deck") {
          sync();
          return {ok:true, intent, state:snapshotForHost(), phase:run.phase};
        }
        if (run.outOfBait) return {ok:false, reason:"Нет наживки."};
        act();
        return {ok:run.phase === "cast", intent, state:snapshotForHost(), phase:run.phase};
      },
      requestClose() {
        if (bow.over) return {ok:false, dead:true};
        if (bow.pounce) return {ok:false, reason:"Нападение ещё продолжается."};
        if (run.finished) {
          const state = snapshotForHost();
          return state ? {ok:true, state, phase:run.phase, finished:true} : {ok:false, reason:"Не удалось сохранить корзину."};
        }
        if (run.bag) {
          run.toggleBag();
          sync();
        }
        if (run.bag || run.phase === "catch") {
          return {ok:false, reason:"Сначала разместите или отпустите новый улов."};
        }
        if (bow.equipped) toggleBow();
        else if (run.firstPerson) leaveFirstPerson();
        else if (run.phase !== "idle") {
          run.escape("");
          sync();
        }
        const state = snapshotForHost();
        if (!state) return {ok:false, reason:"Корзина ещё не готова к сохранению."};
        return {ok:true, state, phase:run.phase, finished:false};
      }
    };
  }
  for (const button of skyButtons)`
  );

  edit('byId("night-again").addEventListener("click", () => location.reload());',
    'byId("night-again").addEventListener("click", () => { if (window.GDFishingScene?.leave) window.GDFishingScene.leave(); else location.reload(); });');

  edit('    if (bow.equipped) return;\n    const lane = rhythmKeys.indexOf(event.code);',
    `    if (bow.equipped) return;
    // The exported basket uses a click outside the rim. Offer the same
    // empty-handed exit to keyboard players in the embedded scene.
    if (acoustic && run.bag && event.code === "Escape") {
      event.preventDefault();
      if (!event.repeat && !run.held && !inventory.drag) toggleBasket();
      return;
    }
    const lane = rhythmKeys.indexOf(event.code);`);
};
