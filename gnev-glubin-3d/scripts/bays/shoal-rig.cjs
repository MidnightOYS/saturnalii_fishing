const AbyssRig = require('./abyss-rig.cjs');

// The shoal creature has a broader, off-centre jaw and a tighter stroke.
// All poses, wound coordinates and hand-water contacts use the common mesh.
module.exports = class ShoalRig extends AbyssRig {
  constructor(...art) {
    super(...art);
    this.quick=true;
    // The shorter stroke uses the painted elbow centres of the compact body.
    this.elbow=[375,-4];
    this.forearmScale=.63;
    this.cut=[
      [0,0,1536,505,768,339],
      [0,508,700,516,134,606],
      [836,508,700,516,1402,606]
    ];
    this.lipRows=[-78,-73,-69,-63,-57,-51,-47,-39,-34,-30,-24,-8,14,164];
    this.grab={
      upper:[0,0,911,1024,452,666],far:[920,0,616,309,1018,187],
      near:[922,310,284,308,175,1356,180], scale:.00187,
      reach:[370,9],other:[-361,4],hold:[309,1046,171,24]
    };
  }
  jaw(open,u,v,x,y) {
    if(open>0) {
      // Follow the curved ink line, with both lip corners pinned.
      const t=(u-45)/112;
      const weight=open*(1-t*t);
      if(weight>0){
        const hinge=ithacaEase((v+72-31*t*t)/11)*(1-ithacaEase((v-8)/137));
        y+=(82*hinge-10)*weight;
      }
    }
    return [x,y];
  }
  snarl(ctx,open) {
    if(open<.03)return;
    const h=82*open;
    ctx.save();ctx.translate(45,-66-10*open);
    ctx.globalAlpha*=Math.min(1,open*5);
    const corner=31+10*open;
    ctx.beginPath();ctx.moveTo(-112,corner);
    ctx.quadraticCurveTo(0,-corner-4,112,corner);
    ctx.quadraticCurveTo(0,2*h-corner+5,-112,corner);
    ctx.closePath();
    ctx.fillStyle='#160911';ctx.fill();ctx.clip();
    if(this.fangs?.naturalWidth)ctx.drawImage(this.fangs,-114,-3,228,h+6);
    ctx.restore();
  }
};
