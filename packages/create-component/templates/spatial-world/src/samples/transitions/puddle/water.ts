/**
 * 青石板上的一洼水。水面是一整张平的地面（零件自己会反光），石板一块块铺在上头，中间那几块往下陷，水就从缝里漫出来成了一洼：水边是石板自己的边，不用画。
 *
 *   const pool = createPool(stage);
 *   pool.update(t, open, full);    // open 是那圈光走到多远（米），圈里照出来的是另一条街；full 是镜头快贴上去时水漫满整个画面
 */
import {hex, seededRandom, type V3} from '../../../stage/maths';
import {createFloor} from '../../../stage/floor';
import {createSolids, type Solids} from '../../../stage/solids';
import type {Stage} from '../../../stage/types';

/** 水洼多大（米） */
export const POOL = {wide: 1.4, high: 1.42};

/** 离水边多远：里面是负的。一个歪歪扭扭的椭圆 */
const EDGE = /* glsl */ `float shore(vec2 p){ float a = atan(p.y, p.x); return length(p/vec2(${(POOL.wide / 2).toFixed(3)}, ${(POOL.high / 2).toFixed(3)})) - 1. + .09*sin(a*2. + .7) + .08*sin(a*3. - 1.1) + .05*sin(a*5. + .4) + .03*sin(a*9. + 2.); }`;

/** drops 是水滴落在哪、第几秒；span 是那扇门的宽和高，最后一下水就漫到这么大 */
export function createPool(stage: Stage, drops: {at: [number, number]; t: number}[], span: {wide: number; high: number}) {
  const {three} = stage, random = seededRandom(stage.seed + 3);
  // ---- 水：整片地都是它，石板盖住了大半，只在缝里和洼里看得见
  const uOpen = {value: 0}, uFull = {value: 0}, uFrom = {value: new three.Vector2()};
  const water = createFloor(stage, {color: hex('#1c211f'), wet: 1, rough: 0.02, uniforms: {uOpen, uFrom}, surface: /* glsl */ `{
    albedo *= .5; vec2 q = vec2(0.); wet = 1.; rough = .015;
    // 贴着看也是一面镜子：现在的天和屋檐，灰蒙蒙的
    vec2 o = p - uFrom; float r = length(o) + 1e-4, ahead = r - uOpen;                                            // 水圈跑在前头，灰的倒影也跟着晃
    vec2 ring = o/r*sin(ahead*95.)*exp(-max(ahead, 0.)*16.)*step(0., ahead)*step(.001, uOpen)*exp(-uOpen*1.1)*.02;
    glow = mirrorAt(vMirror, (texture2D(uNoise, p*.8 + uTime*.02).rg - .5)*.006 + vec2(ring.x, -ring.y))*(.52 - .3*max(view.y, 0.));
  }`, declare: 'uniform float uOpen; uniform vec2 uFrom; vec3 mirrorAt(vec4 at, vec2 off){ return min(texture2D(uMirrorMap, clamp(at.xy/at.w + off, .002, .998)).rgb, vec3(6.)); }'});

  // ---- 石板：横着错缝铺。顶面鼓一点、边是磨圆的，洼里那几块陷下去两厘米
  const slabs: {at: V3; size: V3; turn: number}[] = [];
  let z = 6.4;
  for (let row = 0; z > -14; row += 1) {
    const deep = 0.36 + random() * 0.12;
    for (let x = -3.1 + (row % 2) * -0.42; x < 3; ) {
      const wide = 0.62 + random() * 0.5;
      slabs.push({at: [x + wide / 2, 0, z - deep / 2], size: [wide - 0.016, 1, deep - 0.016], turn: (random() - 0.5) * 0.012});
      x += wide;
    }
    z -= deep;
  }
  const close = slabs.filter(({at}) => at[2] > -2.6), away = slabs.filter(({at}) => at[2] <= -2.6);     // 远处的少分几格，看不出来
  const layer = (count: number, across: number, along: number) => createSolids(stage, {
    geometry: new three.BoxGeometry(1, 0.16, 1, across, 1, along).translate(0, -0.08, 0), count, color: hex('#5d6462'), roughness: 0.6, detail: 1,
    warp: /* glsl */ `${EDGE}
      float lay(vec2 q, vec2 size, vec3 pick, vec2 at){
        vec2 room = (.5 - abs(q))*size; float edge = min(room.x, room.y), round_ = .02;
        float worn = -.5*pow(max(0., 1. - edge/round_), 2.)*round_;                                              // 边是磨圆的
        float cup = .006*(1. - 4.*dot(q, q)) + (pick.x - .5)*.012*q.x + (pick.y - .5)*.014*q.y + (pick.z - .5)*.008;   // 踩凹了一点，每块高低不一样
        return worn - cup*.6 + mix(-.03, .013, smoothstep(-.42, .16, shore(at)));
      }
      void warp(inout vec3 p, inout vec3 n){
        vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz)); vec2 at = (instanceMatrix*vec4(p.x, 0., p.z, 1.)).xz;
        vec3 pick = fract(sin(instanceMatrix[3].xzx*vec3(12.99, 78.23, 37.7) + instanceMatrix[3].zxz*vec3(39.35, 11.1, 93.9))*437.58);   // 每块自己的脾气，照它在哪儿定
        float h = lay(p.xz, size, pick, at);
        if (p.y > -.01) {
          float e = .004; vec2 q = p.xz;
          float dx = lay(q + vec2(e/size.x, 0.), size, pick, at + vec2(e, 0.)) - lay(q - vec2(e/size.x, 0.), size, pick, at - vec2(e, 0.)), dz = lay(q + vec2(0., e/size.y), size, pick, at + vec2(0., e)) - lay(q - vec2(0., e/size.y), size, pick, at - vec2(0., e));
          n = vec3(-dx/(2.*e)*size.x, 1., -dz/(2.*e)*size.y);
        }
        p.y += h;
      }`,
    declare: EDGE,
    surface: /* glsl */ `{
      vec4 g = noiseOn(vWorld*.9 + vPick.xyz*5., n), f = noiseOn(vWorld*4.3 + vPick.zxy*3., n), big = noiseOn(vWorld*.22, n);
      float up_ = smoothstep(.5, .95, n.y), d = shore(vWorld.xz);
      albedo *= mix(vec3(.72, .78, .82), vec3(1.12, 1.03, .9), vPick.w)*(.5 + .55*g.r + .35*(f.b - .4));
      albedo *= 1. - .5*smoothstep(.55, .75, f.g)*smoothstep(.35, .7, g.g);                                        // 凿痕和坑
      n = ownBump(ownBump(n, 2.6, .007), 9., .0026);
      float moss = (1. - up_)*.9 + smoothstep(.6, .78, g.g*.6 + big.g*.5)*.7; albedo = mix(albedo, vec3(.05, .066, .02)*(.5 + 1.2*f.b), clamp(moss, 0., .85));
      // 湿：离水近的整块发黑发亮，别处是一片一片没干的水迹
      float damp = max(smoothstep(.75, .02, d), smoothstep(.36, .6, big.r*.6 + g.r*.5));
      albedo *= 1. - .5*damp; rough = mix(rough, .2 + .3*f.r, damp*up_);
    }`,
  });
  const paving = [layer(close.length, 26, 16), layer(away.length, 7, 5)] as const;
  for (const [i, list] of [close, away].entries()) { list.forEach(({at, size, turn}, k) => paving[i]!.place(k, at, size, [0, turn, 0])); paving[i]!.commit(); }

  // ---- 水洼那块面：露出另一条街的地方。一圈波纹走到哪，就露到哪
  const mirror = createSolids(stage, {
    geometry: new three.PlaneGeometry(span.wide * 1.04, span.high * 1.04).rotateX(-Math.PI / 2), color: hex('#0c0f10'), roughness: 0.03, door: true, uniforms: {uOpen, uFull, uFrom}, declare: `uniform float uOpen; uniform float uFull; uniform vec2 uFrom; ${EDGE}`,
    surface: /* glsl */ `{
      vec2 p = vWorld.xz; float r = length(p - uFrom) + .05*uOpen*sin(atan(p.y - uFrom.y, p.x - uFrom.x)*3. + 1.)/(1. + 4.*uOpen);
      if (shore(p) > .035 + uFull*uFull*4. || r > uOpen + .007) discard;                                                   // 石板盖得住的地方不用画
      float crest = exp(-pow((r - uOpen)/.006, 2.))*smoothstep(.01, -.1, shore(p))*smoothstep(1.3, .5, uOpen);
      door = smoothstep(uOpen + .004, uOpen - .01, r)*(1. - .4*crest)*mix(.86, 1., uFull);
      glow = vec3(1., .72, .42)*crest*.25 + vec3(.2, .235, .25)*(.6 + .8*texture2D(uNoise, p*.5 + uTime*.01).r); albedo *= .2;       // 面上还蒙着一层现在的天光，看得出是水不是洞
    }`,
  });

  // ---- 水滴：从檐上掉下来，砸出一个小坑、一圈水花、中间弹起来一根水柱
  const bead = createSolids(stage, {geometry: new three.SphereGeometry(1, 28, 20), count: 1 + drops.length * 13, color: hex('#9fb0b4'), roughness: 0.06, gloss: 1, detail: 0, surface: '{ float edge = 1. - abs(dot(n, normalize(cameraPosition - vWorld))); albedo = mix(vec3(.02, .025, .026), vec3(.5, .56, .58), pow(edge, 2.)); glow = vec3(.3, .34, .36)*smoothstep(.55, .95, n.y); }'});
  const fling = Array.from({length: 12}, () => [random(), random(), random()] as const);
  const hide: V3 = [0, -9, 0];
  // ---- 一片落叶漂在水上
  const blade = new three.PlaneGeometry(1, 1, 24, 16), leaf = blade.getAttribute('position');
  for (let i = 0; i < leaf.count; i += 1) {
    const u = leaf.getX(i) + 0.5, half = 0.2 * Math.sin(Math.PI * u ** 0.78) ** 0.8 * (1 + 0.06 * Math.abs(Math.sin(u * 34))), v = leaf.getY(i) * 2;
    leaf.setXYZ(i, u - 0.5, 0.05 * v * v + 0.09 * (u - 0.4) ** 2 + 0.012 * Math.sin(v * 9 - u * 14) * Math.abs(v), v * half);
  }
  blade.computeVertexNormals();
  const leaves = createSolids(stage, {geometry: blade, count: 3, thin: true, color: hex('#b98a2c'), roughness: 0.55, surface: '{ vec2 q = vLocal.xz; float vein = smoothstep(.012, .0, abs(q.y)) + .6*smoothstep(.08, .02, abs(fract((q.x - abs(q.y)*.8)*9.) - .5))*step(.01, abs(q.y)); vec4 g = ownNoise(2.); albedo *= (.6 + .7*g.r)*mix(vec3(1.), vec3(.55, .3, .14), smoothstep(.5, .72, g.g)); albedo = mix(albedo, vec3(.42, .27, .07), vein*.5); }'});

  return {
    water, solids: [...paving, mirror, bead, leaves] as Solids[], casters: [paving[0], leaves] as Solids[],
    update(t: number, {open, full, from}: {open: number; full: number; from: [number, number]}) {
      uOpen.value = open;
      uFull.value = full;
      uFrom.value.set(...from);
      mirror.mesh.visible = open > 0.001;
      mirror.place(0, [0, 0.0015 + 0.05 * full, 0]);      // 扑到跟前那一下，水漫过石板，整幅画面都是水
      mirror.commit();
      let n = 0;
      for (const {at: [x, z], t: hit} of drops) {
        const s = t - hit, fall = 4.9 * s * s;
        bead.place(n++, s < 0 && fall < 7 ? [x, fall + 0.02, z] : s > 0.1 && s < 0.52 ? [x, 0.16 * Math.sin((Math.PI * (s - 0.1)) / 0.42), z] : hide, s < 0 ? [0.0105, 0.0125, 0.0105] : [0.009, 0.013, 0.009]);
        for (const [a, b, c] of fling) {
          const up = 0.75 + b * 0.75, out = 0.22 + c * 0.35, y = up * s - 4.9 * s * s, way = a * Math.PI * 2;
          bead.place(n++, s > 0 && y > 0 ? [x + Math.cos(way) * out * s, y, z + Math.sin(way) * out * s] : hide, [0.0035 + 0.003 * c, 0.0045 + 0.003 * c, 0.0035 + 0.003 * c]);
        }
      }
      bead.place(n, hide);
      bead.commit();
      [[-0.52, 0.3, 0.13, 0.6], [0.66, -0.33, 0.1, 2.4], [1.24, 0.75, 0.12, 4]].forEach(([x, z, size, turn], i) => {
        const afloat = i < 2 ? 1 : 0, ride = drops.reduce((sum, {at, t: hit}) => { const s = t - hit - Math.hypot(x! - at[0], z! - at[1]) / 0.42; return s > 0 ? sum + Math.sin(s * 13) * Math.exp(-s * 2.2) : sum; }, 0) * afloat;
        leaves.place(i, [x! + afloat * 0.012 * t, afloat ? 0.004 + 0.003 * ride : 0.022, z! + afloat * 0.006 * Math.sin(t)], [size!, size!, size!], [0.05 * ride, turn! + afloat * 0.05 * t, 0.06 * ride]);
      });
      leaves.commit();
    },
    dispose() { for (const one of [water, ...paving, mirror, bead, leaves]) one.dispose(); },
  };
}
