// Boat subsystem extracted from the published game bundle.
// Harbor integration lives in index.ts. The rig, hull springs, and wake math below preserve the handoff.
import {
  Vector3,
  BufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector2,
  DoubleSide,
  BufferAttribute,
  DynamicDrawUsage,
  MathUtils,
  Color,
  PlaneGeometry,
  OctahedronGeometry,
  Group,
  MeshBasicMaterial,
  MeshToonMaterial,
  DataTexture,
  RedFormat,
  BoxGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Matrix4,
  Quaternion,
  Box3,
  TextureLoader,
  SRGBColorSpace,
  RepeatWrapping,
  Line3,
  Plane,
  Triangle,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
var Cc = Uint8Array.from(
  {
    length: 32,
  },
  (s, t) => (t < 17 ? 12 : t < 22 ? 68 : t < 28 ? 150 : 245),
);
var Ea = new DataTexture(Cc, Cc.length, 1, RedFormat);
var J0 = {
  value: 0.42,
};
function ui(s, { diffuseFloor: t = 0, inkScale: e = 1 } = {}) {
  let n = new MeshToonMaterial({
    ...s,
    gradientMap: Ea,
  });
  return (
    (n.onBeforeCompile = (i) => {
      ((i.uniforms.inkStrength = J0),
        (i.uniforms.inkScale = {
          value: e,
        }),
        (i.uniforms.diffuseFloor = {
          value: t,
        }),
        (i.fragmentShader =
          `uniform float inkStrength;
uniform float inkScale;
uniform float diffuseFloor;
` + i.fragmentShader),
        (i.fragmentShader = i.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
      vec3 viewDirection = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
      float facing = abs(dot(normal, viewDirection));
      float inkEdge = smoothstep(0.06, 0.28, facing);
      outgoingLight = max(outgoingLight, diffuseColor.rgb * diffuseFloor);
      outgoingLight *= mix(1.0 - inkStrength * inkScale, 1.0, inkEdge);
      #include <opaque_fragment>
    `,
        )));
    }),
    n
  );
}
function We(s, t) {
  let e = ui(
    {
      name: s.name,
      color: s.color,
      map: s.map ?? null,
      aoMap: s.aoMap ?? null,
      emissiveMap: s.emissiveMap ?? null,
      alphaMap: s.alphaMap ?? null,
      alphaTest: s.alphaTest,
      opacity: s.opacity,
      transparent: s.transparent,
      depthWrite: s.depthWrite,
      side: s.side,
      vertexColors: s.vertexColors,
    },
    t,
  );
  if (
    (s.emissive && e.emissive.copy(s.emissive),
    s.emissiveIntensity !== void 0 &&
      (e.emissiveIntensity = s.emissiveIntensity),
    s.normalMap)
  ) {
    ((e.normalMap = s.normalMap), (e.normalMapType = s.normalMapType));
    e.normalScale.setScalar(0);
  }
  // The two approved costume materials and two cut-timber materials share ink.
  // Keep a separate shader key for the submerged hull's clip. The dog, water and HUD
  // use the original game shader. The costume's topology, skin and paint are unchanged.
  const hullPigment = s.name === "Ithaca skiff · Ionic ink";
  const paddlePigment = s.name === "Ithaca paddle · Ionic ink";
  const woodPigment = hullPigment || paddlePigment;
  if (woodPigment || s.name === "Odysseus · Ionic ink" || s.name === "Harness · Ionic ink") {
    const toon = e.onBeforeCompile;
    e.defines = { ...e.defines, ITHACA_COSTUME_INK: 1 };
    e.customProgramCacheKey = () => "ithaca-skiff-v4-" + (hullPigment ? "hull" : paddlePigment ? "paddle" : "costume");
    if (woodPigment) {
      if (e.map) e.map.anisotropy = 2;
      e.userData.ithacaTint = { value: new Color(1, 1, 1) };
    }
    e.onBeforeCompile = (shader, renderer) => {
      toon(shader, renderer);
      if (woodPigment) {
        // Native sun (direction, gradient and colour) stays untouched. The game's
        // hemisphere intensity carries the phase luminance, so only its chroma
        // comes from sceneTint. Never multiply the final image by a second grade.
        shader.uniforms.ithacaTint = e.userData.ithacaTint;
        shader.fragmentShader = "uniform vec3 ithacaTint;\n" +
          shader.fragmentShader.replace("#include <lights_fragment_end>", `
            const vec3 kY = vec3(0.2126, 0.7152, 0.0722);
            float daylight = dot(irradiance, kY);
            vec3 reflectedSky = mix(irradiance, vec3(daylight), 0.78);
            vec3 paintedSky = ithacaTint * ithacaTint;
            paintedSky /= max(0.001, dot(paintedSky, kY));
            // A diffuse white-board calibration for an illustrated (rather
            // than photo-linear) albedo; neutral white light remains white.
            irradiance = reflectedSky * min(2.44, PI / max(daylight, 0.001)) * paintedSky;
            #include <lights_fragment_end>
          `);
      }
      const shared = "varying vec4 vIonicInk; varying float vIonicUnit;\n";
      shader.vertexShader = "attribute vec4 _ink;\n" + shared +
        shader.vertexShader.replace("#include <begin_vertex>", `
          vIonicInk = _ink;
          vIonicUnit = length(modelViewMatrix[0].xyz);
          #include <begin_vertex>
        `);
      shader.fragmentShader = shared +
        shader.fragmentShader.replace("#include <opaque_fragment>", `
          // A square of the view cosine approximates distance to a rounded
          // silhouette. Bound its derivative near tubular or very thin details.
          float unitPx = max(abs(dFdx(vViewPosition.x)), abs(dFdy(vViewPosition.y))) / max(0.0001, vIonicUnit);
          float detail = 1.0 - smoothstep(.002, .014, unitPx);
          float d = facing * facing;
          float dw = length(vec2(dFdx(d), dFdy(d)));
          float radius = .08 + vIonicInk.r * 3.35;
          float density = smoothstep(.35, .84, vIonicInk.r);
          float floorInk = (.056 + .136 * density) * clamp(2.3*vIonicInk.b, 0.0, 1.0);
          floorInk *= mix(.37, 1.0, smoothstep(.008, .060, dw));
          float limitD = vIonicInk.b*vIonicInk.b;
          float rim = min(max(dw*radius + floorInk * .44, floorInk), limitD);
          float aa = min(max(.73*dw,.046), rim*.55 + .03);
          float edge = 1.0-smoothstep(max(0.0, rim-aa), rim+aa, d);
          float stepG = length(vec2(dFdx(vIonicInk.g), dFdy(vIonicInk.g)));
          float inner = clamp(.83*radius * stepG, .044, .62);
          float softness = clamp(stepG*.54, .011, .24);
          float keyLine = (1.0 - smoothstep(inner-softness, inner+softness, 1.0 - vIonicInk.g)) *
                         (1.0-smoothstep(.78, 2.1, stepG));
          float silhouette = edge * vIonicInk.a;
          // At the map scale, favour the broader limb and shoulder contours.
          float paint = max(silhouette * mix(.20+.26*density, 1.0, detail),
                            keyLine * mix(.13,.96,detail));
          // Coverage in perceptual space. The last interior pixel is warm
          // charcoal; thin highlights and dark hair stay readable at map scale.
          vec3 cocoa = vec3(.047, .020, .037);
          vec3 baseTone = sqrt(max(outgoingLight, vec3(0.0)));
          // Keep the coloured interior legible once the arm spans only 2–3 px.
          // Native linear-light result only. applyTimeOfDay() drives both the sun
          // and hemisphere; there is no time lookup, emission or unlit texture mix.
          vec3 pigment = baseTone * mix(1.16,1.0,detail);
          vec3 contour = mix(pigment, cocoa, paint);
          outgoingLight = contour * contour;
          #include <opaque_fragment>
        `);
    };
  }
  return e;
}
var ig = {
  source: "референс в лодке.fbx",
  bones: {
    Hips: {
      position: [
        0.0019522192887961864, 0.3380296841463974, -0.15585161733044023,
      ],
      quaternion: [
        -21073424118996816e-24, -0.7071067544940068, 51982038520017773e-24,
        0.707106807879085,
      ],
      scale: [0.9999999999999998, 0.9999999999999998, 1.0000000000000002],
    },
    LeftUpLeg: {
      position: [
        10553743684527106e-24, -0.023426050320267733, -0.05466079339385033,
      ],
      quaternion: [
        0.7199939698862771, 0.6872182617743338, -0.09402906826217482,
        -0.02232214893349735,
      ],
      scale: [0.9999993443489067, 0.9999945759773258, 0.999987304210663],
    },
    LeftLeg: {
      position: [
        -13969838563721027e-24, 0.23184041678905482, -651925802230835e-23,
      ],
      quaternion: [
        -0.03189817529435153, -0.040879470299111785, 0.24650849688672943,
        0.9677525175855975,
      ],
      scale: [0.9999996100199094, 0.9999994676538176, 0.9999994239330011],
    },
    LeftFoot: {
      position: [
        -7538707262333411e-22, 0.23328245184083002, -7041100134885792e-23,
      ],
      quaternion: [
        0.300167519598239, 0.3833501066626058, -0.4614057834070994,
        0.74165078436793,
      ],
      scale: [1.000002848195748, 0.9999986927230161, 1.0000012806281195],
    },
    LeftToeBase: {
      position: [
        36469276384724914e-23, 0.07944203316272219, 189512988735957e-21,
      ],
      quaternion: [
        0.24930328315960298, 0.18653774584451152, -0.04900143853905505,
        0.9490260263158382,
      ],
      scale: [0.999995452496892, 1.0000027024384581, 1.0000000471895891],
    },
    LeftToe_End: {
      position: [
        15129350286642584e-23, 0.046458526902174446, -2357914585804366e-24,
      ],
      quaternion: [
        -10943074885154252e-23, -31385536690708536e-23, 810256898710173e-22,
        0.9999999999999414,
      ],
      scale: [0.9999998807941235, 0.9999999999985615, 0.9999999999987914],
    },
    RightUpLeg: {
      position: [
        -11652414089180496e-24, -0.023426061496138628, 0.05466080084443092,
      ],
      quaternion: [
        0.7258228639810251, 0.684943243205473, 0.04986686142705511,
        0.039334715468215334,
      ],
      scale: [0.9999997615814209, 0.9999935626983647, 0.999988496303559],
    },
    RightLeg: {
      position: [
        5355104859550153e-24, 0.23184047639369956, 16763806287567462e-24,
      ],
      quaternion: [
        0.0889887068537652, -0.03867012167514512, 0.23756592658205292,
        0.9665133445814094,
      ],
      scale: [0.9999984485331971, 0.9999978275336482, 0.9999984702609257],
    },
    RightFoot: {
      position: [
        -8708966584558553e-22, 0.2332828195547662, -647517799240438e-21,
      ],
      quaternion: [
        0.17708563989583462, 0.5357748905113647, -0.5211876222484656,
        0.6402708049480337,
      ],
      scale: [0.9999998917340291, 1.0000005264230232, 1.000004588785997],
    },
    RightToeBase: {
      position: [9274702677739e-20, 0.07944225701537427, 1296712913555903e-22],
      quaternion: [
        0.23972596859682269, 0.3203917875302186, -0.08416783301338188,
        0.912576712707167,
      ],
      scale: [0.9999979034694644, 1.0000023901934112, 0.9999996681694839],
    },
    RightToe_End: {
      position: [
        -17172954654143258e-23, 0.04645850076207603, 22963473622628072e-24,
      ],
      quaternion: [
        9220140480317204e-23, 1239589472896665e-21, 6983834199481315e-24,
        0.9999999999992273,
      ],
      scale: [1.0000002384274993, 1.0000001192099301, 0.9999999999897252],
    },
    Spine: {
      position: [
        -25829618999217985e-26, 0.039043456315994096, 19153713792970095e-26,
      ],
      quaternion: [
        -37053319358094686e-24, -1357638407201041e-23, 0.16847232441447335,
        0.9857063842272621,
      ],
      scale: [0.9999999403953556, 0.9999999403953551, 1.0000000000000002],
    },
    Spine1: {
      position: [
        -5143259061701766e-24, 0.07027815282344824, 11694554265945234e-26,
      ],
      quaternion: [
        -0.005914065284928506, 0.05207964501378486, 0.1126773734176121,
        0.9922482269732902,
      ],
      scale: [0.9999999399744134, 1.0000001191362955, 0.9999999995714164],
    },
    Spine2: {
      position: [
        11197546084806831e-24, 0.07459247112818657, 11577143514684973e-25,
      ],
      quaternion: [
        0.017998799117799832, -0.04050941584946839, -0.287310046436087,
        0.956811354318143,
      ],
      scale: [0.9999998797474134, 0.9999997016613061, 0.999999643102025],
    },
    Neck: {
      position: [
        -0.0017684924842946148, 0.10547477021996121, -35810425489389217e-21,
      ],
      quaternion: [
        -0.001168108740169109, -0.045715342422549335, -0.04574857302622498,
        0.9979057125060425,
      ],
      scale: [0.9999998919528433, 0.9999999850568843, 1.0000001142904142],
    },
    Head: {
      position: [
        -1808094923783088e-23, 0.05480006337326482, 429033428575587e-23,
      ],
      quaternion: [
        -0.014865143232518255, -0.03699636914536852, -0.08182737610566171,
        0.9958486715878706,
      ],
      scale: [1.000000250147031, 0.9999998575918687, 0.9999999350933182],
    },
    HeadTop_End: {
      position: [
        -8509463300665487e-24, 0.13064758485401606, 16697306155777358e-24,
      ],
      quaternion: [
        23283438198296057e-26, -1629814103121239e-24, -8119968669673128e-24, 1,
      ],
      scale: [1.0000000000000022, 0.9999999999999977, 1.0000000000000004],
    },
    LeftShoulder: {
      position: [
        -0.0014450065209279384, 0.07063716969190226, -0.03908069228308326,
      ],
      quaternion: [
        -0.7303264328901469, 0.25205580550923623, 0.0418477995015368,
        0.6335139717482063,
      ],
      scale: [0.9999999543005679, 0.9999997540340676, 0.9999998760457366],
    },
    LeftArm: {
      position: [
        -13130142806350165e-24, 0.07847638012616001, -1882598961167048e-22,
      ],
      quaternion: [
        -0.32208550482735987, -0.1694823269818388, -0.3445520539554512,
        0.8653441725160442,
      ],
      scale: [0.9999996414510068, 0.9999994615622526, 0.9999995180412482],
    },
    LeftForeArm: {
      position: [
        3669469653133639e-23, 0.14738568012415057, -4190422897565327e-24,
      ],
      quaternion: [
        0.005225088427378558, -0.07005555771161029, -0.7785020188281596,
        0.6236982742437805,
      ],
      scale: [1.0000002524900498, 0.9999999700472857, 1.0000001614353224],
    },
    LeftHand: {
      position: [
        4129965874843933e-23, 0.13065580633511906, 14432648687279226e-24,
      ],
      quaternion: [
        -0.11630326135800823, 0.25538562163573786, 0.08970164249089382,
        0.9556177846723755,
      ],
      scale: [0.9999997639588983, 0.9999998476571085, 0.9999999451217295],
    },
    LeftHandRing1: {
      position: [
        -0.013319190759885108, 0.07458122159047753, -0.000541190085665999,
      ],
      quaternion: [
        -0.1519192144000206, -0.10055681559803217, 0.08454666384002585,
        0.9796227544794095,
      ],
      scale: [0.9999994824541273, 1.0000001421795317, 0.9999997901624585],
    },
    LeftHandRing2: {
      position: [
        21759122392772667e-24, 0.019283334112654676, -24761399597394984e-25,
      ],
      quaternion: [
        -0.3697574543193299, -0.05829352480867678, 0.04047599295482192,
        0.926414045178596,
      ],
      scale: [0.9999999743773675, 1.000000172931063, 1.0000002174194735],
    },
    LeftHandRing3: {
      position: [
        863196664979693e-22, 0.017307632058807865, 4066389974743956e-23,
      ],
      quaternion: [
        -29802284570719255e-24, -2402812694611638e-22, 39115519441520695e-24,
        0.9999999999999698,
      ],
      scale: [0.999999880790733, 0.9999998807907322, 0.999999880790734],
    },
    LeftHandRing4: {
      position: [
        -1786156650362969e-23, 0.01551424001609808, 47761028965087604e-24,
      ],
      quaternion: [
        10617074863030908e-22, 31664972431654195e-23, -8568153877367728e-23,
        0.9999999999993825,
      ],
      scale: [0.9999999999999285, 1.000000357628535, 1.000000119208489],
    },
    LeftHandThumb1: {
      position: [
        0.012450243476510345, 0.03034915935383465, -0.011083316744218141,
      ],
      quaternion: [
        -0.16888274678230358, 0.1993584965415856, -0.2821887689820715,
        0.9230949601507187,
      ],
      scale: [1.0000001054632062, 0.9999998092263997, 0.9999998123138923],
    },
    LeftHandThumb2: {
      position: [
        -1297948342693367e-22, 0.02391415704048508, 20472767814361248e-24,
      ],
      quaternion: [
        -0.03170950779881963, -0.2482893130736021, 0.17967723352193476,
        0.951347999863132,
      ],
      scale: [0.9999998573065818, 1.000000018365221, 0.9999998803201896],
    },
    LeftHandThumb3: {
      position: [
        7885425638148869e-23, 0.023149736565347273, -415302014999952e-23,
      ],
      quaternion: [
        -3725286735340184e-23, 18440185110129829e-23, 12107187793985134e-24,
        0.9999999999999822,
      ],
      scale: [1.0000000000001175, 0.9999999403954166, 1.0000001192092671],
    },
    LeftHandThumb4: {
      position: [
        8834013659475559e-24, 0.017476171511600302, -40481966667726965e-25,
      ],
      quaternion: [
        -7674096325769448e-22, 447033435580979e-22, -2803281177883026e-22,
        0.9999999999996652,
      ],
      scale: [0.9999997615816716, 1.0000001192091956, 1.000000119209204],
    },
    LeftHandMiddle1: {
      position: [
        0.00010801045982916993, 0.07528936681563406, 0.0014045848788342141,
      ],
      quaternion: [
        -0.09229583004136864, -0.08434895278649725, 0.07948333888039431,
        0.9889636661731728,
      ],
      scale: [0.9999996696227117, 0.9999999005559687, 0.9999997975894551],
    },
    LeftHandMiddle2: {
      position: [
        -6089472162629228e-24, 0.021485161283551053, -26648853013178098e-24,
      ],
      quaternion: [
        -0.2920347252149848, -0.07806398004551482, 0.062392144166312516,
        0.9511724103710503,
      ],
      scale: [1.0000000771790067, 1.0000000687866892, 0.9999999574579971],
    },
    LeftHandMiddle3: {
      position: [
        50083328040351205e-25, 0.019654646994271996, -6253636608555269e-24,
      ],
      quaternion: [
        -27939675352474374e-23, 3259628932918341e-22, 6146729937192072e-23,
        0.9999999999999059,
      ],
      scale: [0.9999999403953663, 1.0000001192093182, 1.0000000000000573],
    },
    LeftHandMiddle4: {
      position: [
        2735768336870059e-23, 0.019673888119128513, 16099278854486698e-24,
      ],
      quaternion: [
        -2235175157461388e-23, -11734666712643286e-23, 9313222644469066e-24,
        0.9999999999999927,
      ],
      scale: [0.999999940395343, 0.9999998211860583, 0.9999998211860665],
    },
    LeftHandPinky1: {
      position: [
        -0.025497817970176116, 0.07113571797037238, -0.0023317359168100182,
      ],
      quaternion: [
        -0.27680258767587973, -0.10615708458034401, 0.060878545250845614,
        0.9531027246348834,
      ],
      scale: [0.9999997258041938, 1.0000001293752434, 0.9999997397413217],
    },
    LeftHandPinky2: {
      position: [
        -4218572785541497e-23, 0.015623156283273515, 3764113243320821e-24,
      ],
      quaternion: [
        -0.2911801818679908, -0.03161495823688245, 0.009780695023708324,
        0.9560956720586274,
      ],
      scale: [0.9999999293681312, 1.0000000103987903, 0.9999999417263958],
    },
    LeftHandPinky3: {
      position: [
        -418985643124703e-22, 0.013348885216125816, 44025858458862643e-24,
      ],
      quaternion: [
        -7450549122107958e-24, 6747431023011553e-22, -8614741794054777e-24,
        0.9999999999997722,
      ],
      scale: [1.000000000000272, 0.9999998807907774, 1.0000002384184004],
    },
    LeftHandPinky4: {
      position: [
        -3888575279831219e-23, 0.013510853391782707, -15541810838293202e-24,
      ],
      quaternion: [
        -26077026968330733e-24, 27939640436305966e-25, 5820762996166446e-24,
        0.9999999999999996,
      ],
      scale: [0.9999999403953574, 1.0000002384185647, 1.0000001192093104],
    },
    LeftHandIndex1: {
      position: [
        0.015318006547611163, 0.07580585317887356, 0.0007940284789242913,
      ],
      quaternion: [
        -0.08939285455771463, -0.05576724194455394, 0.04563518112180452,
        0.9933863107951135,
      ],
      scale: [0.9999996722531412, 1.000000061382478, 0.9999996855545246],
    },
    LeftHandIndex2: {
      position: [
        -20053230159744473e-24, 0.019850344390087704, 19576000265253413e-24,
      ],
      quaternion: [
        -0.17245827346258571, -0.06748541243125074, 0.04766171215554659,
        0.9815458340699493,
      ],
      scale: [0.9999999884071112, 1.000000082536866, 0.999999808275384],
    },
    LeftHandIndex3: {
      position: [
        4002712095108052e-23, 0.01907286083446355, 31483904594509227e-24,
      ],
      quaternion: [
        -5867332472377614e-22, -2740416217930736e-22, 6985008551600746e-24,
        0.9999999999997902,
      ],
      scale: [0.9999999999998989, 0.9999999999997198, 1.0000001192093972],
    },
    LeftHandIndex4: {
      position: [
        -46144873755427085e-25, 0.01857031357591324, -5813297621060087e-24,
      ],
      quaternion: [
        -18626448189396486e-24, -11641527720117633e-25, 9313237195328908e-25,
        0.9999999999999998,
      ],
      scale: [0.9999999999999978, 1.0000001192092827, 1.0000001192092944],
    },
    RightShoulder: {
      position: [
        -0.003026279618443678, 0.07063715623905054, 0.03899013459728193,
      ],
      quaternion: [
        -0.37681589819957023, 0.6803873437647298, 0.6270071278006555,
        -0.04410121306183335,
      ],
      scale: [1.0000000507171627, 0.9999998627316833, 0.9999999979260336],
    },
    RightArm: {
      position: [
        9068072814866213e-23, 0.07847631057623103, 73389793131539705e-25,
      ],
      quaternion: [
        -0.18512639846400375, 0.8314887647669961, -0.44037772753565324,
        0.2835879242914248,
      ],
      scale: [0.9999998209572256, 0.9999997711280189, 0.9999998294692939],
    },
    RightForeArm: {
      position: [
        1297134430422453e-23, 0.14738566418348625, -13133534626508236e-23,
      ],
      quaternion: [
        0.24315598780788392, 0.2815132930266313, -0.7516422599119036,
        0.5446644366178762,
      ],
      scale: [1.0000001127502955, 0.9999997620810739, 0.9999999379942184],
    },
    RightHand: {
      position: [
        -18388349720677155e-23, 0.13802706321257907, 46908319811800325e-24,
      ],
      quaternion: [
        0.022914112115491728, -0.2793687176731077, 0.10469111973364296,
        0.9541843800869861,
      ],
      scale: [0.9999998750494922, 1.0000000048279563, 0.9999999761124734],
    },
    RightHandMiddle1: {
      position: [
        0.0030032376782315184, 0.06816580983310334, -0.0013671034657404824,
      ],
      quaternion: [
        0.1396415819529446, -0.11332744958319432, 0.13013772191454562,
        0.9750493790182161,
      ],
      scale: [0.9999996570488654, 1.0000000009021268, 0.9999996926697229],
    },
    RightHandMiddle2: {
      position: [
        29279364988088474e-24, 0.02568347656594129, 3361051770234269e-23,
      ],
      quaternion: [
        0.2983381240194768, -0.029134929291342055, 0.039420975452009,
        0.9532006644979006,
      ],
      scale: [0.9999996596769037, 0.999999844271034, 0.9999995844572594],
    },
    RightHandMiddle3: {
      position: [
        5777993999922515e-24, 0.01852751570657646, -1710426583700908e-23,
      ],
      quaternion: [
        27567147840859683e-23, -10803345818279653e-23, -8568168132980936e-23,
        0.9999999999999525,
      ],
      scale: [0.9999998807907765, 0.9999999999998492, 1.0000001192093684],
    },
    RightHandMiddle4: {
      position: [
        -33335618682128754e-24, 0.01850605058333399, -24552295918578437e-24,
      ],
      quaternion: [
        -2682209756938063e-22, 3026798717429287e-22, 7450578366245523e-23,
        0.9999999999999154,
      ],
      scale: [1.0000001192091863, 0.9999997615815851, 0.9999998807907007],
    },
    RightHandPinky1: {
      position: [
        -0.021206926030040707, 0.06065043307126544, -0.007761899481452561,
      ],
      quaternion: [
        0.1958750731816326, -0.13192935648423704, 0.15979910866680333,
        0.9584841399179621,
      ],
      scale: [0.9999995181388995, 1.0000000735059202, 0.9999995816474595],
    },
    RightHandPinky2: {
      position: [
        727305071723805e-22, 0.017871578976027314, -46656125407551485e-24,
      ],
      quaternion: [
        0.3628072454260999, 0.006104294745238289, -0.019789899398185797,
        0.9316340482296641,
      ],
      scale: [0.9999998606048847, 1.0000000104860662, 0.9999998068235711],
    },
    RightHandPinky3: {
      position: [
        11660351934006385e-24, 0.015439309599481088, 7440902699551444e-24,
      ],
      quaternion: [
        8605421387838649e-22, 23841857391127116e-23, 55877822178174325e-25,
        0.9999999999996012,
      ],
      scale: [0.9999999999999094, 0.9999998807900875, 1.0000000000008773],
    },
    RightHandPinky4: {
      position: [
        6993367718255428e-24, 0.01555547160472942, -18664237710908083e-24,
      ],
      quaternion: [
        7785857071148175e-22, -5029139391390503e-23, 65191297082803305e-25,
        0.9999999999996956,
      ],
      scale: [0.9999999403953876, 0.9999999999994551, 1.0000000000007054],
    },
    RightHandRing1: {
      position: [
        -0.01009975414519848, 0.06542071314246396, -0.005209843250122859,
      ],
      quaternion: [
        0.16869624069630862, -0.12047864161015986, 0.14339354792612408,
        0.9677110965377745,
      ],
      scale: [0.9999997682205256, 1.0000000094525514, 0.9999997004056964],
    },
    RightHandRing2: {
      position: [
        7645050731364122e-23, 0.023545776580220473, -3656407754348834e-23,
      ],
      quaternion: [
        0.38961066792091414, -0.011126980987261306, 0.013243007335741417,
        0.9208172135924256,
      ],
      scale: [0.9999999700746315, 1.0000000172637, 0.9999996393419213],
    },
    RightHandRing3: {
      position: [
        29238661131136823e-24, 0.01753937489639379, -3987667890337221e-23,
      ],
      quaternion: [
        -14305115502865829e-22, -2626328552382085e-22, -9313099822614727e-24,
        0.9999999999989422,
      ],
      scale: [1.0000001192093828, 1.0000000000006208, 0.9999999403945521],
    },
    RightHandRing4: {
      position: [
        2284918826367388e-23, 0.016016632652795126, -50824739084021076e-24,
      ],
      quaternion: [
        10319054768871044e-22, 3203748597178838e-22, 6612385169798288e-23,
        0.999999999999414,
      ],
      scale: [0.9999999403952087, 0.9999998211856079, 1.000000238419164],
    },
    RightHandThumb1: {
      position: [
        0.007133625804963795, 0.02754719477349481, 0.019165565631244996,
      ],
      quaternion: [
        0.4012641257587293, 0.19167661401839897, -0.061280206346616836,
        0.893583742279283,
      ],
      scale: [0.999999729746968, 0.9999997434418685, 0.9999996959373753],
    },
    RightHandThumb2: {
      position: [
        4344108361920007e-23, 0.02129663178880542, -1937228988335704e-25,
      ],
      quaternion: [
        -0.21647211602591246, -0.1748203121821155, 0.1929359044355504,
        0.9409322075537088,
      ],
      scale: [1.0000000584383373, 1.000000288881142, 1.00000041873178],
    },
    RightHandThumb3: {
      position: [
        -14897918454437331e-25, 0.018788607854943934, -50043844068703436e-25,
      ],
      quaternion: [
        -9126997083119807e-23, -28871019814808097e-23, 4749745159615093e-22,
        0.9999999999998412,
      ],
      scale: [0.999999761581141, 0.9999998211857535, 0.9999998807901564],
    },
    RightHandThumb4: {
      position: [
        1750352018881074e-23, 0.014161894604748732, -344917139849521e-22,
      ],
      quaternion: [
        26077127249248564e-24, 372533144957757e-23, -13969839249976993e-23,
        0.9999999999999898,
      ],
      scale: [1.0000000000000695, 0.9999998211861256, 0.9999996423722454],
    },
    RightHandIndex1: {
      position: [
        0.015085155505955405, 0.06798059461917007, 0.008313249026035752,
      ],
      quaternion: [
        0.10030949955523057, -0.05527200330300499, 0.07149455661836666,
        0.9908438516708612,
      ],
      scale: [0.9999997132787315, 0.999999692009454, 0.9999998812441887],
    },
    RightHandIndex2: {
      position: [
        7480825048311601e-23, 0.02460715251614367, 56262384862115766e-24,
      ],
      quaternion: [
        0.19723208322974684, -0.06755971531581827, 0.09804897091887103,
        0.9730989623004663,
      ],
      scale: [1.0000001450292737, 1.0000000180565687, 1.0000000622339593],
    },
    RightHandIndex3: {
      position: [
        282037066201557e-22, 0.0166140016645131, -18502965110078762e-23,
      ],
      quaternion: [
        3725289900169342e-23, -2048908694270146e-23, -11175869080864761e-24,
        0.9999999999999989,
      ],
      scale: [0.999999940395367, 0.9999999403953662, 1.0000001192092736],
    },
    RightHandIndex4: {
      position: [
        -9466180547756942e-23, 0.016160574219126506, 3845407270386403e-23,
      ],
      quaternion: [
        4135072381451291e-22, -39488060231592806e-23, -8381797766268301e-24,
        0.9999999999998364,
      ],
      scale: [1.0000001192093693, 1.0000000000001488, 0.9999999999997422],
    },
  },
};
var Lc = {
  position: [-0.12396231611579332, 0.03447905009747532, -0.07315814792893598],
  quaternion: [
    0.29135333442958666, -0.04413701184184865, -0.23065322178280773,
    0.9273425733085883,
  ],
  scale: [1.0000000810081913, 1.000000067235021, 0.9999999876554051],
};
var bo = new Vector3(0, 1, 0);
var Dc = new Vector3(1, 0, 0);
var odysseusUrl = new URL("./assets/odysseus.glb", import.meta.url).href;
var Fc = 41.4;
var sg;
var rg;
var og;
function loadOdysseus() {
  return (
    (sg ??= new GLTFLoader().loadAsync(odysseusUrl).then(
      ({ scene: s }) => (
        s.traverse((t) => {
          t.isMesh &&
            (t.isSkinnedMesh && (t.frustumCulled = !1),
            (t.material = Array.isArray(t.material)
              ? t.material.map(We)
              : We(t.material)));
        }),
        s
      ),
    )),
    sg
  );
}
function fb() {
  let s = new Group(),
    t = ui({
      color: 12223051,
    }),
    e = ui({
      color: 6831660,
    }),
    n = new Mesh(new CylinderGeometry(0.46, 0.54, 25, 8), t);
  ((n.rotation.z = -Math.PI / 2), (n.position.x = 12.5));
  let i = new Mesh(new CylinderGeometry(0.65, 0.65, 3, 8), e);
  i.rotation.z = -Math.PI / 2;
  let r = new Mesh(new BoxGeometry(8, 0.6, 4.2), t);
  return ((r.position.x = 26), s.add(n, i, r), s);
}
var OdysseusPose = class {
  constructor(t, e) {
    ((this.boat = t),
      (this.modelRoot = new Group()),
      (this.modelRoot.rotation.y = Math.PI / 2),
      this.modelRoot.scale.setScalar(Fc),
      t.add(this.modelRoot));
    let n = new Mesh(
      new BoxGeometry(6, 1.4, 20),
      ui({
        color: 10318407,
      }),
    );
    (n.position.set(-3, 19.5, 0),
      t.add(n),
      (this.seat = n),
      (this.oars = [-1, 1].map((o) => {
        let a = fb();
        return (
          t.add(a),
          {
            side: o,
            oar: a,
          }
        );
      })),
      (rg ??= new GLTFLoader()
        .loadAsync(new URL("./assets/oar.glb", import.meta.url).href)
        .then(({ scene: o }) => o)));
    let i = rg.then((o) => {
      for (let { oar: a } of this.oars) {
        a.clear();
        let l = o.clone();
        (l.scale.setScalar(Fc),
          (l.rotation.y = Math.PI),
          (l.position.x = 0.4671348333 * Fc - 4),
          (a.userData.bladeX = l.position.x + 0.61 * Fc),
          l.traverse((c) => {
            c.isMesh &&
              (c.material = Array.isArray(c.material)
                ? c.material.map(We)
                : We(c.material));
          }),
          a.add(l));
      }
    });
    ((this.rowPhase = 0),
      (this.rowBlend = 0),
      (this.wristGoals = [new Vector3(), new Vector3()]));
    let r = loadOdysseus()
      .then((o) => {
        let a = cloneSkeleton(o);
        this.modelRoot.add(a);
        let l = new Map();
        ((this.bones = l),
          a.traverse((c) => {
            c.isBone && l.set(c.name.replace(/^mixamorig:?/, ""), c);
          }));
        for (let [c, h] of l) {
          let u = ig.bones[c];
          u &&
            (h.position.fromArray(u.position),
            h.quaternion.fromArray(u.quaternion),
            h.scale.fromArray(u.scale));
        }
        return (
          (this.spine = l.get("Spine1")),
          (og ??= new GLTFLoader()
            .loadAsync(new URL("./assets/quiver.glb", import.meta.url).href)
            .then(
              ({ scene: c }) => (
                c.traverse((h) => {
                  h.isMesh &&
                    (h.material = Array.isArray(h.material)
                      ? h.material.map(We)
                      : We(h.material));
                }),
                c
              ),
            )),
          (this.quiverReady = og.then((c) => {
            let h = c.clone();
            (h.position.fromArray(Lc.position),
              h.quaternion.fromArray(Lc.quaternion),
              h.scale.fromArray(Lc.scale),
              this.spine.add(h));
          })),
          (this.head = l.get("Head")),
          (this.limbs = ["Left", "Right"].map((c, h) => ({
            side: h ? 1 : -1,
            arm: ["Arm", "ForeArm", "Hand", "HandMiddle1"].map((u) =>
              l.get(c + u),
            ),
            leg: ["UpLeg", "Leg", "Foot", "ToeBase"].map((u) => l.get(c + u)),
            fingers: ["Index", "Middle", "Ring", "Pinky", "Thumb"].map((u) =>
              [1, 2, 3].map((d) => l.get(c + "Hand" + u + d)),
            ),
          }))),
          (this.rest = new Map(
            [...l.values()].map((c) => [c, c.quaternion.clone()]),
          )),
          (this.restPositions = new Map(
            [...l.values()].map((c) => [c, c.position.clone()]),
          )),
          a.updateWorldMatrix(!0, !0),
          (this.seatedHands = this.limbs.map(({ arm: c }) =>
            this.positionOf(c[2]),
          )),
          (this.seatedPalms = this.limbs.map(({ arm: c }) =>
            this.positionOf(c[3]).sub(this.positionOf(c[2])).normalize(),
          )),
          (this.palmOffsets = this.limbs.map(({ arm: c, side: h }) =>
            c[2]
              .worldToLocal(c[3].getWorldPosition(new Vector3()))
              .multiplyScalar(0.78)
              .add(new Vector3(0, 0, h * 0.024)),
          )),
          (this.handBases = this.limbs.map(({ arm: c, fingers: h }) => {
            let u = c[2],
              d = u.worldToLocal(h[0][0].getWorldPosition(new Vector3())),
              f = u.worldToLocal(h[3][0].getWorldPosition(new Vector3())),
              p = d.sub(f).normalize(),
              y = u.worldToLocal(c[3].getWorldPosition(new Vector3()));
            return (
              y.addScaledVector(p, -y.dot(p)).normalize(),
              new Matrix4().makeBasis(p, y, p.clone().cross(y)).invert()
            );
          })),
          this.update(0, 0, false),
          e.removeFromParent(),
          this.quiverReady
        );
      });
    this.ready = Promise.all([r, i]);
  }
  positionOf(t) {
    return this.boat.worldToLocal(t.getWorldPosition(new Vector3()));
  }
  useHullSeat() {
    this.seat.removeFromParent();
  }
  oarHandTarget(t, e, n) {
    return (
      this.seatedHands?.[t < 0 ? 0 : 1]?.clone() ??
      new Vector3(-4.4, 22.2, t * 8)
    ).add(new Vector3(3.2 * e, 1.8 * n, 0));
  }
  aimBone(t, e, n) {
    let i = t.parent.getWorldQuaternion(new Quaternion()).invert(),
      r = t.getWorldPosition(new Vector3()),
      o = e
        .getWorldPosition(new Vector3())
        .sub(r)
        .applyQuaternion(i)
        .normalize(),
      a = this.boat
        .localToWorld(n.clone())
        .sub(r)
        .applyQuaternion(i)
        .normalize();
    t.quaternion.premultiply(new Quaternion().setFromUnitVectors(o, a));
  }
  poseLimb(t, e, n, i) {
    let [r, o, a, l] = t;
    for (let _ of [r, o, a]) _.quaternion.copy(this.rest.get(_));
    let c = this.positionOf(r),
      h = this.positionOf(o),
      u = this.positionOf(a),
      d = h.distanceTo(c),
      f = u.distanceTo(h),
      p = e.clone().sub(c),
      y = MathUtils.clamp(p.length(), Math.abs(d - f) + 0.01, d + f - 0.01);
    p.normalize();
    let g = (d * d - f * f + y * y) / (2 * y),
      m = n.clone().addScaledVector(p, -n.dot(p)).normalize(),
      v = c
        .clone()
        .addScaledVector(p, g)
        .addScaledVector(m, Math.sqrt(Math.max(0, d * d - g * g))),
      x = c.clone().addScaledVector(p, y);
    return (
      this.aimBone(r, o, v),
      this.aimBone(o, a, x),
      this.aimBone(a, l, x.clone().add(i)),
      this.positionOf(a).addScaledVector(i, 1.05)
    );
  }
  oarGrip(t) {
    let e = this.limbs[t].arm[2];
    return this.boat.worldToLocal(e.localToWorld(this.palmOffsets[t].clone()));
  }
  gripOar(t, e) {
    let { fingers: n, side: i } = this.limbs[t];
    for (let [r, o] of n.entries())
      for (let [a, l] of o.entries()) {
        if (!l) continue;
        let c = (r === 4 ? [0.35, 0.9, 1.1][a] : [0.55, 0.85, 1.1][a]) * i * e;
        l.quaternion
          .copy(this.rest.get(l))
          .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), c));
      }
  }
  alignOarHand(t) {
    let { side: e, arm: n } = this.limbs[t],
      i = n[2],
      r = this.boat.getWorldQuaternion(new Quaternion()),
      o = i.parent.getWorldQuaternion(new Quaternion()).invert();
    for (let a = 0; a < 2; a++) {
      let l = this.oarGrip(t)
          .sub(new Vector3(0.6, 17.5, e * 13.1))
          .normalize(),
        c = Dc.clone().addScaledVector(l, -Dc.dot(l)).normalize(),
        h = new Matrix4().makeBasis(l, c, l.clone().cross(c));
      (h.multiply(this.handBases[t]),
        i.quaternion.setFromRotationMatrix(h).premultiply(r).premultiply(o));
    }
  }
  update(dt, speed, rowing) {
    this.rowBlend = MathUtils.lerp(this.rowBlend, rowing ? 1 : 0, dt ? 1 - Math.exp(-dt * 12) : 1);
    const entryPhase = Math.PI * 1.5;
    const cycle = Math.PI * 2;
    const wasRowing = this.oarStrokeActive;
    this.oarStrokeActive = rowing && this.rowBlend > 0.28;
    if (this.oarStrokeActive && !wasRowing) this.rowPhase = entryPhase - 0.22;
    const previousPhase = this.rowPhase;
    if (rowing) this.rowPhase += dt * (3.3 + Math.min(speed, 190) * 0.03);
    this.oarEnteredWater = this.oarStrokeActive &&
      Math.floor((this.rowPhase - entryPhase) / cycle) > Math.floor((previousPhase - entryPhase) / cycle);

    const y = Math.sin(this.rowPhase) * this.rowBlend;
    const g = Math.cos(this.rowPhase) * this.rowBlend;
    this.updateOars(y, g);
    if (!this.limbs) return;
    for (const [bone, rest] of this.rest) bone.quaternion.copy(rest);
    for (const [bone, rest] of this.restPositions) bone.position.copy(rest);

    const parentRotation = this.spine.parent.getWorldQuaternion(new Quaternion()).invert();
    const crewRotation = this.boat.getWorldQuaternion(new Quaternion());
    const axis = new Vector3(0, 0, 1).applyQuaternion(crewRotation).applyQuaternion(parentRotation);
    this.spine.quaternion.premultiply(new Quaternion().setFromAxisAngle(axis, -0.12 * y));
    let M = this.limbs.map(({ side: P, arm: F }, L) => {
      let k = this.oarHandTarget(P, y, g),
        X = this.seatedPalms[L].clone();
      if (this.rowBlend < 0.001)
        return (this.alignOarHand(L), this.gripOar(L, 1), this.oarGrip(L));
      let z = this.wristGoals[L];
      return (
        z.copy(k),
        this.poseLimb(F, z, new Vector3(-0.25, -1, P * 0.75), X),
        this.alignOarHand(L),
        this.gripOar(L, 1),
        this.oarGrip(L)
      );
    });
    this.updateOars(y, g, M);
  }
  updateOars(t, e, n) {
    for (let [i, { side: r, oar: o }] of this.oars.entries()) {
      let a = n?.[i] ?? this.oarHandTarget(r, t, e);
      o.position.copy(a);
      let c = new Vector3(0.6, 17.5, r * 13.1).sub(a).normalize();
      o.quaternion.setFromUnitVectors(Dc, c);
    }
  }
};
var ag = {
  tripoRoot: {
    position: [0.0856072, 0.1961562, -0.6017275],
    quaternion: [0.1247885, -0.5852068, -0.2096689, 0.7733044],
    scale: [1, 0.9999999, 1.0000001],
  },
  bone_20: {
    position: [0.1452176, 0.304665, 0.0014107],
    quaternion: [-0.3857287, -0.3307095, -0.6326426, 0.5844724],
    scale: [0.9999999, 0.9999999, 1],
  },
  bone_21: {
    position: [0, 0.0627344, 1e-7],
    quaternion: [0.0731395, 0.3244449, 0.1345032, 0.9334318],
    scale: [0.9999999, 1.0000002, 0.9999999],
  },
  tripoTail_0: {
    position: [0, 0.0356601, 0],
    quaternion: [0.0193312, 0.452983, 0.0450904, 0.8901683],
    scale: [0.9999998, 0.9999996, 0.9999997],
  },
  tripoTail_1: {
    position: [0, 0.0408751, 0],
    quaternion: [-1e-7, 3e-7, 0.1108135, 0.9938412],
    scale: [0.9999998, 0.9999998, 1],
  },
  tripoTail_2: {
    position: [0, 0.043301, 0],
    quaternion: [-1e-7, 0, 0.181941, 0.9833095],
    scale: [0.9999998, 1.0000004, 1.0000001],
  },
  tripoTail_3: {
    position: [0, 0.0491258, 0],
    quaternion: [0, -2e-7, 0.3355108, 0.9420364],
    scale: [0.9999998, 0.9999997, 0.9999999],
  },
  tripoTail_4: {
    position: [0, 0.037064, 0],
    quaternion: [0, 1e-7, 0.1994441, 0.9799092],
    scale: [1.0000004, 1.0000001, 0.9999999],
  },
  tripoTail_5: {
    position: [0, 0.0397235, 0],
    quaternion: [0, -3e-7, -2e-7, 1],
    scale: [0.9999999, 0.9999999, 1.0000001],
  },
  tripo1_Right_Limb_0: {
    position: [0.1269377, 0.2772452, -0.062569],
    quaternion: [0.9762833, 0.1700026, -0.0472778, 0.1254389],
    scale: [0.999996, 0.9999998, 0.9999931],
  },
  tripo1_Right_Limb_1: {
    position: [0, 0.123154, 0],
    quaternion: [-0.099153, -0.1550105, 0.2533167, 0.9497216],
    scale: [0.9999999, 0.9999999, 1.0000001],
  },
  tripo1_Right_Limb_2: {
    position: [0, 0.1047003, 0],
    quaternion: [0.0724994, 0.0862426, 0.4962561, 0.8608344],
    scale: [1, 1.0000002, 0.9999999],
  },
  tripo1_Right_Limb_3: {
    position: [1e-7, 0.0769544, 0],
    quaternion: [-0.0070542, 141e-6, -0.0076076, 0.9999462],
    scale: [1.0014577, 1.023769, 1.4648005],
  },
  tripo1_Left_Limb_0: {
    position: [0.1269376, 0.2772451, 0.068437],
    quaternion: [0.9878255, 0.1457696, 0.0128539, -0.0527891],
    scale: [1.000001, 0.9999999, 1.0000041],
  },
  tripo1_Left_Limb_1: {
    position: [0, 0.1235679, 0],
    quaternion: [-0.1632762, -0.0146282, 0.2783187, 0.9463961],
    scale: [1.0000002, 1.0000001, 0.9999999],
  },
  tripo1_Left_Limb_2: {
    position: [0, 0.1047002, 0],
    quaternion: [-0.2138848, -0.2083084, 0.5546739, 0.7766581],
    scale: [1.0000001, 1.0000001, 1.0000001],
  },
  tripo1_Left_Limb_3: {
    position: [0, 0.0769543, 0],
    quaternion: [0.0100304, -3794e-7, -0.0090033, 0.9999091],
    scale: [1.000504, 1.0124172, 1.4733187],
  },
  tripoSpine_0: {
    position: [0.0623991, 0.2851334, -0.0190869],
    quaternion: [0.0176434, 0.0191436, 0.6863724, 0.7267842],
    scale: [1, 1, 1],
  },
  tripoSpine_1: {
    position: [0, 0.0701392, 0],
    quaternion: [0.0919468, 0.0400634, 0.260359, 0.9602884],
    scale: [0.9999998, 0.9999997, 1],
  },
  tripoSpine_2: {
    position: [0, 0.113383, 0],
    quaternion: [0.3492414, 0.1005762, -0.0386906, 0.9308157],
    scale: [1.0000002, 1, 0.9999999],
  },
  tripoHead_0: {
    position: [-0.0115402, 0.1335237, -9973e-7],
    quaternion: [-0.0533452, 0.0040855, -0.1282413, 0.9902988],
    scale: [0.9999998, 0.9999999, 0.9999998],
  },
  tripoHead_1: {
    position: [0, 0.0414388, 0],
    quaternion: [0.0034395, 0.0421774, -0.4637259, 0.8849675],
    scale: [0.9999998, 0.9999999, 0.9999998],
  },
  tripoHead_2: {
    position: [0, 0.0695856, 0.0635674],
    quaternion: [0.3703892, 0.0120221, 0.0647246, 0.9265409],
    scale: [0.9999998, 0.9999999, 1],
  },
  tripoHead_3: {
    position: [-1e-7, 0.0113994, 0],
    quaternion: [-7e-7, 9e-7, -9e-7, 1],
    scale: [0.9999999, 0.9999999, 0.9999999],
  },
  bone_8: {
    position: [0, 0.0880387, -0.0290586],
    quaternion: [-0.0895279, 0.9644692, -0.1700764, 0.1812674],
    scale: [0.9999999, 1, 0.9999999],
  },
  bone_9: {
    position: [0, 0.0113996, -1e-7],
    quaternion: [-8e-7, -1e-7, -1e-6, 1],
    scale: [0.9999999, 0.9999999, 0.9999996],
  },
  tripoSpine_3: {
    position: [-0.036478, 0.0143102, 0.076547],
    quaternion: [0.0338343, -0.0095063, 0.740389, 0.6712593],
    scale: [0.9999999, 0.9999998, 0.9999996],
  },
  tripo0_Left_Limb_0: {
    position: [0, 0.0990982, 0],
    quaternion: [0.6048429, 0.7857964, 0.1291624, 0.0024692],
    scale: [1, 1, 0.9999999],
  },
  tripo0_Left_Limb_1: {
    position: [0, 0.1308286, 0],
    quaternion: [0.185212, 0.191304, 0.1990288, 0.9431261],
    scale: [0.9999998, 0.9999999, 1.0000001],
  },
  tripo0_Left_Limb_2: {
    position: [0, 0.0436214, 0],
    quaternion: [-0.0770548, 0.1220398, 0.1815145, 0.9727391],
    scale: [0.9999997, 0.9999999, 0.9999997],
  },
  tripo0_Left_Limb_3: {
    position: [1e-7, 0.0245629, 0],
    quaternion: [0.289718, 0.0573316, -0.2066346, 0.9327801],
    scale: [1.0000002, 1.0000001, 1.0000001],
  },
  tripo0_Right_Limb_0: {
    position: [-0.0472935, 0.0430394, -0.064303],
    quaternion: [-0.5992637, 0.7984359, 0.0577516, 0.0069207],
    scale: [1.0000001, 0.9999999, 0.9999999],
  },
  tripo0_Right_Limb_1: {
    position: [0, 0.0990981, 0],
    quaternion: [-0.3305738, 0.0487613, 0.2458437, 0.9098924],
    scale: [0.9999997, 1, 0.9999999],
  },
  tripo0_Right_Limb_2: {
    position: [0, 0.1315363, 0],
    quaternion: [0.0640158, -0.558406, 0.117223, 0.8187451],
    scale: [0.9999999, 1, 0.9999998],
  },
  tripo0_Right_Limb_3: {
    position: [0, 0.0437276, 0],
    quaternion: [0.240014, -0.0308449, 0.4708007, 0.8484035],
    scale: [0.9999999, 0.9999999, 0.9999998],
  },
  tripo0_Right_Limb_4: {
    position: [0, 0.0245629, 0],
    quaternion: [-0.3793892, -0.0989261, -0.4052911, 0.8258429],
    scale: [1.0000001, 1.0000002, 1],
  },
};
var lg = {
  tripo1_Left_Limb_0: [
    [
      [0.1269377, 0.2772451, 0.068437],
      [0.9878255, 0.1457697, 0.0128539, -0.0527891],
      null,
    ],
    [
      [0.1238074, 0.2788202, 0.0671735],
      [0.9878263, 0.1501995, 0.0403425, -0.0034424],
      null,
    ],
  ],
  tripo1_Left_Limb_1: [
    [[0, 0.1235679, 0], [0.0719877, 0.0349094, -0.4760704, 0.8757603], null],
    [
      [-6953e-7, 0.1223682, 4077e-7],
      [0.0381553, 0.049146, -0.4055535, 0.9119513],
      null,
    ],
  ],
  tripo1_Left_Limb_2: [
    [[0, 0.1047002, 0], [-0.1346206, -0.1102987, 0.1172736, 0.9777312], null],
    [
      [-2054e-7, 0.1054781, -2171e-7],
      [-0.1342205, -0.1059604, 0.1224362, 0.9776332],
      null,
    ],
  ],
  tripo1_Left_Limb_3: [
    [
      [0, 0.0769544, 0],
      [0.0100304, -3794e-7, -0.0090033, 0.9999091],
      [1.000504, 1.0124172, 1.4733188],
    ],
    [
      [1989e-7, 0.0800215, -0.0200779],
      [0.0036498, 9374e-7, -0.0074658, 0.999965],
      [1.0015212, 1.0303166, 1.4601584],
    ],
  ],
  tripo1_Right_Limb_0: [
    [
      [0.1269377, 0.2772451, -0.062569],
      [0.9878942, 0.152027, -0.0288561, -0.010961],
      null,
    ],
    [
      [0.128931, 0.2771128, -0.0629869],
      [0.9885436, 0.145945, -0.0018075, 0.0384485],
      null,
    ],
  ],
  tripo1_Right_Limb_1: [
    [[0, 0.123154, 0], [-0.0483309, -0.0571957, -0.4068495, 0.9104209], null],
    [
      [9022e-7, 0.1229866, -241e-7],
      [-0.0841817, -0.0353237, -0.4749065, 0.8752882],
      null,
    ],
  ],
  tripo1_Right_Limb_2: [
    [[0, 0.1047004, 0], [0.1242038, 0.1357721, 0.1254615, 0.974884], null],
    [
      [-847e-7, 0.103975, -1859e-7],
      [0.1244545, 0.1405857, 0.1207292, 0.9747672],
      null,
    ],
  ],
  tripo1_Right_Limb_3: [
    [
      [0, 0.0769544, 0],
      [-0.0070542, 141e-6, -0.0076076, 0.9999462],
      [1.0014577, 1.0237691, 1.4648008],
    ],
    [
      [1162e-7, 0.0779493, -0.0206028],
      [-0.0137567, 0.0015941, -0.0089958, 0.9998636],
      [1.0005664, 1.0193309, 1.4685024],
    ],
  ],
  tripoSpine_2: [
    [[0, 0.1133829, 0], [0.1804021, 0.0414016, -0.0203517, 0.9825105], null],
    [
      [-4095e-7, 0.1148387, -3045e-7],
      [-0.1782203, -0.0732612, -0.031351, 0.9807586],
      null,
    ],
  ],
  tripo0_Right_Limb_0: [
    [
      [-0.0299721, 0.0469383, -0.0593668],
      [0.835176, -0.5371832, 0.0852014, 0.081584],
      null,
    ],
    [
      [0.0155068, 0.0469321, -0.0683016],
      [0.9464605, -0.232235, 157e-7, -0.2242309],
      null,
    ],
  ],
  tripo0_Right_Limb_1: [
    [[0, 0.0990981, 0], [0.009821, -0.0507293, 0.1412003, 0.9886317], null],
    [
      [-6662e-7, 0.0990036, -3306e-7],
      [-0.0456383, -0.0093735, 0.2216523, 0.9740121],
      null,
    ],
  ],
  tripo0_Right_Limb_2: [
    [[0, 0.1315363, 0], [0.1978904, -0.0354542, 0.315397, 0.9274196], null],
    [
      [-0.0020778, 0.13556, 1746e-7],
      [0.2943065, 0.0316401, 0.4162342, 0.8597277],
      null,
    ],
  ],
  tripo0_Right_Limb_3: [
    [[0, 0.0437276, 0], [0.1948194, -0.0500535, 0.3881491, 0.8993777], null],
    [
      [5636e-7, 0.0467597, -0.001041],
      [0.1802727, -0.0147155, 0.3874885, 0.9039568],
      null,
    ],
  ],
  tripo0_Right_Limb_4: [
    [[0, 0.0245629, 0], [-0.3642189, -0.101917, -0.3918055, 0.8387168], null],
    [
      [-5944e-7, 0.0248702, 347e-6],
      [-0.3735104, -0.1150701, -0.4078224, 0.8251846],
      null,
    ],
  ],
  tripoSpine_3: [
    [
      [0.0135424, 0.0490741, 0.0648152],
      [-0.0265536, 0.2246243, 0.9466276, 0.229641],
      null,
    ],
    [
      [-0.0302313, 0.048306, 0.0561203],
      [0.0629261, -0.080341, 0.8384558, 0.5353293],
      null,
    ],
  ],
  tripo0_Left_Limb_0: [
    [[0, 0.0990981, 0], [0.2578865, 0.9656278, -0.0325063, 87e-5], null],
    [
      [-2544e-7, 0.0990427, 451e-7],
      [0.1770873, 0.9830577, 0.019534, -0.0430821],
      null,
    ],
  ],
  tripo0_Left_Limb_1: [
    [[0, 0.1308288, 0], [-0.2352834, -0.0111797, 0.4210727, 0.8759078], null],
    [
      [456e-7, 0.1297373, 5763e-7],
      [-0.1302352, 0.0420891, 0.317293, 0.9383989],
      null,
    ],
  ],
  tripo0_Left_Limb_2: [
    [[0, 0.0436214, 0], [0.0177319, 0.0865532, 0.2580637, 0.9620796], null],
    [
      [-7679e-7, 0.0407321, -195e-7],
      [7364e-7, 0.1198735, 0.2490286, 0.9610487],
      null,
    ],
  ],
  tripo0_Left_Limb_3: [
    [null, [0.2742887, 0.0075208, -0.235091, 0.9324384], null],
    [null, [0.2639308, 0.0034727, -0.2126135, 0.9408103], null],
  ],
};
function cg(s, t) {
  let e = t.replace(/^tripo::?/, "tripo"),
    n = null;
  return (
    s.traverse((i) => {
      !n && i.isBone && i.name.replace(/^tripo::?/, "tripo") === e && (n = i);
    }),
    n
  );
}
var pb = [
  ["tripo0_Left_Limb_0", "tripo0_Left_Limb_2"],
  ["tripo0_Right_Limb_1", "tripo0_Right_Limb_3"],
];
function hg(s) {
  let t = new Quaternion(),
    e = new Quaternion(),
    n = new Vector3(),
    i = new Vector3(),
    r = new Vector3(),
    o = pb.map((a) => a.map((l) => cg(s, l)));
  return (a = 1) => {
    for (let [l, c] of o) {
      if (!l || !c) continue;
      (c.getWorldPosition(n),
        s.worldToLocal(r.copy(n)),
        (r.z = Math.max(r.z, -0.825)));
      let h = MathUtils.clamp((-0.65 - r.z) / 0.175, 0, 1),
        u = MathUtils.lerp(0.112, 0.055, h);
      ((r.x = MathUtils.clamp(r.x, -u, u)),
        (r.y = Math.max(r.y, MathUtils.lerp(0.48, 0.575, h))),
        l.worldToLocal(i.copy(n)).normalize(),
        s.localToWorld(r),
        l.worldToLocal(r).normalize(),
        e.copy(l.quaternion).multiply(t.setFromUnitVectors(i, r)),
        l.quaternion.slerp(e, a));
    }
  };
}
var Ff = new Vector3(1, 0, 0);
var Ca = new Vector3(0, 1, 0);
var Ra = new Vector3(0, 0, 1);
var ug = 11.6;
var Nc = 23.2;
function hn(s, t, e) {
  let n = Math.max(0, Math.min(1, (s - t) / e));
  return Math.sin(Math.PI * n) ** 2;
}
function mb(s, t) {
  let e = t.get("tripoHead_0")?.node,
    n = t.get("tripoHead_1")?.liePosition;
  if (!e || !n) return () => {};
  let i = new Quaternion();
  for (let h = e; h && h !== s; h = h.parent) {
    let u = h.name.replace(/^tripo::?/, "tripo");
    i.premultiply(t.get(u)?.lieRotation ?? h.quaternion);
  }
  let r = n.clone().applyQuaternion(i),
    o = i.invert(),
    a = Ca.clone().applyQuaternion(o),
    l = r.cross(Ca).normalize().applyQuaternion(o),
    c = new Quaternion();
  return (h, u) => {
    let d =
        MathUtils.smoothstep(h, 0.45, 1.15) *
        (1 - MathUtils.smoothstep(h, 2.45, 3.45)),
      f =
        MathUtils.smoothstep(h, 7.3, 8.15) *
        (1 - MathUtils.smoothstep(h, 9.5, 10.85)),
      p = hn(h, 16, 2.2),
      y = 0.52 * d - 0.46 * f + 0.2 * p,
      g = 0.41 * d + 0.29 * f + 0.16 * p;
    (e.quaternion.multiply(c.setFromAxisAngle(a, y * u)),
      e.quaternion.multiply(c.setFromAxisAngle(l, g * u)));
  };
}
function gb(
  { chest: s, moveHead: t, leftEar: e, rightEar: n, tailTip: i, offset: r },
  o,
  a,
) {
  let l = o % Nc,
    c = Math.sin(o * ((2 * Math.PI) / (Nc / 6)));
  if (s) {
    let p = 1 + 0.048 * c * a;
    s.scale.multiplyScalar(p);
    for (let y of s.children)
      (y.position.divideScalar(p), y.scale.divideScalar(p));
  }
  t(l, a);
  let h = hn(l, 0.3, 0.48) + 0.7 * hn(l, 15.8, 0.42),
    u = hn(l, 7.12, 0.43) + 0.55 * hn(l, 8.38, 0.36);
  (e?.quaternion.multiply(r.setFromAxisAngle(Ra, 0.36 * h * a)),
    n?.quaternion.multiply(r.setFromAxisAngle(Ra, -0.36 * u * a)));
  let d = hn(l, 2.8, 0.95) + 0.75 * hn(l, 18.4, 1.3),
    f = Math.sin(l * 10) * d;
  i?.quaternion.multiply(r.setFromAxisAngle(Ff, 0.22 * f * a));
}
function createDogPose(s) {
  let t = new Map();
  s.traverse((m) => {
    if (!m.isBone) return;
    let v = m.name.replace(/^tripo::?/, "tripo"),
      x = ag[v];
    t.set(v, {
      node: m,
      awakePosition: m.position.clone(),
      awakeRotation: m.quaternion.clone(),
      awakeScale: m.scale.clone(),
      liePosition: x?.position
        ? new Vector3().fromArray(x.position)
        : m.position.clone(),
      lieRotation: x?.quaternion
        ? new Quaternion().fromArray(x.quaternion).normalize()
        : m.quaternion.clone(),
      lieScale: x?.scale ? new Vector3().fromArray(x.scale) : m.scale.clone(),
    });
  });
  let e = Object.entries(lg).flatMap(([m, v]) => {
      let x = t.get(m);
      if (!x) return [];
      let _ = v.map(([C, w, E]) => ({
        position: C ? new Vector3().fromArray(C) : x.awakePosition,
        rotation: w
          ? new Quaternion().fromArray(w).normalize()
          : x.awakeRotation,
        scale: E ? new Vector3().fromArray(E) : x.awakeScale,
      }));
      return [
        (C, w) => {
          let E = _[C];
          (x.node.position.lerp(E.position, w),
            x.node.quaternion.slerp(E.rotation, w),
            x.node.scale.lerp(E.scale, w));
        },
      ];
    }),
    n = [
      ["tripoSpine_1", Ff],
      ["tripoHead_0", Ca, Ra],
      ["tripoHead_1", Ff],
      ["tripoHead_2", Ra],
      ["bone_8", Ra],
      ["tripoTail_1", Ca],
      ["tripoTail_3", Ca],
    ].map(([m, v, x]) => {
      let _ = t.get(m);
      if (!_) return () => {};
      let C = v.clone().applyQuaternion(_.awakeRotation.clone().invert()),
        w = x?.clone().applyQuaternion(_.awakeRotation.clone().invert()),
        E = new Quaternion();
      return (R, b) => {
        let M = _.node;
        (M.quaternion.multiply(E.setFromAxisAngle(C, R)),
          w && M.quaternion.multiply(E.setFromAxisAngle(w, b)));
      };
    }),
    [i, r, o, a, l, c, h] = n,
    u = {
      chest: t.get("tripoSpine_1")?.node,
      moveHead: mb(s, t),
      leftEar: t.get("tripoHead_2")?.node,
      rightEar: t.get("bone_8")?.node,
      tailTip: t.get("tripoTail_3")?.node,
      offset: new Quaternion(),
    },
    d = hg(s),
    f = 0,
    p = 0,
    y = 0;
  function g(m, v, x, _ = !1) {
    y = MathUtils.damp(y, _ ? 1 : 0, _ ? 12 : 5, m);
    for (let Rt of t.values()) {
      let { node: Xt } = Rt;
      (Xt.position.lerpVectors(Rt.liePosition, Rt.awakePosition, y),
        Xt.quaternion.slerpQuaternions(Rt.lieRotation, Rt.awakeRotation, y),
        Xt.scale.lerpVectors(Rt.lieScale, Rt.awakeScale, y));
    }
    let C = 0.78 + 0.22 * MathUtils.clamp(x / 85, 0, 1),
      w = MathUtils.clamp((v * C) / 3.5, -1, 1),
      R = w * p < 0 ? 36 : Math.abs(w) > Math.abs(p) ? 26 : 10;
    p = MathUtils.damp(p, w, R, m);
    let b = Math.abs(p) * y,
      M = (1 - Math.abs(p)) * y,
      P = p >= 0 ? 0 : 1;
    for (let Rt of e) Rt(P, b);
    f += m;
    let F = Math.sin(f * ((2 * Math.PI) / 3.1)),
      L = f % ug,
      k = Math.floor(f / ug) % 2 === 0 ? 1 : -1,
      X = k * (hn(L, 0.25, 2.45) - 0.72 * hn(L, 2.75, 1.15)),
      z = hn(L, 4.05, 2.3),
      Q = z * Math.sin((L - 4.05) * 13),
      G = hn(L, 7.1, 1.05) * Math.sin((L - 7.1) * 15),
      et = hn(L, 9.05, 1.7),
      rt = 0.8 * hn(L, 0.35, 2.3) + hn(L, 8.7, 2.6),
      bt = L * 10;
    (i((F * 0.047 - z * 0.085 + et * 0.045) * M),
      r((X * 0.57 - k * z * 0.23 + G * 0.33) * M, (X * 0.1 + G * 0.23) * M),
      o((X * 0.035 - F * 0.035 - z * 0.4 + Q * 0.1 + et * 0.3) * M),
      a((hn(L, 1.45, 0.34) * 0.34 + G * 0.34 + et * 0.21) * M),
      l((-hn(L, 5.85, 0.42) * 0.3 - G * 0.3 - et * 0.23) * M),
      c(Math.sin(bt) * rt * 0.35 * M),
      h(Math.sin(bt - 0.6) * rt * 0.22 * M),
      gb(u, f, 1 - y),
      y > 0.85 && d(y));
  }
  return {
    update: g,
    reset(m = !1) {
      ((f = 0), (p = 0), (y = m ? 1 : 0), g(0, 0, 0, m));
    },
  };
}
var wakeProfiles = {
  move: {
    bow: 0,
    waves: 1.25,
    trail: 0.1,
    length: 2.5,
    width: 0.25,
  },
  acceleration: {
    bow: 2.5,
    waves: 0,
    trail: 0.2,
    length: 0.5,
    width: 1.7,
  },
  turn: {
    bow: 0,
    waves: 0.1,
    trail: 0,
    length: 0.25,
    width: 0.25,
  },
};
const boatSubmersion = 0.16;
let hullModel;
let dogModel;
let hullTexture;

function loadHullTexture() {
  hullTexture ??= new TextureLoader()
    .loadAsync(new URL("./assets/fishing-boat-texture-2.jpg", import.meta.url).href)
    .then((texture) => {
      texture.colorSpace = SRGBColorSpace;
      texture.flipY = false;
      texture.wrapS = texture.wrapT = RepeatWrapping;
      return texture;
    })
    .catch((error) => {
      hullTexture = undefined;
      throw error;
    });
  return hullTexture;
}

function createCrew(root, clipHullMaterial) {
  const boat = new Group();
  boat.scale.setScalar(0.66);
  root.add(boat);
  const crew = new Group();
  boat.add(crew);
  const placeholder = new Mesh(
    new CapsuleGeometry(7, 13, 6, 12),
    ui({ color: 16772549 }),
  );
  placeholder.position.y = 26.5;
  crew.add(placeholder);
  const character = new OdysseusPose(crew, placeholder);
  let dogPose;

  hullModel ??= new GLTFLoader()
    .loadAsync(new URL("./assets/fishing-boat.glb", import.meta.url).href)
    .then(({ scene }) => scene);
  const hullReady = Promise.all([hullModel, loadHullTexture()])
    .then(([model, texture]) => {
      const hull = model.clone();
      hull.scale.setScalar(41.4);
      hull.rotation.y = Math.PI / 2;
      hull.position.y = -2;
      hull.updateWorldMatrix(true, true);
      const bounds = new Box3().setFromObject(hull);
      const size = bounds.getSize(new Vector3());
      boat.userData.hullLength = Math.max(size.x, size.z);
      boat.userData.hullHeight = size.y;
      boat.userData.hullMinY = bounds.min.y;

      const hullMaterial = (source) => {
        const material = We(source);
        material.map = texture;
        clipHullMaterial(material);
        return material;
      };
      hull.traverse((object) => {
        if (!object.isMesh) return;
        object.material = Array.isArray(object.material)
          ? object.material.map(hullMaterial)
          : hullMaterial(object.material);
      });
      boat.add(hull);
      crew.position.y = -2;
      character.useHullSeat();
      return hull;
    });

  dogModel ??= new GLTFLoader()
    .loadAsync(new URL("./assets/boat-dog.glb", import.meta.url).href)
    .then(({ scene }) => scene);
  const dogReady = Promise.all([hullReady, dogModel]).then(([hull, model]) => {
    const dog = cloneSkeleton(model);
    dog.traverse((object) => {
      if (!object.isMesh) return;
      object.material = Array.isArray(object.material) ? object.material.map(We) : We(object.material);
    });
    dogPose = createDogPose(dog);
    hull.add(dog);
    return dog;
  });

  // Cosmetic only: no extra asset request or geometry on a bare dog. A player
  // may take the cloak off again while its chunk is still in flight.
  let cloak;
  let cloakWanted = false;
  let loadingCloak = false;
  async function setDogCloak(equipped) {
    cloakWanted = equipped;
    if (cloak) {
      cloak.visible = equipped;
      return;
    }
    if (!equipped || loadingCloak) return;
    loadingCloak = true;
    try {
      const [dog, { createArgosCloak }] = await Promise.all([dogReady, import("./argos-cloak.mjs")]);
      if (cloakWanted) cloak = createArgosCloak(dog, We);
    } catch (error) {
      // The purchase is saved independently. A missing cosmetic must never
      // block loading the harbor or reset the player's voyage.
      console.warn("Не удалось надеть плащ Аргоса", error);
    } finally {
      loadingCloak = false;
    }
  }

  return {
    boat,
    character,
    hullReady,
    setDogCloak,
    updateDog(dt, turnRate, speed, standing) {
      dogPose?.update(dt, turnRate, speed, standing);
    },
    ready: Promise.all([hullReady, dogReady, character.ready]),
  };
}
var jc = 5;
var OarSplash = class {
  constructor(t, e, n, i, r, o, a, l, c, maskMaterial) {
    ((this.scale = i),
      (this.root = new Group()),
      this.root.position.set(n.x, 0, n.z),
      t.add(this.root),
      (this.sheetMaterial = new MeshBasicMaterial({
        color: c ? 6789547 : 9687495,
        transparent: !0,
        depthWrite: !1,
        side: DoubleSide,
        toneMapped: !1,
      })),
      (this.dropMaterial = new MeshBasicMaterial({
        color: c ? 8763589 : 11986391,
        transparent: !0,
        depthWrite: !1,
        toneMapped: !1,
      })));
    maskMaterial(this.sheetMaterial);
    maskMaterial(this.dropMaterial);
    let h = Math.cos(r),
      u = Math.sin(r),
      d = l ? 4 : 3;
    ((this.jets = Array.from(
      {
        length: d,
      },
      (f, p) => {
        let y = p / (d - 1),
          g = o * (10 + y * 25),
          m = -22 + y * 27 + a * 0.19,
          v = new BufferGeometry(),
          x = new BufferAttribute(new Float32Array((jc + 1) * 6), 3);
        v.setAttribute("position", x.setUsage(DynamicDrawUsage));
        let _ = [];
        for (let w = 0; w < jc * 2; w += 2)
          _.push(w, w + 1, w + 2, w + 1, w + 3, w + 2);
        v.setIndex(_);
        let C = new Mesh(v, this.sheetMaterial);
        return (
          (C.frustumCulled = !1),
          this.root.add(C),
          {
            mesh: C,
            vertices: x,
            vx: (h * m - u * g) * i,
            vz: (u * m + h * g) * i,
            rise: (35 + Math.sin(y * Math.PI) * 30) * i,
            width: (1.3 + Math.sin(y * Math.PI) * 1.45) * i,
          }
        );
      },
    )),
      (this.drops = Array.from(
        {
          length: l ? 9 : 6,
        },
        (f, p) => {
          let y = this.jets[p % d],
            g = new Mesh(e, this.dropMaterial),
            m = (0.48 + Math.random() * 0.77) * i,
            v = 0.72 + Math.random() * 0.76;
          return (
            this.root.add(g),
            {
              mesh: g,
              size: m,
              vx: y.vx * v,
              vz: y.vz * v,
              rise: y.rise * (0.68 + Math.random() * 0.52),
              delay: 0.012 + Math.random() * 0.069,
            }
          );
        },
      )),
      this.update(0.025));
  }
  update(t) {
    let e = 145 * this.scale;
    ((this.sheetMaterial.opacity =
      0.55 * (1 - MathUtils.smoothstep(t, 0.08, 0.27))),
      (this.dropMaterial.opacity =
        0.67 * (1 - MathUtils.smoothstep(t, 0.14, 0.4))));
    for (let { mesh: n, vertices: i, vx: r, vz: o, rise: a, width: l } of this
      .jets) {
      if (((n.visible = this.sheetMaterial.opacity > 0.01), !n.visible))
        continue;
      let c = Math.min(t, a / e),
        h = Math.hypot(r, o);
      for (let u = 0; u <= jc; u++) {
        let d = u / jc,
          f = d * d,
          p = r * c * d,
          y = o * c * d,
          g = 0.4 + Math.max(0, a * c * d - e * c * c * f),
          m = l * Math.sin(Math.PI * (0.14 + 0.86 * d)),
          v = (-o / h) * m,
          x = (r / h) * m;
        (i.setXYZ(u * 2, p - v, g, y - x),
          i.setXYZ(u * 2 + 1, p + v, g, y + x));
      }
      i.needsUpdate = !0;
    }
    for (let { mesh: n, size: i, vx: r, vz: o, rise: a, delay: l } of this
      .drops) {
      let c = t - l,
        h = 1 + a * c - e * c * c;
      ((n.visible = c >= 0 && h > 0 && this.dropMaterial.opacity > 0.01),
        n.visible &&
          (n.position.set(r * c, h, o * c),
          n.scale.set(
            i * 0.65,
            i * (1.05 + Math.abs(a - 2 * e * c) / 58),
            i * 0.65,
          ),
          n.rotation.set(o * c * 0.035, 0, -r * c * 0.035)));
    }
  }
  dispose() {
    this.root.removeFromParent();
    for (let { mesh: t } of this.jets) t.geometry.dispose();
    (this.sheetMaterial.dispose(), this.dropMaterial.dispose());
  }
};
var $c = 32;
var Hg = 0.85;
var OarWash = class {
  constructor(t, e, n, i, maskMaterial) {
    ((this.scale = e),
      (this.side = n),
      (this.samples = []),
      (this.age = 0),
      (this.finished = !1));
    let r = new BufferGeometry();
    (r.setAttribute(
      "position",
      new BufferAttribute(new Float32Array($c * 6), 3),
    ),
      r.setAttribute(
        "opacity",
        new BufferAttribute(new Float32Array($c * 2), 1),
      ));
    let o = [];
    for (let a = 0; a < ($c - 1) * 2; a += 2)
      o.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    (r.setIndex(o),
      r.setDrawRange(0, 0),
      (this.mesh = new Mesh(
        r,
        new ShaderMaterial({
          uniforms: {
            tint: {
              value: new Color(i ? 7188151 : 9427146),
            },
          },
          vertexShader: `
        attribute float opacity;
        varying float alpha;
        void main() {
          alpha = opacity;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
          fragmentShader: `
        uniform vec3 tint;
        varying float alpha;
        void main() {
          gl_FragColor = vec4(tint, alpha);
          #include <colorspace_fragment>
        }
      `,
          transparent: !0,
          depthWrite: !1,
          side: DoubleSide,
          toneMapped: !1,
        }),
      )),
      (this.mesh.frustumCulled = !1),
      maskMaterial(this.mesh.material),
      t.add(this.mesh));
  }
  sample(t) {
    let e = this.samples.at(-1);
    (e && Math.hypot(t.x - e.x, t.z - e.z) < 1.6 * this.scale) ||
      (this.samples.length === $c && this.samples.shift(),
      this.samples.push({
        x: t.x,
        z: t.z,
        time: this.age,
      }));
  }
  update(t) {
    this.age += t;
    let e = this.samples;
    for (; e.length && this.age - e[0].time > Hg;) e.shift();
    let { geometry: n } = this.mesh;
    n.setDrawRange(0, Math.max(0, e.length - 1) * 6);
    let { position: i, opacity: r } = n.attributes;
    for (let o = 0; o < e.length; o++) {
      let a = e[o],
        l = e[Math.max(0, o - 1)],
        c = e[Math.min(o + 1, e.length - 1)],
        h = c.x - l.x,
        u = c.z - l.z,
        d = Math.hypot(h, u) || 1,
        f = (-u / d) * this.side,
        p = (h / d) * this.side,
        y = (this.age - a.time) / Hg,
        g = y * 5 * this.scale,
        m =
          (1.05 + y * 1.6) *
          this.scale *
          (o === 0 || o === e.length - 1
            ? 0.24
            : 0.75 + 0.25 * Math.sin(o * 2.4));
      (i.setXYZ(o * 2, a.x + f * g, 0.54, a.z + p * g),
        i.setXYZ(o * 2 + 1, a.x + f * (g + m), 0.54, a.z + p * (g + m)),
        r.setX(o * 2, 0.52 * (1 - y) ** 1.55),
        r.setX(o * 2 + 1, 0));
    }
    return (
      (i.needsUpdate = r.needsUpdate = !0),
      !this.finished || e.length > 1
    );
  }
  dispose() {
    (this.mesh.removeFromParent(),
      this.mesh.geometry.dispose(),
      this.mesh.material.dispose());
  }
};
var cS = [
  {
    channel: "height",
    low: -1 / 0,
    high: -0.105,
    color: 7472,
    opacity: 0.57,
    face: "shadow",
  },
  {
    channel: "height",
    low: 0.07,
    high: 1 / 0,
    color: 480354,
    opacity: 0.29,
    face: "wash",
  },
  {
    channel: "height",
    low: 0.082,
    high: 0.235,
    color: 1405564,
    opacity: 0.53,
    face: "body",
    brushCut: 0.43,
  },
  {
    channel: "height",
    low: 0.11,
    high: 1 / 0,
    color: 142395,
    opacity: 0.46,
    face: "shadow",
    brushCut: -0.36,
  },
  {
    channel: "ridge",
    low: 0.083,
    high: 1 / 0,
    color: 1340800,
    opacity: 0.72,
    face: "body",
    brushCut: 0.33,
  },
  {
    channel: "ridge",
    low: 0.145,
    high: 1 / 0,
    color: 2199431,
    opacity: 0.68,
    face: "body",
    brushCut: 0.46,
    minLight: 0.29,
  },
  {
    channel: "ridge",
    low: 0.195,
    high: 1 / 0,
    color: 4637870,
    opacity: 0.85,
    face: "crest",
    brushCut: 0.55,
    minLight: 0.46,
  },
  {
    channel: "foam",
    low: 0.24,
    high: 1 / 0,
    color: 7392691,
    opacity: 0.8,
    face: "crest",
    brushCut: 0.39,
    minLight: 0.48,
  },
  {
    channel: "foam",
    low: 0.47,
    high: 1 / 0,
    color: 12839880,
    opacity: 0.9,
    face: "crest",
    brushCut: 0.53,
    minLight: 0.66,
  },
].map((s) => ({
  ...s,
  color: new Color(s.color),
}));
function th(s, t) {
  let e = Math.imul(s, 521288629) ^ Math.imul(t, 1597334677);
  return (
    (e = Math.imul(e ^ (e >>> 16), 73244475)),
    ((e ^ (e >>> 16)) >>> 0) / 4294967296
  );
}
function Gg(s, t) {
  let e = Math.floor(s),
    n = Math.floor(t),
    i = s - e,
    r = t - n,
    o = th(e + 17, n + 31),
    a = th(e + 18, n + 31),
    l = th(e + 18, n + 32),
    c = th(e + 17, n + 32);
  return i >= r ? o + i * (a - o) + r * (l - a) : o + r * (c - o) + i * (l - c);
}
function eh(s, t, e, n) {
  let i = [],
    r = s.at(-1);
  for (let o of s) {
    let a = n ? r[t] >= e : r[t] <= e,
      l = n ? o[t] >= e : o[t] <= e;
    if (a !== l) {
      let c = (e - r[t]) / (o[t] - r[t]);
      i.push({
        x: MathUtils.lerp(r.x, o.x, c),
        z: MathUtils.lerp(r.z, o.z, c),
        height: MathUtils.lerp(r.height, o.height, c),
        foam: MathUtils.lerp(r.foam, o.foam, c),
        lamp: MathUtils.lerp(r.lamp, o.lamp, c),
        rim: MathUtils.lerp(r.rim, o.rim, c),
        brush: MathUtils.lerp(r.brush, o.brush, c),
        ridge: MathUtils.lerp(r.ridge, o.ridge, c),
      });
    }
    (l && i.push(o), (r = o));
  }
  return i;
}
var WakeInk = class {
  constructor(t, e, n, i, terrain) {
    ((this.size = e),
      (this.cell = n),
      (this.points = Array.from(
        {
          length: e * e,
        },
        (o, a) => ({
          x: ((a % e) + 0.5) * n,
          z: (Math.floor(a / e) + 0.5) * n,
          height: 0,
          foam: 0,
          lamp: 0,
          rim: 0,
          brush: 0,
          ridge: 0,
        }),
      )),
      (this.activeCells = new Uint16Array(e * e)),
      (this.capacity = 4096));
    let r = new BufferGeometry();
    (this.allocate(r),
      r.setDrawRange(0, 0),
      (this.mesh = new Mesh(
        r,
        new ShaderMaterial({
          uniforms: {
            night: {
              value: 0,
            },
            unitScale: terrain.unitScale,
            hullCenter: {
              value: new Vector2(),
            },
            hullBounds: {
              value: i,
            },
            hullRadius: {
              value: 0,
            },
          },
          vertexShader: `
        uniform float unitScale;
        attribute vec4 ink;
        varying vec4 pigment;
        varying vec2 worldXZ;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          worldXZ = world.xz / unitScale;
          pigment = ink;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
          fragmentShader: `
        uniform float night, hullRadius;
        uniform vec2 hullCenter;
        uniform vec3 hullBounds[${i.length}];
        varying vec4 pigment;
        varying vec2 worldXZ;
        void main() {
          vec2 offset = worldXZ - hullCenter;
          if (dot(offset, offset) < hullRadius * hullRadius) {
            float outside = -1000.0;
            for (int i = 0; i < ${i.length}; i++) {
              outside = max(outside, dot(offset, hullBounds[i].xy) - hullBounds[i].z);
            }
            if (outside < .55) discard;
          }
          gl_FragColor = vec4(pigment.rgb * mix(vec3(1), vec3(.43, .64, .79), night), pigment.a);
          #include <colorspace_fragment>
        }
      `,
          transparent: !0,
          depthWrite: !1,
          side: DoubleSide,
          toneMapped: !1,
        }),
      )),
      (this.mesh.frustumCulled = !1),
      (this.mesh.renderOrder = 1),
      terrain.maskMaterial(this.mesh.material),
      t.add(this.mesh));
  }
  allocate(t, e = 0) {
    for (let [n, i] of [
      ["position", 3],
      ["ink", 4],
    ]) {
      let r = t.getAttribute(n),
        o = new BufferAttribute(
          new Float32Array(this.capacity * i),
          i,
        ).setUsage(DynamicDrawUsage);
      (r && o.array.set(r.array.subarray(0, e * i)), t.setAttribute(n, o));
    }
  }
  reset() {
    this.mesh.geometry.setDrawRange(0, 0);
  }
  updateBrush(t, e) {
    if (!(t === this.brushX && e === this.brushZ)) {
      ((this.brushX = t), (this.brushZ = e));
      for (let n of this.points) {
        let i = n.x + t,
          r = n.z + e,
          o = i * 0.44 - r * 0.9,
          a = i * 0.9 + r * 0.44,
          l = Gg(o / 24 + a / 21, a / 6.1),
          c = Gg(o / 11 + a / 18, (a - o * 0.18) / 4.3);
        n.brush = 0.7 * l + 0.3 * c;
      }
    }
  }
  draw(t, e) {
    let { height: n, previous: i, wet: r, foam: o, originX: a, originZ: l } = t,
      { size: c, points: h, activeCells: u } = this,
      { hullCenter: d, hullRadius: f } = this.mesh.material.uniforms,
      p = d.value.x - a,
      y = d.value.y - l,
      g = f.value;
    (this.mesh.position.set(a, 0.19, l), this.updateBrush(a, l));
    let m = this.mesh.geometry,
      v = 0,
      x = 0;
    for (let w = 1; w < c - 1; w++)
      for (let E = 1; E < c - 1; E++) {
        let R = w * c + E;
        if (!r[R]) continue;
        let b = h[R],
          M = n[R],
          P = (r[R + 1] ? n[R + 1] : M) - (r[R - 1] ? n[R - 1] : M),
          F = (r[R + c] ? n[R + c] : M) - (r[R - c] ? n[R - c] : M),
          L = P * 0.58 - F * 0.82,
          k = Math.max(0, M - i[R]),
          X = Math.hypot(P, F),
          z = 0.5 + b.brush * 0.87;
        ((b.ridge =
          Math.max(
            0,
            Math.min((M - 0.055) * 0.84, X * 0.29 + k * 1.55 - 0.037),
          ) * z),
          (b.height =
            M +
            (b.brush - 0.54) *
              0.2 *
              MathUtils.smoothstep(Math.abs(M), 0.045, 0.18)),
          (b.lamp = MathUtils.smoothstep(L, -0.11, 0.34)),
          (b.rim = MathUtils.smoothstep(
            Math.min(E, w, c - E - 1, c - w - 1),
            2,
            13,
          )),
          (b.foam =
            o[R] * (0.44 + b.lamp * 0.69) + Math.max(0, L) * 0.26 + k * 0.22));
      }
    for (let w = 1; w < c - 2; w++)
      for (let E = 1; E < c - 2; E++) {
        let R = w * c + E;
        if (!(r[R] && r[R + 1] && r[R + c] && r[R + c + 1])) continue;
        let b = h[R],
          M = h[R + 1],
          P = h[R + c + 1],
          F = h[R + c];
        (Math.max(b.height, M.height, P.height, F.height) < 0.07 &&
          Math.min(b.height, M.height, P.height, F.height) > -0.105 &&
          Math.max(b.ridge, M.ridge, P.ridge, F.ridge) < 0.083 &&
          Math.max(b.foam, M.foam, P.foam, F.foam) < 0.24) ||
          (u[x++] = R);
      }
    for (let w of cS) {
      let { brushCut: E, minLight: R } = w;
      for (let b = 0; b < x; b++) {
        let M = u[b],
          P = h[M],
          F = h[M + 1],
          L = h[M + c + 1],
          k = h[M + c],
          X = Math.min(P[w.channel], F[w.channel], L[w.channel], k[w.channel]),
          z = Math.max(P[w.channel], F[w.channel], L[w.channel], k[w.channel]);
        if (
          z <= w.low ||
          X >= w.high ||
          (R && Math.max(P.lamp, F.lamp, L.lamp, k.lamp) < R) ||
          (E > 0 && Math.max(P.brush, F.brush, L.brush, k.brush) < E) ||
          (E < 0 && Math.min(P.brush, F.brush, L.brush, k.brush) > -E)
        )
          continue;
        let Q =
          ((M % c) + Math.floor(M / c)) % 2
            ? [
                [P, F, k],
                [F, L, k],
              ]
            : [
                [P, F, L],
                [P, L, k],
              ];
        for (let G of Q) {
          let et = X >= w.low ? G : eh(G, w.channel, w.low, !0);
          if (et.length < 3) continue;
          let rt = z <= w.high ? et : eh(et, w.channel, w.high, !1);
          if (
            rt.length < 3 ||
            (R && (rt = eh(rt, "lamp", R, !0)),
            E && (rt = eh(rt, "brush", Math.abs(E), E > 0)),
            rt.length < 3)
          )
            continue;
          v + (rt.length - 2) * 3 > this.capacity &&
            ((this.capacity *= 2), m.dispose(), this.allocate(m, v));
          let { position: Rt, ink: Xt } = m.attributes;
          for (let q = 1; q + 1 < rt.length; q++)
            for (let J of [rt[0], rt[q], rt[q + 1]]) {
              let mt = 0.44 + 0.56 * J.lamp;
              (w.face === "crest" && (mt = J.lamp),
                w.face === "shadow" && (mt = 1 - J.lamp),
                w.face === "wash" &&
                  (mt =
                    MathUtils.smoothstep(J.height, 0.06, 0.3) *
                    (0.68 + 0.32 * J.lamp)));
              let ot = (J.x - p) ** 2 + (J.z - y) ** 2,
                Pt = 1 - MathUtils.smoothstep(ot, g ** 2, (g * 1.95) ** 2),
                Ut = w.face === "crest" ? 0.32 : 0.65;
              ((mt *= 1 - e.advance * Pt * Ut),
                Rt.setXYZ(v, J.x, 0, J.z),
                Xt.setXYZW(
                  v++,
                  w.color.r,
                  w.color.g,
                  w.color.b,
                  w.opacity * mt * J.rim,
                ));
            }
        }
      }
    }
    if (v + e.vertices.length > this.capacity) {
      for (; v + e.vertices.length > this.capacity;) this.capacity *= 2;
      (m.dispose(), this.allocate(m, v));
    }
    let { position: _, ink: C } = m.attributes;
    for (let w of e.vertices)
      (_.setXYZ(v, w.x - a, 0.04, w.z - l),
        C.setXYZW(v++, w.color.r, w.color.g, w.color.b, w.alpha));
    (_.clearUpdateRanges(),
      C.clearUpdateRanges(),
      _.addUpdateRange(0, v * 3),
      C.addUpdateRange(0, v * 4),
      (_.needsUpdate = C.needsUpdate = v > 0),
      m.setDrawRange(0, v));
  }
};
var { clamp: Ha, lerp: vn, smoothstep: Xe } = MathUtils;
var Zg = 1.24;
var hS = Zg * 2.5;
var dS = new Color(7469);
var fS = new Color(1932419);
var Wg = new Color(6014387);
var pS = new Color(1535863);
var mS = new Color(3382934);
var gS = new Color(7984573);
var Xg = new Color(1274492);
var qg = new Color(8573626);
var yS = new Color(1472898);
var Yg = new Color(5489328);
function Io(s, t, e) {
  return vn(vn(wakeProfiles.move[s], wakeProfiles.acceleration[s], t), wakeProfiles.turn[s], e);
}
function xS(s, t, e, n) {
  let i = t.map(({ x: l, z: c }) => ({
      x: (l - s.x) * e + (c - s.y) * n,
      z: (c - s.y) * e - (l - s.x) * n,
    })),
    r = i.reduce((l, c) => (l.x < c.x ? l : c)),
    o = i.reduce((l, c) => (l.x > c.x ? l : c)),
    a = Math.max(...i.map((l) => l.z)) - Math.min(...i.map((l) => l.z));
  return {
    section: i,
    stern: r,
    bow: o,
    beam: a,
    length: o.x - r.x,
  };
}
function vS(s, t, e) {
  let n = -1 / 0;
  for (let i = 0; i < s.length; i++) {
    let r = s[i],
      o = s[(i + 1) % s.length];
    r.x < t != o.x < t &&
      (n = Math.max(n, e * vn(r.z, o.z, (t - r.x) / (o.x - r.x))));
  }
  return n * e;
}
function ih(s, t, e, n) {
  return {
    x: s.x + s.nx * t,
    z: s.z + s.nz * t,
    alpha: e,
    color: n,
  };
}
function Lo(s, t, e, n) {
  let i = (s / t) % 1;
  return Ha(Math.min((i - e) * 9, (n - i) * 3.5), 0, 1);
}
function _S(s, t) {
  let e = s[t],
    n = s[t - 1]?.run === e.run ? s[t - 1] : e,
    i = s[t + 1]?.run === e.run ? s[t + 1] : e,
    r = i.x - n.x,
    o = i.z - n.z,
    a = Math.hypot(r, o);
  if (a <= 0.001) return null;
  let l = e.x - n.x,
    c = e.z - n.z,
    h = i.x - e.x,
    u = i.z - e.z,
    d = Math.abs(l * u - c * h),
    f =
      d > 0.001 ? (0.34 * Math.hypot(l, c) * Math.hypot(h, u) * a) / d : 1 / 0;
  return {
    nx: -o / a,
    nz: r / a,
    bendLimit: f,
  };
}
var WakeRibbon = class {
  constructor(terrain) {
    this.terrain = terrain;
    this.reset();
  }
  reset() {
    ((this.samples = []),
      (this.vertices = []),
      (this.clock = 0),
      (this.distance = 0),
      (this.run = 0),
      (this.previous = null),
      (this.advance = 0),
      (this.directed = 0),
      (this.waveStrength = 1),
      (this.mode = null));
  }
  update(t, e, n, i, r, o) {
    for (
      this.clock += n;
      this.samples.length && this.clock - this.samples[0].at > hS;
    )
      this.samples.shift();
    ((this.vertices.length = 0), (this.advance = 0), (this.directed = 0));
    let a = Math.hypot(t.vx, t.vy),
      l = o ? 1 : Xe(r, 20, 100),
      c = Xe(Math.abs(t.turnRate), 0.35, 2.2);
    this.waveStrength = Io("waves", l, c);
    let h = l * (1 - c),
      u = (1 - l) * (1 - c);
    if (
      ((this.mode =
        !i || (a <= 10 && c < 0.15)
          ? null
          : c > Math.max(u, h)
            ? "turn"
            : h > u
              ? "acceleration"
              : "move"),
      i && e.length >= 3)
    ) {
      let f = Math.cos(t.angle),
        p = Math.sin(t.angle),
        y = t.vx * f + t.vy * p,
        g = xS(t, e, f, p);
      if (a > 10 && g.length > 4) {
        let m = Xe(Math.abs(t.turnRate), 0.4, 2.8);
        ((this.advance = Math.max(0.24 * m, Xe(y, 10, 43) * (1 - 0.58 * m))),
          (this.directed = Xe(y, 7, 24) * (1 - 0.86 * m)),
          this.record(t, g, f, p, a, n, l, c));
        let v = Xe(y, 9, 43) * (0.68 + 0.32 * Xe(y, 43, 105)),
          x = Io("bow", l, c);
        v * x > 0.01 && this.paintBow(t, g, f, p, v, x);
      } else this.previous = null;
    } else this.previous = null;
    let d =
      this.previous?.run === this.run
        ? [...this.samples, this.previous]
        : this.samples;
    (this.paintShoulderWaves(d), this.paintTrail(d));
  }
  record(t, { stern: e, bow: n, beam: i, length: r }, o, a, l, c, h, u) {
    let d = t.x + (e.x - 1.1) * o - e.z * a,
      f = t.y + (e.x - 1.1) * a + e.z * o,
      p = t.x + (n.x + 1.5) * o - n.z * a,
      y = t.y + (n.x + 1.5) * a + n.z * o,
      g = Math.max(0, t.vx * o + t.vy * a),
      m = {
        x: d,
        z: f,
        bowX: p,
        bowZ: y,
        fx: o,
        fz: a,
        forward: g,
        length: r,
        beam: i,
        acceleration: h,
        turn: u,
        power: 0.65 * Xe(l, 9, 45) + 0.35 * Xe(l, 41, 118),
        at: this.clock,
        distance: this.distance,
      },
      v = this.previous;
    this.previous = m;
    let x = Ha(r * 0.065, 2, 4.5),
      _ = v ? Math.hypot(d - v.x, f - v.z) : 0;
    if (!v || _ > r * 0.53) {
      (this.run++,
        (this.pending = 0),
        this.samples.push({
          ...m,
          run: this.run,
          clearance: this.terrain.distanceToCoast(d, f),
        }));
      return;
    }
    ((this.distance += _), (m.distance = this.distance));
    let C = this.pending + _;
    for (; _ > 0 && C >= x;) {
      C -= x;
      let w = Ha(1 - C / _, 0, 1),
        E = vn(v.x, d, w),
        R = vn(v.z, f, w);
      this.samples.push({
        x: E,
        z: R,
        beam: i,
        length: r,
        bowX: vn(v.bowX, p, w),
        bowZ: vn(v.bowZ, y, w),
        fx: vn(v.fx, o, w),
        fz: vn(v.fz, a, w),
        forward: vn(v.forward, g, w),
        acceleration: vn(v.acceleration, h, w),
        turn: vn(v.turn, u, w),
        power: vn(v.power, m.power, w),
        distance: this.distance - C,
        at: this.clock - c * (1 - w),
        run: this.run,
        clearance: this.terrain.distanceToCoast(E, R),
      });
    }
    ((this.pending = C),
      (m.run = this.run),
      (m.clearance = this.terrain.distanceToCoast(d, f)));
  }
  paintShoulderWaves(t) {
    for (let e of [-1, 1]) {
      let n = null;
      for (let i of t) {
        let r = this.shoulderPoint(i, e);
        if (n && r && n.run === r.run) {
          let o = Math.hypot(r.x - n.x, r.z - n.z),
            a = Math.min(n.clearance, r.clearance) - o - 0.1;
          if (o > 0.01 && o < 12 && a > 0.4) {
            let l = Math.min(a / 1.42, n.width),
              c = Math.min(a / 1.42, r.width);
            (this.strip(
              n,
              r,
              -l * 0.66,
              l * 0.72,
              -c * 0.66,
              c * 0.72,
              yS,
              0.9,
            ),
              this.strip(
                n,
                r,
                l * 0.15,
                l * 0.59,
                c * 0.15,
                c * 0.59,
                Yg,
                0.93,
                n.crest,
                r.crest,
              ),
              this.strip(
                n,
                r,
                l * 1.05,
                l * 1.42,
                c * 1.05,
                c * 1.42,
                Yg,
                0.34,
                n.splinter,
                r.splinter,
              ));
          }
        }
        n = r;
      }
    }
  }
  shoulderPoint(t, e) {
    let n = this.clock - t.at,
      i = n * t.forward,
      r = i / t.length,
      o = Xe(t.forward, 10, 44),
      l =
        0.78 *
        Io("waves", t.acceleration, t.turn) *
        o *
        (1 - 0.59 * t.turn) *
        (1 - Xe(r, 0.64, 1.57)) *
        (1 - Xe(n, 1.55, 2.75));
    if (l < 0.013) return null;
    let c =
        t.beam * 0.1 +
        i * (e < 0 ? 0.29 : 0.33) +
        t.beam * 0.19 * (1 - Math.exp(-r * 3.5)),
      h = -t.fz * e,
      u = t.fx * e,
      d = t.bowX + h * c,
      f = t.bowZ + u * c,
      p = this.terrain.distanceToCoast(d, f);
    if (p <= 0.4) return null;
    let y = t.distance + (e < 0 ? 9 : 23),
      g = Lo(y, 33, 0.05, 0.91),
      m = Math.min(
        p * 0.7,
        t.beam * (0.1 + 0.09 * o + 0.09 * g) * (1 - 0.58 * Xe(r, 0.5, 1.57)),
      );
    return {
      x: d,
      z: f,
      nx: h,
      nz: u,
      clearance: p,
      width: m,
      alpha: l,
      run: t.run,
      crest: (0.48 + 0.52 * g) * (1 - Xe(r, 0.51, 1.41)),
      splinter: Lo(y + 10, 44, 0.26, 0.64) * Xe(r, 0.15, 0.55),
    };
  }
  paintTrail(t) {
    let e = t.map((n, i) => _S(t, i));
    for (let n = 1; n < t.length; n++) {
      let i = t[n - 1],
        r = t[n];
      if (i.run !== r.run) continue;
      let o = Math.hypot(r.x - i.x, r.z - i.z),
        a = Math.min(i.clearance, r.clearance) - o - 0.15;
      if (o < 0.001 || a < 0.55 || !e[n - 1] || !e[n]) continue;
      let l = this.spread(i, a, e[n - 1]),
        c = this.spread(r, a, e[n]);
      (this.strip(l, c, -l.width, l.width, -c.width, c.width, dS, 0.4),
        this.strip(
          l,
          c,
          -l.stream,
          l.stream,
          -c.stream,
          c.stream,
          fS,
          0.88,
          l.core,
          c.core,
        ),
        this.strip(
          l,
          c,
          -l.stream * 0.64,
          -l.stream * 0.13,
          -c.stream * 0.64,
          -c.stream * 0.13,
          Wg,
          0.78,
          l.root,
          c.root,
        ),
        this.strip(
          l,
          c,
          l.stream * 0.3,
          l.stream * 0.46,
          c.stream * 0.3,
          c.stream * 0.46,
          Wg,
          0.58,
          l.root,
          c.root,
        ));
      for (let h of [-1, 1]) {
        let u = l.edge * h,
          d = c.edge * h,
          f = Lo(i.distance + (h < 0 ? 6 : 17), 27, 0.04, 0.85),
          p = Lo(r.distance + (h < 0 ? 6 : 17), 27, 0.04, 0.85),
          y = l.stroke * f * h,
          g = c.stroke * p * h;
        (this.strip(
          l,
          c,
          u - y * 0.7,
          u + y * 0.35,
          d - g * 0.7,
          d + g * 0.35,
          pS,
          0.82,
          f,
          p,
        ),
          this.strip(
            l,
            c,
            u,
            u + y * 0.32,
            d,
            d + g * 0.32,
            mS,
            0.83,
            f * l.near,
            p * c.near,
          ));
        let m = Lo(i.distance + (h < 0 ? 9 : 23), 41, 0.18, 0.58),
          v = Lo(r.distance + (h < 0 ? 9 : 23), 41, 0.18, 0.58);
        this.strip(
          l,
          c,
          u - y * 0.12,
          u + y * 0.16,
          d - g * 0.12,
          d + g * 0.16,
          gS,
          0.72,
          m * f * l.near,
          v * p * c.near,
        );
      }
    }
  }
  spread(t, e, n) {
    let { acceleration: i, turn: r } = t,
      o = Zg * Io("length", i, r),
      a = t.beam * Io("width", i, r),
      l = Io("trail", i, r),
      c = Ha((this.clock - t.at) / o, 0, 1),
      h = 1 - Math.exp(-c * 3.2),
      u = a * (0.28 + h * 0.59),
      d = Math.min(e, u, n.bendLimit);
    return {
      ...t,
      ...n,
      width: d,
      edge: d * (0.63 + c * 0.17),
      stroke: d * (0.28 + t.power * 0.17),
      stream: Math.min(d * 0.86, a * (0.16 + h * 0.11)),
      core: 1 - Xe(c, 0.2, 0.84),
      root: 1 - Xe(c, 0.1, 0.5),
      alpha:
        l * (0.28 + t.power * 0.72) * (1 - Xe(c, 0.17, 1)) * Xe(d, 0.38, 2.8),
      near: 1 - Xe(c, 0.12, 0.78),
    };
  }
  strip(t, e, n, i, r, o, a, l, c = 1, h = 1) {
    let u = Math.min(1, t.alpha * l * c),
      d = Math.min(1, e.alpha * l * h);
    if (Math.max(u, d) < 0.012) return;
    let f = ih(t, n, u, a),
      p = ih(t, i, u, a),
      y = ih(e, r, d, a),
      g = ih(e, o, d, a);
    this.vertices.push(f, p, y, p, g, y);
  }
  paintBow(t, { bow: e, length: n, beam: i, section: r }, o, a, l, c) {
    for (let h of [-1, 1]) {
      let u = Ha(t.turnRate * h * 0.17, -0.36, 0.36),
        d = 0.14 + l * 0.15 + u * 0.08,
        f = [
          [0.025, 0.14, 0.14],
          [0.17, 0.33, 0.71],
          [0.4, 0.26, 1],
          [0.62, 0.39, 0.48],
          [0.81, 0.25, 0.65],
          [1, 0.1, 0],
        ],
        p;
      for (let [y, g, m] of f) {
        let v = e.x - n * d * y,
          x = vS(r, v, h),
          _ = i * (0.07 + y * (0.21 + l * 0.19 + u * 0.15)),
          C = x + _ * h,
          w = C + i * g * h * (0.31 + l * 0.33),
          E = m * l * (1 + u * 0.7),
          R = (M, P, F) => ({
            x: t.x + v * o - M * a,
            z: t.y + v * a + M * o,
            alpha: Math.min(1, P * c),
            color: F,
          }),
          b = [
            R(C, E * 0.56, qg),
            R(vn(C, w, 0.29), E * 0.68, qg),
            R(vn(C, w, 0.29), E * 0.68, Xg),
            R(w, E * 0.42, Xg),
          ];
        if (p && [...p, ...b].every((M) => this.terrain.isWater(M.x, M.z)))
          for (let M of [2, 0])
            this.vertices.push(p[M], p[M + 1], b[M], p[M + 1], b[M + 1], b[M]);
        p = b;
      }
    }
  }
};
var wakeGridSize = 104;
var wakeGridCell = 2.8;
var wakeGridStep = 1 / 60;
var Kg = 16;
var defaultHullBounds = Array.from(
  {
    length: Kg,
  },
  (s, t) => {
    let e = (t * Math.PI * 2) / Kg;
    return new Vector3(Math.cos(e), Math.sin(e), 0);
  },
);
function jg(s, t, e, n, i, r = 0, o = wakeGridSize - 1) {
  let a = [];
  for (let l = r; l <= o; l++) {
    let c = n + (l + 0.5) * wakeGridCell;
    a.length = 0;
    for (let h of s)
      for (let u = 0, d = h.length - 1; u < h.length; d = u++) {
        let f = h[d],
          p = h[u];
        f.z > c != p.z > c &&
          a.push(f.x + ((p.x - f.x) * (c - f.z)) / (p.z - f.z));
      }
    a.sort((h, u) => h - u);
    for (let h = 0; h + 1 < a.length; h += 2) {
      let u = Math.max(0, Math.ceil((a[h] - e) / wakeGridCell - 0.5)),
        d = Math.min(
          wakeGridSize,
          Math.ceil((a[h + 1] - e) / wakeGridCell - 0.5),
        );
      d > u && t.fill(i, l * wakeGridSize + u, l * wakeGridSize + d);
    }
  }
}
var HullWaveSimulation = class {
  constructor(t, terrain) {
    this.terrain = terrain;
    let e = wakeGridSize * wakeGridSize;
    ((this.height = new Float32Array(e)),
      (this.previous = new Float32Array(e)),
      (this.next = new Float32Array(e)),
      (this.foam = new Float32Array(e)),
      (this.wet = new Uint8Array(e)),
      (this.open = new Uint8Array(e)),
      (this.hullBounds = defaultHullBounds.map((n) => n.clone())),
      (this.ink = new WakeInk(t, wakeGridSize, wakeGridCell, this.hullBounds, terrain)),
      (this.wake = new WakeRibbon(terrain)),
      this.reset());
  }
  reset() {
    ((this.originX = this.originZ = null),
      this.height.fill(0),
      this.previous.fill(0),
      this.next.fill(0),
      this.foam.fill(0),
      (this.accumulator = 0),
      (this.lastBoatPose = null),
      this.ink.reset(),
      this.wake.reset());
  }
  recenter(t, e) {
    let n = Math.floor(t / wakeGridCell - wakeGridSize / 2) * wakeGridCell,
      i = Math.floor(e / wakeGridCell - wakeGridSize / 2) * wakeGridCell,
      r = this.originX === null;
    if (
      !r &&
      Math.max(Math.abs(n - this.originX), Math.abs(i - this.originZ)) <
        12 * wakeGridCell
    )
      return !1;
    if (!r) {
      let o = Math.round((n - this.originX) / wakeGridCell),
        a = Math.round((i - this.originZ) / wakeGridCell);
      for (let l of [this.height, this.previous, this.foam]) {
        let c = l.slice();
        l.fill(0);
        let h = Math.max(0, -o),
          u = Math.min(wakeGridSize, wakeGridSize - o);
        if (!(u <= h))
          for (
            let d = Math.max(0, -a);
            d < Math.min(wakeGridSize, wakeGridSize - a);
            d++
          ) {
            let f = (d + a) * wakeGridSize + o;
            l.set(c.subarray(f + h, f + u), d * wakeGridSize + h);
          }
      }
    }
    this.originX = n;
    this.originZ = i;
    for (let row = 0; row < wakeGridSize; row++) {
      const z = i + (row + 0.5) * wakeGridCell;
      for (let column = 0; column < wakeGridSize; column++) {
        const x = n + (column + 0.5) * wakeGridCell;
        this.wet[row * wakeGridSize + column] = this.terrain.isWater(x, z);
      }
    }
    for (let o of [this.height, this.previous, this.next, this.foam]) {
      (o.fill(0, 0, wakeGridSize),
        o.fill(0, (wakeGridSize - 1) * wakeGridSize));
      for (let a = 1; a < wakeGridSize - 1; a++)
        o[a * wakeGridSize] = o[a * wakeGridSize + wakeGridSize - 1] = 0;
    }
    return !0;
  }
  updateHullBounds(t, e) {
    let n = this.ink.mesh.material.uniforms;
    if ((n.hullCenter.value.set(e.x, e.y), t.length < 3)) {
      n.hullRadius.value = 0;
      return;
    }
    let i = 0;
    for (let r of this.hullBounds) r.z = -1 / 0;
    for (let r of t) {
      let o = r.x - e.x,
        a = r.z - e.y;
      i = Math.max(i, o * o + a * a);
      for (let l of this.hullBounds) l.z = Math.max(l.z, o * l.x + a * l.y);
    }
    n.hullRadius.value = Math.sqrt(i) + 4;
  }
  addPressure(t, e, n, i, r, o) {
    let a = (t - this.originX) / wakeGridCell - 0.5,
      l = (e - this.originZ) / wakeGridCell - 0.5;
    for (
      let c = Math.max(1, Math.floor(l - 2));
      c <= Math.min(wakeGridSize - 2, Math.ceil(l + 2));
      c++
    )
      for (
        let h = Math.max(1, Math.floor(a - 2));
        h <= Math.min(wakeGridSize - 2, Math.ceil(a + 2));
        h++
      ) {
        let u = c * wakeGridSize + h;
        if (!this.open[u]) continue;
        let d = h - a,
          f = c - l,
          p = d * n + f * i,
          y = d * i - f * n,
          g = Math.max(0, 1 - (p * p + y * y * 0.78) * 0.26),
          m = g * (1 - Math.abs(p) * 0.32);
        ((this.previous[u] -= m * r),
          (this.foam[u] = Math.min(1, this.foam[u] + o * g)));
      }
  }
  drive(t, e, n, i, r) {
    let o = Math.cos(e.angle),
      a = Math.sin(e.angle),
      l = Math.max(0, e.vx * o + e.vy * a),
      c = this.wake.waveStrength * (1 - 0.96 * this.wake.directed);
    for (let h = 0; h < t.length; h++) {
      let u = t[h],
        d = t[(h + 1) % t.length],
        f = d.x - u.x,
        p = d.z - u.z,
        y = Math.hypot(f, p);
      if (y < 0.25) continue;
      let g = p / y,
        m = -f / y,
        v = Math.ceil(y / (wakeGridCell * 1.35));
      for (let x = 0; x < v; x++) {
        let _ = (x + 0.5) / v,
          C = u.x + f * _,
          w = u.z + p * _,
          E = C - e.x,
          R = w - e.y,
          b = e.vx - e.turnRate * R,
          M = e.vy + e.turnRate * E,
          P = E * o + R * a,
          F = b * g + M * m,
          L = Math.max(0, F),
          k = P > 0 ? Math.max(0, -n) * 0.09 : 0,
          X = m * o - g * a,
          z = Math.max(0, i * X * 29 - r * Math.sign(P) * 13),
          Q = l * Math.abs(X) * (P > 0 ? 0.2 : 0.075),
          G = Math.max(0, -F - 5) * 4e-4,
          et = MathUtils.clamp((L + Q + k + z - 3) * 0.00115, 0, 0.13) - G;
        if (!et) continue;
        let rt = Math.max(0, L + Q + k - 16) * 0.00105;
        this.addPressure(
          C + g * wakeGridCell,
          w + m * wakeGridCell,
          g,
          m,
          (et * c * y) / (v * wakeGridCell),
          rt * c,
        );
      }
    }
  }
  step() {
    let { height: t, previous: e, next: n, wet: i, foam: r } = this;
    for (let o = 1; o < wakeGridSize - 1; o++) {
      let a = Math.min(o, wakeGridSize - 1 - o);
      for (let l = 1; l < wakeGridSize - 1; l++) {
        let c = o * wakeGridSize + l;
        if (!i[c]) {
          n[c] = e[c] = t[c] = r[c] = 0;
          continue;
        }
        let h = t[c],
          u =
            (i[c - 1] ? t[c - 1] : h) +
            (i[c + 1] ? t[c + 1] : h) +
            (i[c - wakeGridSize] ? t[c - wakeGridSize] : h) +
            (i[c + wakeGridSize] ? t[c + wakeGridSize] : h) -
            4 * h,
          d = e[c],
          f =
            (i[c - 1] ? e[c - 1] : d) +
            (i[c + 1] ? e[c + 1] : d) +
            (i[c - wakeGridSize] ? e[c - wakeGridSize] : d) +
            (i[c + wakeGridSize] ? e[c + wakeGridSize] : d) -
            4 * d,
          p = Math.min(a, l, wakeGridSize - 1 - l),
          y = Math.max(0, 10 - p) * 0.013;
        ((n[c] =
          (h + (h - d) * 0.939 + 0.22 * u + 0.072 * (u - f)) * (0.988 - y)),
          (r[c] *= 0.961));
      }
    }
    ((this.previous = t), (this.height = n), (this.next = e));
  }
  update(t, e, n, i, r, o, a, l, c) {
    let h = this.recenter(t.x, t.y);
    (this.updateHullBounds(e, t),
      this.wake.update(t, e, n, i, o, c),
      (this.ink.mesh.material.uniforms.night.value = Number(r)));
    let u = this.lastBoatPose ?? t;
    this.lastBoatPose = {
      x: t.x,
      y: t.y,
      angle: t.angle,
    };
    let d = this.accumulator;
    if (
      ((this.accumulator = Math.min(0.09, d + n)),
      this.accumulator < wakeGridStep && !h)
    )
      return;
    if ((this.open.set(this.wet), e.length >= 3)) {
      let p = wakeGridSize - 1,
        y = 0;
      for (let g of e) {
        let m = Math.floor((g.z - this.originZ) / wakeGridCell);
        ((p = Math.min(p, m)), (y = Math.max(y, m)));
      }
      jg(
        [e],
        this.open,
        this.originX,
        this.originZ,
        0,
        Math.max(p, 0),
        Math.min(y, wakeGridSize - 1),
      );
    }
    let f = wakeGridStep - d;
    for (; this.accumulator >= wakeGridStep;) {
      if (i && e.length >= 3 && this.wake.waveStrength > 0) {
        let p = n > 0 ? 1 - MathUtils.clamp(f / n, 0, 1) : 0,
          y = (u.x - t.x) * p,
          g = (u.y - t.y) * p,
          m = (u.angle - t.angle) * p,
          v = Math.sin(m),
          x = Math.cos(m),
          _ = e.map((C) => {
            let w = C.x - t.x,
              E = C.z - t.y;
            return {
              x: t.x + y + w * x - E * v,
              z: t.y + g + w * v + E * x,
            };
          });
        this.drive(
          _,
          {
            ...t,
            x: t.x + y,
            y: t.y + g,
            angle: t.angle + m,
          },
          o,
          a,
          l,
        );
      }
      (this.step(), (this.accumulator -= wakeGridStep), (f += wakeGridStep));
    }
    this.ink.draw(this, this.wake);
  }
};
var wakeVertexShader = `
  varying vec2 p;
  void main() {
    p = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
var wakeFragmentShader = `
  uniform float age, seed, strength, night, visibility;
  uniform int kind;
  varying vec2 p;

  float hash(vec2 cell) {
    return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 q) {
    vec2 cell = floor(q), f = fract(q);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x),
      mix(hash(cell + vec2(0, 1)), hash(cell + 1.0), f.x), f.y);
  }

  float crest(float distance, float width) {
    return 1.0 - smoothstep(width * .32, width, abs(distance));
  }

  void main() {
    float x = p.x;
    float z = p.y;
    float a = abs(z);
    float grain = noise(vec2(x * 13.0 - age * .8, z * 7.0 + seed));
    float fine = noise(vec2(x * 29.0 - age, z * 19.0 + seed));
    float broad = 0.0, foam = 0.0, shadow = 0.0;

    if (kind == 0) {
      // The profile narrows toward both ends and opens outward at the bow.
      float profile = .48 * pow(max(0.0, 1.0 - x*x * 1.4), .73);
      float d = a - profile - .05 - .025 * sin(x * 12.0 - age * 3.0 + z * 2.0);
      float span = 1.0 - smoothstep(.60, .98, abs(x));
      float bow = smoothstep(.13, .80, x);
      shadow = crest(d - .015, .18) * span * .52;
      broad = crest(d - .13 - bow * strength * .2, .14) * span * (.48 + strength * .27);
      foam = crest(d - .07, .047) * span * smoothstep(.30, .65, grain)
        * (.48 + strength * .48);
      foam += crest(d - .23 - bow * strength * .2, .044) * span
        * smoothstep(.44, .72, grain + fine * .15) * (.24 + bow * strength * .65);
    } else {
      float radius = length(vec2(x, z * 1.12));
      float angle = atan(z, x);
      float rough = sin(angle * 5.0 + seed) * .030 + sin(angle * 9.0) * .019;
      float breakUp = smoothstep(-.68, .28, sin(angle * 3.0 + seed) + grain * .42);
      broad = crest(radius - .73 - rough, .16) * breakUp * .60;
      foam = crest(radius - .78 - rough, .055) * breakUp;
      foam += crest(radius - .53 + rough, .085) * smoothstep(.21, .71, grain) * .52;
      foam += crest(z + x * .26, .15) * crest(x, .73) * (1.0 - smoothstep(.02, .38, age)) * .64;
    }

    float body = clamp(broad + shadow, 0.0, 1.0);
    float white = clamp(foam, 0.0, 1.0);
    vec3 surface = mix(vec3(.015, .10, .12), vec3(.035, .40, .37), broad);
    vec3 tint = mix(surface, vec3(.67, .91, .81), white * .85);
    tint *= mix(vec3(1), vec3(.49, .66, .86), night);
    float alpha = max(body * .53, white * .85);
    if (kind != 0) alpha *= strength;
    gl_FragColor = vec4(tint, alpha * visibility);
    #include <colorspace_fragment>
  }
`;
function createWakePatch(s, t) {
  let e = new Mesh(
    s,
    new ShaderMaterial({
      vertexShader: wakeVertexShader,
      fragmentShader: wakeFragmentShader,
      transparent: !0,
      depthWrite: !1,
      toneMapped: !1,
      uniforms: {
        kind: {
          value: t,
        },
        age: {
          value: 0,
        },
        seed: {
          value: Math.random() * 32,
        },
        strength: {
          value: 0,
        },
        night: {
          value: 0,
        },
        visibility: {
          value: 1,
        },
      },
    }),
  );
  return ((e.position.y = 0.34), (e.renderOrder = 2), e);
}
var BoatWater = class {
  constructor(t, terrain) {
    this.terrain = terrain;
    ((this.scene = t),
      (this.time = 0),
      (this.hullWave = new HullWaveSimulation(t, terrain)),
      (this.blade = new Vector3()),
      (this.previousBlades = new Map()),
      (this.activeOarWashes = new Map()),
      (this.oarWashes = new Set()),
      (this.oarReleasePhase = null),
      (this.patches = []),
      (this.geometry = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2)),
      (this.dropGeometry = new OctahedronGeometry(1)),
      (this.hull = createWakePatch(this.geometry, 0)),
      terrain.maskMaterial(this.hull.material),
      t.add(this.hull));
  }
  removePatch(t) {
    (t.mesh.removeFromParent(), t.mesh.material.dispose(), t.splash?.dispose());
  }
  reset() {
    for (let t of this.patches) this.removePatch(t);
    ((this.patches.length = 0),
      this.hullWave.reset(),
      (this.oarReleasePhase = null),
      this.previousBlades.clear());
    for (let t of this.oarWashes) t.dispose();
    (this.oarWashes.clear(), this.activeOarWashes.clear());
  }
  addOarRipple(t, e, n, i, r) {
    if (!this.terrain.isWater(t, e)) return;
    let o = createWakePatch(this.geometry, 2);
    ((o.position.x = t), (o.position.z = e), (o.rotation.y = -n));
    let a = r ? 0.64 : 0.55;
    ((o.material.uniforms.strength.value = a),
      (o.material.uniforms.night.value =
        this.hull.material.uniforms.night.value),
      this.terrain.maskMaterial(o.material),
      this.scene.add(o));
    let l = {
      mesh: o,
      scale: i,
      life: r ? 0.88 : 0.53,
      release: r,
      power: a,
      age: 0,
    };
    return (this.patches.push(l), l);
  }
  updateOars(t, e, n, i) {
    if (!n.oarStrokeActive) {
      ((this.oarReleasePhase = null), this.previousBlades.clear());
      for (let l of this.activeOarWashes.values()) l.finished = !0;
      this.activeOarWashes.clear();
      return;
    }
    let r = n.oarEnteredWater,
      o = this.oarReleasePhase !== null && n.rowPhase >= this.oarReleasePhase;
    (r || o) && (this.oarReleasePhase = r ? n.rowPhase + 1.55 : null);
    let a = !!this.hull.material.uniforms.night.value;
    for (let { oar: l, side: c } of n.oars) {
      let h = this.scene.worldToLocal(l.localToWorld(this.blade.set(l.userData.bladeX ?? 26, 0, 0))),
        u = this.previousBlades.get(c),
        d =
          u && i > 0
            ? MathUtils.clamp(
                ((h.x - u.x) * Math.cos(t.angle) +
                  (h.z - u.z) * Math.sin(t.angle)) /
                  i,
                -95,
                95,
              )
            : 0;
      u ? u.copy(h) : this.previousBlades.set(c, h.clone());
      let f = this.activeOarWashes.get(c);
      if (
        (r &&
          (f && (f.finished = !0),
          (f = new OarWash(this.scene, e, c, a, this.terrain.maskMaterial)),
          this.activeOarWashes.set(c, f),
          this.oarWashes.add(f)),
        f && this.terrain.isWater(h.x, h.z) && f.sample(h),
        o && f && ((f.finished = !0), this.activeOarWashes.delete(c)),
        !(r || o))
      )
        continue;
      let p = this.addOarRipple(h.x, h.z, t.angle - c * 0.24, e, o);
      p &&
        (p.mesh.scale.set(5.4 * e, 1, 4 * e),
        (p.splash = new OarSplash(
          this.scene,
          this.dropGeometry,
          h,
          e,
          t.angle,
          c,
          d,
          o,
          a,
          this.terrain.maskMaterial,
        )));
    }
  }
  update(t, e, n, i, r, o, a, l, c, h, u, d) {
    this.time = (this.time + i) % 4096;
    let f = MathUtils.clamp((n - 4) / 73, 0, 1),
      p = a * e * 0.57,
      y = this.hull.material.uniforms;
    (this.hull.position.set(t.x, 0.32, t.y),
      (this.hull.rotation.y = -t.angle),
      this.hull.scale.set(p, 1, p * 0.55),
      (y.age.value = this.time),
      (y.strength.value = 0));
    let g = Math.abs(t.turnRate ?? 0) * 0.24;
    ((y.visibility.value =
      1 - MathUtils.smoothstep(Math.max(f, g), 0.05, 0.32)),
      (this.hull.visible = y.visibility.value > 0),
      (y.night.value = Number(o)),
      this.hullWave.update(t, l, i, r, o, c, h, u, d));
    for (let m of this.oarWashes)
      m.update(i) || (m.dispose(), this.oarWashes.delete(m));
    for (let m = this.patches.length - 1; m >= 0; m--) {
      let v = this.patches[m],
        { mesh: x } = v;
      v.age += i;
      let _ = v.age / v.life;
      if (_ >= 1) {
        (this.removePatch(v), this.patches.splice(m, 1));
        continue;
      }
      let C = (1 - _) ** 1.45;
      ((x.material.uniforms.age.value = v.age),
        (x.material.uniforms.strength.value = v.power * C),
        (x.material.uniforms.night.value = Number(o)));
      let w = (4 + (v.release ? 12 : 7) * _) * v.scale;
      (x.scale.set(w * (v.release ? 1.75 : 1.28), 1, w),
        v.splash?.update(v.age));
    }
  }
};
var lh = 0;
var TS = 1;
var AS = new Vector3();
var $g = new Line3();
var sp = new Plane();
var Qg = new Vector3();
var ah = new Triangle();
var ch = class {
  constructor() {
    ((this.tolerance = -1),
      (this.faces = []),
      (this.newFaces = []),
      (this.assigned = new hh()),
      (this.unassigned = new hh()),
      (this.vertices = []));
  }
  setFromPoints(t) {
    if (t.length >= 4) {
      this.makeEmpty();
      for (let e = 0, n = t.length; e < n; e++)
        this.vertices.push(new rp(t[e]));
      this.compute();
    }
    return this;
  }
  setFromObject(t) {
    let e = [];
    return (
      t.updateMatrixWorld(!0),
      t.traverse(function (n) {
        let i = n.geometry;
        if (i !== void 0) {
          let r = i.attributes.position;
          if (r !== void 0)
            for (let o = 0, a = r.count; o < a; o++) {
              let l = new Vector3();
              (l.fromBufferAttribute(r, o).applyMatrix4(n.matrixWorld),
                e.push(l));
            }
        }
      }),
      this.setFromPoints(e)
    );
  }
  containsPoint(t) {
    let e = this.faces;
    for (let n = 0, i = e.length; n < i; n++)
      if (e[n].distanceToPoint(t) > this.tolerance) return !1;
    return !0;
  }
  intersectRay(t, e) {
    let n = this.faces,
      i = -1 / 0,
      r = 1 / 0;
    for (let o = 0, a = n.length; o < a; o++) {
      let l = n[o],
        c = l.distanceToPoint(t.origin),
        h = l.normal.dot(t.direction);
      if (c > 0 && h >= 0) return null;
      let u = h !== 0 ? -c / h : 0;
      if (
        !(u <= 0) &&
        (h > 0 ? (r = Math.min(u, r)) : (i = Math.max(u, i)), i > r)
      )
        return null;
    }
    return (i !== -1 / 0 ? t.at(i, e) : t.at(r, e), e);
  }
  intersectsRay(t) {
    return this.intersectRay(t, AS) !== null;
  }
  makeEmpty() {
    return ((this.faces = []), (this.vertices = []), this);
  }
  addVertexToFace(t, e) {
    return (
      (t.face = e),
      e.outside === null
        ? this.assigned.append(t)
        : this.assigned.insertBefore(e.outside, t),
      (e.outside = t),
      this
    );
  }
  removeVertexFromFace(t, e) {
    return (
      t === e.outside &&
        (t.next !== null && t.next.face === e
          ? (e.outside = t.next)
          : (e.outside = null)),
      this.assigned.remove(t),
      this
    );
  }
  removeAllVerticesFromFace(t) {
    if (t.outside !== null) {
      let e = t.outside,
        n = t.outside;
      for (; n.next !== null && n.next.face === t;) n = n.next;
      return (
        this.assigned.removeSubList(e, n),
        (e.prev = n.next = null),
        (t.outside = null),
        e
      );
    }
  }
  deleteFaceVertices(t, e) {
    let n = this.removeAllVerticesFromFace(t);
    if (n !== void 0)
      if (e === void 0) this.unassigned.appendChain(n);
      else {
        let i = n;
        do {
          let r = i.next;
          (e.distanceToPoint(i.point) > this.tolerance
            ? this.addVertexToFace(i, e)
            : this.unassigned.append(i),
            (i = r));
        } while (i !== null);
      }
    return this;
  }
  resolveUnassignedPoints(t) {
    if (this.unassigned.isEmpty() === !1) {
      let e = this.unassigned.first();
      do {
        let n = e.next,
          i = this.tolerance,
          r = null;
        for (let o = 0; o < t.length; o++) {
          let a = t[o];
          if (a.mark === lh) {
            let l = a.distanceToPoint(e.point);
            if ((l > i && ((i = l), (r = a)), i > 1e3 * this.tolerance)) break;
          }
        }
        (r !== null && this.addVertexToFace(e, r), (e = n));
      } while (e !== null);
    }
    return this;
  }
  computeExtremes() {
    let t = new Vector3(),
      e = new Vector3(),
      n = [],
      i = [];
    for (let r = 0; r < 3; r++) n[r] = i[r] = this.vertices[0];
    (t.copy(this.vertices[0].point), e.copy(this.vertices[0].point));
    for (let r = 0, o = this.vertices.length; r < o; r++) {
      let a = this.vertices[r],
        l = a.point;
      for (let c = 0; c < 3; c++)
        l.getComponent(c) < t.getComponent(c) &&
          (t.setComponent(c, l.getComponent(c)), (n[c] = a));
      for (let c = 0; c < 3; c++)
        l.getComponent(c) > e.getComponent(c) &&
          (e.setComponent(c, l.getComponent(c)), (i[c] = a));
    }
    return (
      (this.tolerance =
        3 *
        Number.EPSILON *
        (Math.max(Math.abs(t.x), Math.abs(e.x)) +
          Math.max(Math.abs(t.y), Math.abs(e.y)) +
          Math.max(Math.abs(t.z), Math.abs(e.z)))),
      {
        min: n,
        max: i,
      }
    );
  }
  computeInitialHull() {
    let t = this.vertices,
      e = this.computeExtremes(),
      n = e.min,
      i = e.max,
      r = 0,
      o = 0;
    for (let d = 0; d < 3; d++) {
      let f = i[d].point.getComponent(d) - n[d].point.getComponent(d);
      f > r && ((r = f), (o = d));
    }
    let a = n[o],
      l = i[o],
      c,
      h;
    ((r = 0), $g.set(a.point, l.point));
    for (let d = 0, f = this.vertices.length; d < f; d++) {
      let p = t[d];
      if (p !== a && p !== l) {
        $g.closestPointToPoint(p.point, !0, Qg);
        let y = Qg.distanceToSquared(p.point);
        y > r && ((r = y), (c = p));
      }
    }
    ((r = -1), sp.setFromCoplanarPoints(a.point, l.point, c.point));
    for (let d = 0, f = this.vertices.length; d < f; d++) {
      let p = t[d];
      if (p !== a && p !== l && p !== c) {
        let y = Math.abs(sp.distanceToPoint(p.point));
        y > r && ((r = y), (h = p));
      }
    }
    let u = [];
    if (sp.distanceToPoint(h.point) < 0) {
      u.push(
        gi.create(a, l, c),
        gi.create(h, l, a),
        gi.create(h, c, l),
        gi.create(h, a, c),
      );
      for (let d = 0; d < 3; d++) {
        let f = (d + 1) % 3;
        (u[d + 1].getEdge(2).setTwin(u[0].getEdge(f)),
          u[d + 1].getEdge(1).setTwin(u[f + 1].getEdge(0)));
      }
    } else {
      u.push(
        gi.create(a, c, l),
        gi.create(h, a, l),
        gi.create(h, l, c),
        gi.create(h, c, a),
      );
      for (let d = 0; d < 3; d++) {
        let f = (d + 1) % 3;
        (u[d + 1].getEdge(2).setTwin(u[0].getEdge((3 - d) % 3)),
          u[d + 1].getEdge(0).setTwin(u[f + 1].getEdge(1)));
      }
    }
    for (let d = 0; d < 4; d++) this.faces.push(u[d]);
    for (let d = 0, f = t.length; d < f; d++) {
      let p = t[d];
      if (p !== a && p !== l && p !== c && p !== h) {
        r = this.tolerance;
        let y = null;
        for (let g = 0; g < 4; g++) {
          let m = this.faces[g].distanceToPoint(p.point);
          m > r && ((r = m), (y = this.faces[g]));
        }
        y !== null && this.addVertexToFace(p, y);
      }
    }
    return this;
  }
  reindexFaces() {
    let t = [];
    for (let e = 0; e < this.faces.length; e++) {
      let n = this.faces[e];
      n.mark === lh && t.push(n);
    }
    return ((this.faces = t), this);
  }
  nextVertexToAdd() {
    if (this.assigned.isEmpty() === !1) {
      let t,
        e = 0,
        n = this.assigned.first().face,
        i = n.outside;
      do {
        let r = n.distanceToPoint(i.point);
        (r > e && ((e = r), (t = i)), (i = i.next));
      } while (i !== null && i.face === n);
      return t;
    }
  }
  computeHorizon(t, e, n, i) {
    (this.deleteFaceVertices(n), (n.mark = TS));
    let r;
    e === null ? (r = e = n.getEdge(0)) : (r = e.next);
    do {
      let o = r.twin,
        a = o.face;
      (a.mark === lh &&
        (a.distanceToPoint(t) > this.tolerance
          ? this.computeHorizon(t, o, a, i)
          : i.push(r)),
        (r = r.next));
    } while (r !== e);
    return this;
  }
  addAdjoiningFace(t, e) {
    let n = gi.create(t, e.tail(), e.head());
    return (this.faces.push(n), n.getEdge(-1).setTwin(e.twin), n.getEdge(0));
  }
  addNewFaces(t, e) {
    this.newFaces = [];
    let n = null,
      i = null;
    for (let r = 0; r < e.length; r++) {
      let o = e[r],
        a = this.addAdjoiningFace(t, o);
      (n === null ? (n = a) : a.next.setTwin(i),
        this.newFaces.push(a.face),
        (i = a));
    }
    return (n.next.setTwin(i), this);
  }
  addVertexToHull(t) {
    let e = [];
    return (
      this.unassigned.clear(),
      this.removeVertexFromFace(t, t.face),
      this.computeHorizon(t.point, null, t.face, e),
      this.addNewFaces(t, e),
      this.resolveUnassignedPoints(this.newFaces),
      this
    );
  }
  cleanup() {
    return (
      this.assigned.clear(),
      this.unassigned.clear(),
      (this.newFaces = []),
      this
    );
  }
  compute() {
    let t;
    for (this.computeInitialHull(); (t = this.nextVertexToAdd()) !== void 0;)
      this.addVertexToHull(t);
    return (this.reindexFaces(), this.cleanup(), this);
  }
};
var gi = class s {
  constructor() {
    ((this.normal = new Vector3()),
      (this.midpoint = new Vector3()),
      (this.area = 0),
      (this.constant = 0),
      (this.outside = null),
      (this.mark = lh),
      (this.edge = null));
  }
  static create(t, e, n) {
    let i = new s(),
      r = new Ga(t, i),
      o = new Ga(e, i),
      a = new Ga(n, i);
    return (
      (r.next = a.prev = o),
      (o.next = r.prev = a),
      (a.next = o.prev = r),
      (i.edge = r),
      i.compute()
    );
  }
  getEdge(t) {
    let e = this.edge;
    for (; t > 0;) ((e = e.next), t--);
    for (; t < 0;) ((e = e.prev), t++);
    return e;
  }
  compute() {
    let t = this.edge.tail(),
      e = this.edge.head(),
      n = this.edge.next.head();
    return (
      ah.set(t.point, e.point, n.point),
      ah.getNormal(this.normal),
      ah.getMidpoint(this.midpoint),
      (this.area = ah.getArea()),
      (this.constant = this.normal.dot(this.midpoint)),
      this
    );
  }
  distanceToPoint(t) {
    return this.normal.dot(t) - this.constant;
  }
};
var Ga = class {
  constructor(t, e) {
    ((this.vertex = t),
      (this.prev = null),
      (this.next = null),
      (this.twin = null),
      (this.face = e));
  }
  head() {
    return this.vertex;
  }
  tail() {
    return this.prev ? this.prev.vertex : null;
  }
  length() {
    let t = this.head(),
      e = this.tail();
    return e !== null ? e.point.distanceTo(t.point) : -1;
  }
  lengthSquared() {
    let t = this.head(),
      e = this.tail();
    return e !== null ? e.point.distanceToSquared(t.point) : -1;
  }
  setTwin(t) {
    return ((this.twin = t), (t.twin = this), this);
  }
};
var rp = class {
  constructor(t) {
    ((this.point = t),
      (this.prev = null),
      (this.next = null),
      (this.face = null));
  }
};
var hh = class {
  constructor() {
    ((this.head = null), (this.tail = null));
  }
  first() {
    return this.head;
  }
  last() {
    return this.tail;
  }
  clear() {
    return ((this.head = this.tail = null), this);
  }
  insertBefore(t, e) {
    return (
      (e.prev = t.prev),
      (e.next = t),
      e.prev === null ? (this.head = e) : (e.prev.next = e),
      (t.prev = e),
      this
    );
  }
  insertAfter(t, e) {
    return (
      (e.prev = t),
      (e.next = t.next),
      e.next === null ? (this.tail = e) : (e.next.prev = e),
      (t.next = e),
      this
    );
  }
  append(t) {
    return (
      this.head === null ? (this.head = t) : (this.tail.next = t),
      (t.prev = this.tail),
      (t.next = null),
      (this.tail = t),
      this
    );
  }
  appendChain(t) {
    for (
      this.head === null ? (this.head = t) : (this.tail.next = t),
        t.prev = this.tail;
      t.next !== null;
    )
      t = t.next;
    return ((this.tail = t), this);
  }
  remove(t) {
    return (
      t.prev === null ? (this.head = t.next) : (t.prev.next = t.next),
      t.next === null ? (this.tail = t.prev) : (t.next.prev = t.prev),
      this
    );
  }
  removeSubList(t, e) {
    return (
      t.prev === null ? (this.head = e.next) : (t.prev.next = e.next),
      e.next === null ? (this.tail = t.prev) : (e.next.prev = t.prev),
      this
    );
  }
  isEmpty() {
    return this.head === null;
  }
};
var HullWaterline = class {
  constructor(root) {
    this.root = root;
    this.contour = [];
    this.inverseRoot = new Matrix4();
    this.hullToRoot = new Matrix4();
  }
  setHull(t) {
    t.updateWorldMatrix(!0, !0);
    let e = t.matrixWorld.clone().invert(),
      n = [];
    t.traverse((u) => {
      if (!u.isMesh || u.isSkinnedMesh) return;
      let d = e.clone().multiply(u.matrixWorld),
        f = u.geometry.getAttribute("position");
      for (let p = 0; p < f.count; p++)
        n.push(new Vector3().fromBufferAttribute(f, p).applyMatrix4(d));
    });
    let i = new ch().setFromPoints(n),
      r = new Map(),
      o = [],
      a = new Set();
    for (let u of i.faces) {
      let d = u.edge;
      do {
        let f = d.tail(),
          p = d.head();
        (r.has(f) || r.set(f, f.point.clone()),
          r.has(p) || r.set(p, p.point.clone()),
          a.has(d.twin) || o.push([r.get(f), r.get(p)]),
          a.add(d),
          (d = d.next));
      } while (d !== u.edge);
    }
    ((this.model = t), (this.vertices = r), (this.edges = o));
    this.section = o.map(() => ({
      x: 0,
      z: 0,
      angle: 0,
    }));
  }
  update() {
    if (!this.model) return;
    this.model.updateWorldMatrix(!0, !1);
    this.inverseRoot.copy(this.root.matrixWorld).invert();
    this.hullToRoot.multiplyMatrices(this.inverseRoot, this.model.matrixWorld);
    for (let [o, a] of this.vertices)
      a.copy(o.point).applyMatrix4(this.hullToRoot);
    let t = 0,
      e = 0,
      n = 0;
    for (let [o, a] of this.edges) {
      if (o.y > 0 == a.y > 0) continue;
      let l = o.y / (o.y - a.y),
        c = this.section[t++];
      ((c.x = MathUtils.lerp(o.x, a.x, l)),
        (c.z = MathUtils.lerp(o.z, a.z, l)),
        (e += c.x),
        (n += c.z));
    }
    if (t < 3) {
      this.contour = [];
      return;
    }
    ((e /= t), (n /= t));
    let i = this.section.slice(0, t);
    for (let o of i) o.angle = Math.atan2(o.z - n, o.x - e);
    i.sort((o, a) => o.angle - a.angle);
    this.contour = i;
  }
};
var fallbackDraft = 4;
var clamp = (s, t, e) => Math.max(t, Math.min(e, s));
var approach = (s, t, e, n) => s + (t - s) * -Math.expm1(-e * n);
function stepBoatMotion(boat, direction, topSpeed, sprinting, delta, move, canOccupy) {
  const previousAngle = boat.angle;
  let hasInput = !!(direction.x || direction.y),
    headingDelta = hasInput
      ? Math.atan2(direction.y, direction.x) - boat.angle
      : 0,
    turnError = Math.atan2(Math.sin(headingDelta), Math.cos(headingDelta)),
    turnLimit = sprinting ? 7 : 4.5,
    targetTurnRate = clamp(turnError * 6, -turnLimit, turnLimit);
  ((boat.turnRate = approach(boat.turnRate, targetTurnRate, 14, delta)),
    (boat.angle += boat.turnRate * delta));
  if (boat.angle !== previousAngle && !canOccupy(boat.x, boat.y, boat.angle)) {
    boat.angle = previousAngle;
    boat.turnRate = 0;
  }
  let cosHeading = Math.cos(boat.angle),
    sinHeading = Math.sin(boat.angle),
    forwardSpeed = boat.vx * cosHeading + boat.vy * sinHeading,
    sideSpeed = boat.vy * cosHeading - boat.vx * sinHeading,
    alignment = hasInput ? Math.max(0, Math.cos(turnError)) : 0,
    targetSpeed = topSpeed * alignment * (sprinting ? 2.15 : 1),
    nextForwardSpeed = approach(
      forwardSpeed,
      targetSpeed,
      hasInput ? (sprinting ? 7 : 2.9) : 2.1,
      delta,
    ),
    nextSideSpeed = approach(sideSpeed, 0, 5.8, delta);
  if (
    ((boat.vx = nextForwardSpeed * cosHeading - nextSideSpeed * sinHeading),
    (boat.vy = nextForwardSpeed * sinHeading + nextSideSpeed * cosHeading),
    delta)
  ) {
    let { x: _, y: C } = boat;
    (move(boat, boat.vx * delta, boat.vy * delta),
      (boat.vx = (boat.x - _) / delta),
      (boat.vy = (boat.y - C) / delta));
  }
  ((boat.acceleration = delta ? (nextForwardSpeed - forwardSpeed) / delta : 0),
    (boat.rowing =
      hasInput &&
      (Math.hypot(boat.vx, boat.vy) > 5 || Math.abs(boat.turnRate) > 0.45)));
}
function animateHull(motion, speed, delta, reducedMotion) {
  this.bobTime += delta;
  let hullState = this.hullMotion,
    lastSpeed = hullState.speed ?? speed;
  if (delta > 0) {
    let x = MathUtils.clamp((speed - lastSpeed) / delta, -400, 400);
    ((hullState.speed = speed),
      (hullState.surge = MathUtils.lerp(
        hullState.surge,
        x,
        1 - Math.exp(-delta * 11),
      )));
  }
  let cosHeading = Math.cos(motion.angle),
    sinHeading = Math.sin(motion.angle),
    sideSpeed = motion.vy * cosHeading - motion.vx * sinHeading,
    turnRoll = motion.turnRate * (0.013 + Math.min(speed, 125) * 48e-5),
    targetRoll = MathUtils.clamp(turnRoll - sideSpeed * 0.0014, -0.19, 0.19),
    targetPitch = MathUtils.clamp(
      hullState.surge * 55e-5 + speed * 2e-4,
      -0.115,
      0.145,
    ),
    targetHeave = MathUtils.clamp(
      hullState.surge * 0.008 - Math.abs(targetRoll) * 5,
      -2.2,
      1.4,
    ),
    advanceSpring = (x, _, C) => {
      let w = C * 0.58,
        E = Math.sqrt(C * C - w * w),
        R = x.value - _,
        b = (x.velocity + w * R) / E,
        M = Math.exp(-w * delta),
        P = Math.sin(E * delta),
        F = Math.cos(E * delta),
        L = R * F + b * P;
      return (
        (x.value = _ + L * M),
        (x.velocity = (E * (b * F - R * P) - w * L) * M),
        x.value
      );
    },
    { hullHeight: hullHeight, hullMinY: hullMinY } = this.boat.userData,
    draft =
      (hullHeight
        ? hullHeight * boatSubmersion + hullMinY
        : fallbackDraft) *
      (this.boat.scale.x / this.baseBoatScale),
    heave = advanceSpring(hullState.heave, targetHeave, 9);
  (this.boat.position.set(
    motion.x,
    -draft + (reducedMotion ? 0 : (heave + 0.65 * Math.sin(this.bobTime * 2)) * this.boat.scale.x),
    motion.y,
  ),
    (this.boat.rotation.y = -motion.angle),
    (this.boat.rotation.x =
      reducedMotion ? 0 : advanceSpring(hullState.roll, targetRoll, 9) +
      0.027 * Math.sin(this.bobTime * 2.1)),
    (this.boat.rotation.z =
      reducedMotion ? 0 : advanceSpring(hullState.pitch, targetPitch, 11) +
      0.014 * Math.sin(this.bobTime * 1.7)));
}
export { createCrew, BoatWater, HullWaterline, stepBoatMotion, animateHull };
