/** 街景：铺面、雨棚、地面、雨、伞。人怎么演在 index.ts */
import {createFloor} from '../../stage/floor';
import {ease, hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createSolids} from '../../stage/solids';
import type {Stage} from '../../stage/types';

export const AWNING = {left: -3.5, right: -0.5, back: -2.1, front: -1.05, high: 1.62};
const HOUSES: [number, string][] = [[2.9, '#8c7460'], [3.4, '#6f766f'], [3.6, '#94705c'], [3, '#a08f74'], [3.3, '#7b6a5e'], [3.1, '#8f8576'], [3.5, '#7a5a4a'], [3, '#747b7c']];

export function createStreet(stage: Stage) {
  const {three} = stage, uRain = {value: 0};
  const uniforms = {uRain}, declare = 'uniform float uRain;';
  // ---- 铺面：一栋一个颜色，楼下橱窗、楼上小窗。天一暗，里面的灯就显出来了
  let x = -14.4;
  const lots = HOUSES.map(([wide, color], i) => { const at = x + wide / 2; x += wide; return {at, wide, color: hex(color), tall: 4.6 + ((i * 7) % 5) * 0.32}; });
  const houses = createSolids(stage, {
    geometry: new three.BoxGeometry(1, 1, 1).translate(0, 0.5, -0.5), count: lots.length, color: [1, 1, 1], roughness: 0.92, uniforms, declare, pick: i => [...lots[i]!.color, (i * 0.37) % 1],
    surface: /* glsl */ `if (n.z > .5) {
      vec2 p = vec2(vLocal.x*vSize.x, vLocal.y*vSize.y); float half_ = vSize.x*.5;
      vec4 stain = noiseOn(vWorld*vec3(.5, .3, .5), n);
      albedo = vPick.rgb*(.82 + .3*stain.r);
      n = bumped(n, vWorld*1.6, .006);
      float shop = step(p.y, 1.5);
      vec2 c = shop > .5 ? vec2(p.x, p.y - .86) : vec2((fract((p.x + half_)/vSize.x*3.) - .5)*vSize.x/3., mod(p.y - 1.78, 1.42) - .62);
      vec2 size = shop > .5 ? vec2(half_ - .3, .52) : vec2(.27, .43);
      vec2 q = abs(c) - size;
      float frame = max(q.x, q.y);
      float wood_ = smoothstep(.075, .07, frame);
      albedo = mix(albedo, shop > .5 ? mix(vec3(.05, .075, .065), vec3(.12, .05, .035), step(.5, vPick.a)) : vec3(.42, .39, .34), wood_);
      float bars = shop > .5 ? min(abs(abs(c.x) - size.x*.36), abs(c.y - .3)) : min(abs(c.x), abs(c.y - .1));
      float glass_ = smoothstep(.0, -.006, frame)*smoothstep(.014, .02, bars);
      // 橱窗里：两层搁板，立着一排大小不一的盘子
      vec2 shelf = vec2(floor(c.x*9. + vPick.a*30.), floor((c.y + .52)/.34)); float up_ = fract((c.y + .52)/.34)*.34;
      float big = .03 + .024*dice(shelf).x, plate = length(vec2((fract(c.x*9. + vPick.a*30.) - .5)/9., up_ - big));
      float goods = smoothstep(big, big - .006, plate)*(1. - .35*smoothstep(.006, .0, abs(plate - big*.62)))*step(.25, dice(shelf).z)*step(c.y, .16);
      float lamp = shop > .5 ? 1. - .5*goods - .35*step(.31, up_) : step(.55, dice(vec2(floor((p.x + half_)/vSize.x*3.), floor((p.y - 1.78)/1.42) + vPick.a*9.)).x);
      albedo = mix(albedo, vec3(.05, .06, .07), glass_);
      rough = mix(rough, .14, glass_);
      glow += glass_*mix(vec3(1., .62, .3), vec3(1., .5, .19), uRain)*mix(vec3(1.), vec3(1.)*(.35 + .35*dice(vec2(floor(c.x*9. + vPick.a*30.), floor(c.y*2.9) + 9.))), shop*step(lamp, .6))*lamp*(.04 + .5*uRain)*(.4 + .95*smoothstep(-.5, .5, c.y));
      if (shop > .5) albedo *= 1. - .45*smoothstep(.12, .0, abs(p.y - 1.46))*step(p.y, 1.46);
    }`,
  });
  lots.forEach(({at, wide, tall}, i) => houses.place(i, [at, 0, AWNING.back - (i % 2) * 0.05], [wide, tall, 2]));
  houses.commit();
  const ledges = createSolids(stage, {geometry: new three.BoxGeometry(1, 0.09, 0.24), count: lots.length, color: hex('#b8ab96'), roughness: 0.9});
  lots.forEach(({at, wide}, i) => ledges.place(i, [at, 1.56, AWNING.back + 0.02], [wide - 0.03, 1, 1]));
  ledges.commit();
  // ---- 雨棚：躲雨的地方。布面微微兜着，下沿是一排半圆
  const [wide, deep] = [AWNING.right - AWNING.left, AWNING.front - AWNING.back];
  const cloth = new three.PlaneGeometry(wide, 1.3, 240, 24), spots = cloth.getAttribute('position');
  for (let i = 0; i < spots.count; i += 1) {
    const [u, v] = [spots.getX(i), 0.5 - spots.getY(i) / 1.3], hang = Math.max(0, v - 0.86) / 0.14;
    const scallop = 0.09 + 0.045 * Math.sqrt(Math.max(0, 1 - (((u / 0.25 + 100) % 1) * 2 - 1) ** 2));
    spots.setXYZ(i, u, -0.34 * Math.min(1, v / 0.86) - 0.035 * Math.sin(Math.PI * Math.min(1, v / 0.86)) - hang * scallop, deep * Math.min(1, v / 0.86) + 0.004 * hang);
  }
  cloth.computeVertexNormals();
  const awning = createSolids(stage, {geometry: cloth, color: hex('#c9b99a'), roughness: 0.95, thin: true, through: hex('#6a5a40'), surface: 'albedo = mix(albedo, vec3(.33, .055, .04), step(.5, fract(vLocal.x*2. + .25)))*(.85 + .3*noiseOn(vWorld*2., n).b);'});
  awning.place(0, [(AWNING.left + AWNING.right) / 2, AWNING.high + 0.36, AWNING.back]);
  awning.commit();
  // ---- 路灯
  const post = [[0, 0], [0.09, 0], [0.09, 0.05], [0.05, 0.09], [0.028, 0.16], [0.022, 2.1], [0.035, 2.13], [0, 2.14]].map(p => new three.Vector2(p[0], p[1]));
  const lampAt: V3[] = [[-4.6, 0, 1.75], [3.4, 0, 1.75], [9.4, 0, 1.75], [-9.8, 0, 1.75]];
  const posts = createSolids(stage, {geometry: new three.LatheGeometry(post, 32), count: lampAt.length, color: hex('#2c3432'), roughness: 0.5});
  const bulbs = createSolids(stage, {geometry: new three.SphereGeometry(0.1, 32, 20), count: lampAt.length, color: hex('#e8ddc4'), roughness: 0.4, uniforms, declare, surface: 'glow += vec3(1.5, .95, .5)*uRain;'});
  lampAt.forEach((at, i) => { posts.place(i, at); bulbs.place(i, [at[0], 2.22, at[2]]); });
  posts.commit();
  bulbs.commit();
  // ---- 地面：人行道的石板、路沿、柏油路。雨下起来颜色变深，开始映出人来
  const floor = createFloor(stage, {
    color: hex('#8f8980'), wet: 0.02, rough: 0.5, uniforms, declare: `${declare}\nfloat ring_(vec2 q, float t){ vec2 c = floor(q); vec3 r = dice(c); float age = fract(t*1.7 + r.x), d = length(fract(q) - .5 - (r.yz - .5)*.5); return smoothstep(.05, .0, abs(d - age*.32))*(1. - age); }`,
    surface: /* glsl */ `{
      float road = smoothstep(1.98, 2., p.y), curb = smoothstep(1.84, 1.85, p.y)*(1. - road);
      vec2 q = p*vec2(1.7, 2.3); q.x += .5*mod(floor(q.y), 2.);
      vec2 f = fract(q), e = min(f, 1. - f)/vec2(1.7, 2.3);
      float slab = dice(floor(q)).x, gap = smoothstep(.012, .004, min(e.x, e.y))*fadeDetail(q);
      albedo *= mix((.8 + .35*slab)*(1. - .55*gap), 1., max(road, curb));
      albedo = mix(albedo, vec3(.07, .072, .076)*(.88 + .24*fine.g), road);
      albedo = mix(albedo, vec3(.42, .41, .39)*(.8 + .3*fine.g), curb);
      float line_ = road*step(abs(p.y - 4.6), .06)*step(.4, fract(p.x*.35));
      albedo = mix(albedo, vec3(.6), line_*.8);
      float pool = smoothstep(.42, .6, grain.r + .25*gap);
      albedo *= 1. - uRain*(.52 + .2*pool);
      wet = uRain*(.42 + .5*pool); rough = mix(.9, .18, pool);
      float drops = ring_(p*3.1, uTime) + ring_(p*4.3 + 7.3, uTime + .4);
      glow += uZenith*drops*uRain*.5*smoothstep(14., 4., far);
      // 橱窗的暖光铺在店门口的湿地上，离店越远越淡。不用真灯：灯会让第一帧多等好几秒
      glow += albedo*vec3(1., .5, .19)*uRain*1.6*exp(-max(0., vWorld.z + 2.1)*.85)*(.75 + .25*sin(vWorld.x*1.9));
      rough += drops*.6;
    }`,
  });
  return {
    solids: [houses, ledges, awning, posts, bulbs], casters: [awning, posts], floor,
    update(rain: number) { uRain.value = rain; },
    dispose() { for (const one of [houses, ledges, awning, posts, bulbs, floor]) one.dispose(); },
  };
}

/** 雨丝：一根根从天上落，位置只由时间算。雨棚底下、主角的伞底下没有 */
export function createRain({three, air, seed}: Stage, many = 9000) {
  const random = seededRandom(seed + 5);
  const seeds = Float32Array.from({length: many * 4}, random);
  const geometry = new three.InstancedBufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('aSeed', new three.InstancedBufferAttribute(seeds, 4));
  const uniforms = {...air.uniforms, uRain: {value: 0}, uAt: {value: new three.Vector3()}, uDry: {value: new three.Vector4()}, uPixel: {value: 0.001}};
  const material = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: three.AdditiveBlending, side: three.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; uniform float uTime; uniform float uRain; uniform vec3 uAt; uniform vec4 uDry; uniform float uPixel; varying float vAlpha;
      void main(){
        float fall = 7.5 + 2.5*aSeed.w;
        vec3 p = vec3(aSeed.x, 0., aSeed.z)*vec3(13., 1., 11.) - vec3(6.5, 0., 5.5);
        p.xz = mod(p.xz - uAt.xz + vec2(6.5, 5.5), vec2(13., 11.)) - vec2(6.5, 5.5) + uAt.xz;
        p.y = 5.5 - mod(aSeed.y*5.5 + uTime*fall, 5.5);
        p.x += p.y*.05;
        vec3 way = normalize(vec3(.05, 1., 0.)), side = normalize(cross(way, cameraPosition - p));
        float away = length(cameraPosition - p), thick = .0016 + .0012*aSeed.w, seen = max(thick, uPixel*away*.6);
        vec3 q = p + way*position.y*(.2 + .2*aSeed.w) + side*position.x*seen;
        gl_Position = projectionMatrix*viewMatrix*vec4(q, 1.);
        float dry = step(length(p.xz - uDry.xy), uDry.z)*step(p.y, uDry.w);
        dry = max(dry, step(${AWNING.left.toFixed(2)}, p.x)*step(p.x, ${AWNING.right.toFixed(2)})*step(p.z, ${AWNING.front.toFixed(2)})*step(p.y, ${(AWNING.high + 0.2).toFixed(2)}));
        vAlpha = (1. - dry)*step(aSeed.z*.97, uRain)*thick/seen*smoothstep(1.2, 3., away)*smoothstep(13., 5., away)*(.2 + .45*aSeed.w);
      }`,
    fragmentShader: 'uniform vec3 uZenith; uniform vec3 uHorizon; varying float vAlpha; void main(){ gl_FragColor = vec4((uZenith + uHorizon)*.85*vAlpha, 1.); }',
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return {
    mesh,
    /** at 是镜头看着的地方，雨只下在它周围；dry 是主角的伞：[x, z, 半径, 离地] */
    update(rain: number, at: V3, dry: [number, number, number, number], pixel: number) {
      mesh.visible = rain > 0.001;
      uniforms.uRain.value = rain;
      uniforms.uAt.value.set(...at);
      uniforms.uDry.value.set(...dry);
      uniforms.uPixel.value = pixel;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

/** 伞：八片布、一根杆、一个弯钩。open 从 0 收着到 1 撑开；没撑的时候像拐杖一样斜拎着 */
export const UMBRELLA = {radius: 0.44, high: 0.15};
export function createUmbrellas(stage: Stage, colors: string[], long: number) {
  const {three} = stage, {radius, high} = UMBRELLA;
  const dome = new three.LatheGeometry(Array.from({length: 25}, (_, i) => { const a = (i / 24) * 1.25; return new three.Vector2((radius * Math.sin(a)) / Math.sin(1.25), -high * (1 - Math.cos(a)) / (1 - Math.cos(1.25))); }), 96);
  const p = dome.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) { // 伞骨之间的布往里兜一点
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], r = Math.hypot(x, z) / radius, dip = Math.abs(Math.sin(Math.atan2(z, x) * 4)) * r * r;
    p.setXYZ(i, x * (1 - 0.07 * dip), y + 0.028 * dip, z * (1 - 0.07 * dip));
  }
  dome.computeVertexNormals();
  const pick = (i: number): [number, number, number, number] => [...hex(colors[i]!), 0];
  const cloths = createSolids(stage, {geometry: dome, count: colors.length, color: [1, 1, 1], roughness: 0.6, thin: true, through: [0.25, 0.22, 0.2], pick, surface: 'albedo = vPick.rgb*(1. - .3*smoothstep(.1, .0, abs(sin(atan(vLocal.z, vLocal.x)*4.))));'});
  const hook = new three.CatmullRomCurve3([[0, long + 0.05, 0], [0, long, 0], [0, 0, 0], [0, -0.09, 0], [0, -0.13, 0.02], [0, -0.135, 0.05], [0, -0.11, 0.07]].map(q => new three.Vector3(...(q as V3))));
  const poles = createSolids(stage, {geometry: new three.TubeGeometry(hook, 60, 0.0075, 10), count: colors.length, color: hex('#4a3324'), roughness: 0.5});
  const [up, way, turn, at] = [new three.Vector3(0, 1, 0), new three.Vector3(), new three.Quaternion(), new three.Vector3()];
  const spin = new three.Euler();
  return {
    solids: [cloths, poles],
    /** hand 是手里那一点，ahead 是人朝哪（度），lift 从 0 拎着到 1 举正，lean 是往前斜多少 */
    place(i: number, hand: V3, ahead: number, lift: number, open: number, lean = 0) {
      const a = (ahead * Math.PI) / 180, tip = mix(2.25, lean, ease(0, 1, lift));
      turn.setFromUnitVectors(up, way.set(Math.sin(a) * Math.sin(tip), Math.cos(tip), Math.cos(a) * Math.sin(tip)));
      const {x, y, z} = spin.setFromQuaternion(turn, 'XYZ'), top = at.set(...hand).addScaledVector(way, long).toArray() as V3;
      const wide = mix(0.09, 1, open);
      cloths.place(i, top, [wide, mix(2.7, 1, ease(0, 0.8, open)), wide], [x, y, z]);
      poles.place(i, hand, [1, 1, 1], [x, y, z]);
      return top;
    },
    commit() { cloths.commit(); poles.commit(); },
    dispose() { cloths.dispose(); poles.dispose(); },
  };
}
