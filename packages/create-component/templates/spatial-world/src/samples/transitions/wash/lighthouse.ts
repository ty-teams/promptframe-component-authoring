/**
 * 礁石上的灯塔：白塔红箍、一间守塔人的小屋，塔顶的灯会转。一个单位一米，礁石中间在原点，海面 y = 0。
 *
 *   const tower = createLighthouse(stage);      objects: tower.objects      tower.solids 交给 createShadow
 *   tower.shine(angle, power, hour);            灯朝哪边（0 朝 +z，往 +x 转），多亮；hour 是窗里的灯开几成
 *   beamAt(angle, power)                        这束光照在海面、礁石上的那一份，放进 lampsAt
 */
import type * as THREE from 'three';
import {clamp01, ease, hex, mix, seededRandom, type V3} from '../../../stage/maths';
import {createSolids} from '../../../stage/solids';
import type {Lamp, Stage} from '../../../stage/types';
import {createWorkshop, skins} from '../../../stage/workshop';

/** 塔脚多高，灯在哪 */
const FOOT = 7.4;
export const LAMP: V3 = [0, FOOT + 21.4, 0];
const WARM: V3 = [1, 0.8, 0.5];
export const beamAt = (angle: number, power: number): Lamp => ({at: LAMP, aim: [LAMP[0] + Math.sin(angle) * 60, LAMP[1] - 21, LAMP[2] + Math.cos(angle) * 60], color: WARM, power: power * 9000, size: 1.6, beam: 17});

/** 礁石：一层层斜着的岩板，海水啃出来的边 */
function createRock(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 311), table = Array.from({length: 4096}, random);
  const spot = (x: number, y: number) => table[((x & 63) << 6) | (y & 63)]!;
  const noise = (x: number, y: number) => { const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [x - i, y - j].map(f => f * f * (3 - 2 * f)) as [number, number]; return mix(mix(spot(i, j), spot(i + 1, j), u), mix(spot(i, j + 1), spot(i + 1, j + 1), u), v); };
  const rough = (x: number, y: number) => noise(x, y) * 0.5 + noise(x * 2.1 + 9, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3 + 5) * 0.15 + noise(x * 9, y * 9) * 0.08;
  const heightAt = (x: number, z: number) => {
    const wide = 25 * (0.72 + 0.56 * rough(x * 0.05 + 20, z * 0.05 + 7)), r = Math.hypot(x * 0.82, z * 1.1), body = FOOT + 0.4 - 15 * clamp01((r - 7) / (wide - 7)) ** 1.35, crag = 7 * (rough(x * 0.13, z * 0.13) - 0.5) * ease(6, 13, r);
    const lean = 0.17 * x + 0.1 * z, raw = body + crag + lean * 0.4, step = 1.5, k = (raw - lean) / step + 0.5 * noise(x * 0.09, z * 0.09), whole = Math.floor(k), part = k - whole;   // 岩层是斜的，沿着层断成台阶
    const broken = (whole + part ** 5 - 0.5 * noise(x * 0.09, z * 0.09)) * step + lean + 0.5 * (rough(x * 0.7, z * 0.7) - 0.5);
    return mix(broken, FOOT, 1 - ease(6.2, 8.5, r));
  };
  const land = new three.PlaneGeometry(84, 84, 340, 340).rotateX(-Math.PI / 2), at = land.attributes.position!;
  for (let i = 0; i < at.count; i += 1) at.setY(i, Math.max(-7, heightAt(at.getX(i), at.getZ(i))));
  land.computeVertexNormals();
  return createSolids(stage, {
    geometry: land, color: hex('#6b6257'), roughness: 0.9,
    surface: /* glsl */ `{
      vec4 g = noiseOn(vWorld*.07, n), h = noiseOn(vWorld*.31, n), s = noiseOn(vWorld*1.4, n); float layer = vWorld.y - .17*vWorld.x - .1*vWorld.z;
      albedo *= .45 + .5*g.g + .5*h.b; albedo = mix(albedo, albedo*vec3(1.25, 1.08, .86), smoothstep(.45, .7, h.r));
      albedo *= .8 + .35*texture2D(uNoise, vec2(layer*.23, .3 + .01*vWorld.x)).r;                                                       // 一层深一层浅
      albedo = mix(albedo, vec3(.12, .13, .055)*(.6 + .8*s.g), .7*smoothstep(.93, .99, n.y)*smoothstep(5., 6.8, vWorld.y)*smoothstep(.35, .6, h.g));   // 高处平的地方长了草
      float wet = smoothstep(4.6, 1.2, vWorld.y + 2.4*(h.g - .5)); albedo *= 1. - .62*wet; rough = mix(rough, .28, wet);
      albedo = mix(albedo, vec3(.035, .045, .02), .7*smoothstep(1.9, .6, vWorld.y + 1.2*(s.r - .5)));                                       // 水线上一圈海草
      n = bumped(bumped(n, vWorld*.31, .5), vWorld*1.4, .07);
    }`,
  });
}

export function createLighthouse(stage: Stage) {
  const {three} = stage, rock = createRock(stage), shop = createWorkshop(stage, {size: 9});
  rock.place(0, [0, 0, 0]);
  rock.commit();
  const white = skins.plain(hex('#ded8ca'), 0.62), red = skins.plain(hex('#a3271b'), 0.5), stone = skins.plain(hex('#8a8172'), 0.85), dark = skins.paint(hex('#23282b')), slate = skins.plain(hex('#3c4147'), 0.7), y = FOOT;
  // ---- 塔：下宽上窄，两道红箍，挑出来的一圈走廊
  const wide = (h: number) => 2.15 + 1.25 * (1 - clamp01(h / 18)) ** 1.5;
  shop.turned([[4.3, -1], [4.3, 0.5], [3.9, 0.6]], stone, {at: [0, y, 0]});
  const bands = [0.4, 4.6, 8.4, 12.2, 15.6, 18];
  for (let i = 0; i < 5; i += 1) { const [a, b] = [bands[i]!, bands[i + 1]!]; shop.turned([[wide(a), a], [wide(mix(a, b, 0.33)), mix(a, b, 0.33)], [wide(mix(a, b, 0.66)), mix(a, b, 0.66)], [wide(b), b]], i % 2 ? red : white, {at: [0, y, 0]}); }
  shop.turned([[2.15, 18], [2.9, 18.7], [3.2, 18.75], [3.2, 19], [1.7, 19.02], [1.7, 19.8]], dark, {at: [0, y, 0]});
  for (let i = 0; i < 18; i += 1) { const a = (i / 18) * Math.PI * 2, p: V3 = [Math.sin(a) * 3.08, y + 19, Math.cos(a) * 3.08]; shop.tube([p, [p[0], p[1] + 1.05, p[2]]], 0.035, dark); }
  for (const h of [19.55, 20.05]) shop.tube(Array.from({length: 49}, (_, i): V3 => [Math.sin((i / 48) * Math.PI * 2) * 3.08, y + h, Math.cos((i / 48) * Math.PI * 2) * 3.08]), 0.035, dark);
  // ---- 灯室：八根窗棂，红顶，顶上一个球一根针
  for (let i = 0; i < 8; i += 1) { const a = ((i + 0.5) / 8) * Math.PI * 2; shop.tube([[Math.sin(a) * 1.58, y + 19.8, Math.cos(a) * 1.58], [Math.sin(a) * 1.58, y + 23, Math.cos(a) * 1.58]], 0.055, dark); }
  shop.turned([[1.62, 22.9], [1.95, 23], [1.95, 23.12], [1.5, 23.8], [0.8, 24.45], [0.28, 24.7], [0.28, 25], [0.05, 25.1], [0.03, 26.8]], red, {at: [0, y, 0]});
  // ---- 塔门和小屋。人字顶，一根烟囱
  shop.box([1.3, 2.3, 0.5], red, {at: [0.7, y + 1.7, 3.1], turn: [0, 0.22, 0]});
  const home: V3 = [6.6, y, 1.6], [w, h, d] = [5.2, 2.7, 3.8];
  shop.box([w, h, d], white, {at: [home[0], y + h / 2, home[2]], round: 0.05});
  const roof = new three.ExtrudeGeometry(new three.Shape().moveTo(-d / 2 - 0.35, 0).lineTo(d / 2 + 0.35, 0).lineTo(0, 2).lineTo(-d / 2 - 0.35, 0), {depth: w + 0.6, bevelEnabled: false}).rotateY(Math.PI / 2);
  shop.add(roof, slate, {at: [home[0] - (w + 0.6) / 2, y + h - 0.02, home[2]]});
  shop.box([0.7, 1.9, 0.7], stone, {at: [home[0] + 1.6, y + h + 1.6, home[2] - 0.5]});
  shop.box([0.95, 2, 0.12], dark, {at: [home[0] + 1.4, y + 1, home[2] + d / 2 + 0.02]});
  const body = shop.build({wear: 0, grime: 0.35, dust: 0});
  body.place(0, [0, 0, 0]);
  body.commit();

  // ---- 会亮的：窗户和灯芯
  const lit = {uLit: {value: 0}, uFlame: {value: 0}, uTurn: {value: new three.Vector3()}}, panes: [V3, V3, number][] = [[[home[0] - 1.3, y + 1.55, home[2] + d / 2 + 0.03], [0.9, 0.95, 0.06], 0], [[home[0] + 0.1, y + 1.55, home[2] + d / 2 + 0.03], [0.9, 0.95, 0.06], 0]];
  for (const [high, turn] of [[6.3, 0.35], [10.4, 0.1], [14, 0.3]] as const) { const r = wide(high) + 0.02; panes.push([[Math.sin(turn) * r, y + high, Math.cos(turn) * r], [0.42, 0.85, 0.14], turn]); }
  const glass = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: panes.length, color: [0.03, 0.04, 0.05], roughness: 0.15, uniforms: lit, declare: 'uniform float uLit;', surface: 'albedo *= 1. - .8*step(.44, max(abs(vLocal.x), abs(vLocal.y))); glow += vec3(1., .55, .2)*uLit*(.6 + .6*vPick.x)*(1. - smoothstep(.36, .44, max(abs(vLocal.x), abs(vLocal.y))))*step(.03, abs(vLocal.x));'});
  panes.forEach(([at, size, turn], i) => glass.place(i, at, size, [0, turn, 0]));
  glass.commit();
  const flame = createSolids(stage, {geometry: new three.CylinderGeometry(0.85, 0.85, 2.3, 32, 1), color: [0.2, 0.21, 0.2], roughness: 0.1, uniforms: lit, declare: 'uniform float uFlame; uniform vec3 uTurn;', surface: 'float to = max(dot(normalize(cameraPosition.xz - vWorld.xz), uTurn.xz), 0.); glow += vec3(1., .8, .5)*uFlame*(3. + 60.*pow(to, 90.))*(.55 + .45*cos(vLocal.y*24.));'});
  flame.place(0, LAMP);
  flame.commit();

  // ---- 那束光：一条始终侧对着镜头的窄带，越远越宽、越淡。正对着镜头时，灯那里炸开一团
  const beam = {...stage.air.uniforms, uFrom: {value: new three.Vector3(...LAMP)}, uWay: {value: new three.Vector3()}, uBright: {value: 0}, uNoise: {value: stage.noise}};
  const shaft = new three.ShaderMaterial({
    uniforms: beam, transparent: true, depthWrite: false, side: three.DoubleSide, blending: three.AdditiveBlending,
    vertexShader: `uniform vec3 uFrom; uniform vec3 uWay; varying vec2 vAt; varying vec3 vSpot; varying float vFace;
      void main(){ vAt = vec2(position.x + .5, position.y); vec3 p = uFrom + uWay*vAt.x*230., to = normalize(cameraPosition - uFrom); vFace = dot(to, uWay);
        p += normalize(cross(uWay, p - cameraPosition))*vAt.y*(1.2 + 26.*vAt.x); vSpot = p; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`,
    fragmentShader: `uniform float uBright; uniform float uTime; uniform sampler2D uNoise; varying vec2 vAt; varying vec3 vSpot; varying float vFace;
      void main(){ float mist = .55 + .9*texture2D(uNoise, vSpot.xy*.012 + uTime*vec2(.03, .01)).r*texture2D(uNoise, vSpot.zy*.03 - uTime*vec2(.05, 0.)).g*2.;
        gl_FragColor = vec4(vec3(1., .82, .56)*uBright*mist*exp(-vAt.y*vAt.y*5.)*(1. - smoothstep(.85, 1., abs(vAt.y)))*pow(max(1. - vAt.x, 0.), 2.)/(.05 + vAt.x*1.6)*(1. + 2.*pow(max(vFace, 0.), 8.)), 1.); }`,
  });
  const ray = new three.Mesh(new three.PlaneGeometry(1, 2, 60, 1), shaft);
  ray.frustumCulled = false;
  ray.renderOrder = 5;
  const solids = [rock, body, glass, flame];
  return {
    solids: [rock, body], objects: [...solids.map(one => one.mesh), ray] as THREE.Object3D[],
    shine(angle: number, power: number, home = 1) {
      const {aim} = beamAt(angle, 1), way = aim!.map((v, i) => v - LAMP[i]!) as V3;
      beam.uWay.value.set(way[0], way[1] * 0.35, way[2]).normalize();   // 看得见的那道光放平一点，照在水上的那份往下压
      beam.uBright.value = 0.16 * power;
      ray.visible = power > 0;
      lit.uTurn.value.set(Math.sin(angle), 0, Math.cos(angle));
      lit.uFlame.value = power;
      lit.uLit.value = home;
    },
    dispose() { for (const one of [...solids, shaft, ray.geometry]) one.dispose(); },
  };
}
