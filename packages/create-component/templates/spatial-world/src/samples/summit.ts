/**
 * 白汽断了：热气球从云里升出来，远处山顶一直冒着的白汽忽然断掉；静了一会儿，山顶炸开。
 * 先看见光，再看见云海上一圈浪推过来，浪到跟前才听见响，气球被推歪。`stage/billow.ts` 怎么用，看下面的 `weather`。
 *
 * 一件事推着一件事：白汽是平常，断掉是预兆，火球是结果，那一圈浪把远处的事带到眼前。
 * 换成别的：烟囱、喷泉、锅炉都行，改 `weather` 里的几张表；谁在看，改气球。两地隔多远决定声音晚多久，改 reach 那一段前面的时长。
 */
import {createBillow, type Billow} from '../stage/billow';
import {cinema, studio} from '../stage/cinema';
import {add, clamp01, curve, ease, hex, mix, type V3} from '../stage/maths';
import {createPoints} from '../stage/points';
import {createShadow, createSolids} from '../stage/solids';
import {createSky} from '../stage/sky';
import {createRig, sunAt, type Timeline} from '../stage/timeline';
import type {Light, Path, World} from '../stage/types';

/** 一个单位约十米。山顶火口在哪，火口多宽，山有多高 */
const PEAK: V3 = [27, 74, -250];
const [CRATER, TALL] = [9, 126];
const HOME: V3 = [-1, 30, 0];

type Summit = Path & {balloon(t: number): {at: V3; lean: number; burn: number}; weather(t: number): Billow; blow: number};

function createPath(timeline: Timeline): Summit {
  const {when} = timeline;
  const [hush, blow, reach] = [when('hush', 0), when('blow', 0), when('reach', 0)];
  const height = curve([0, when('climb', 0.75), when('steam', 0.55), blow, timeline.total], [-31, -13, -1, 0.2, 1.6]);
  const push = (t: number) => (t < reach ? 0 : Math.exp(-(t - reach) * 0.9) * Math.sin((t - reach) * 3.4));
  const balloon = (t: number) => ({
    at: add(HOME, [-1.1 * (t < reach ? 0 : 1 - Math.exp(-(t - reach) * 1.6)), height(t) + 0.35 * push(t), 1.5 * (t < reach ? 0 : 1 - Math.exp(-(t - reach) * 2.2))]),
    lean: 0.42 * push(t),
    // 点火升高：在云里烧两把，最后再烧一把
    burn: Math.max(ease(0.5, 0.62, t) * (1 - ease(1.35, 1.6, t)), ease(2.3, 2.4, t) * (1 - ease(2.9, 3.1, t)), ease(reach + 1.7, reach + 1.8, t)),
  });
  // 出云以后绕着气球慢慢转半圈：先挡着山，再把山整个让出来
  const rig = createRig(timeline, [
    {beat: 'climb', at: 0, eye: [-2.4, -0.9, 6.9], look: [-1.1, -1.3, 0], fov: 42},
    {beat: 'climb', at: 0.75, eye: [-1.8, 17.6, 8.2], look: [-0.9, 17.4, 0], fov: 42},
    {beat: 'steam', at: 0.55, eye: [-0.5, 30.4, 10.8], look: [-0.5, 31, 0], fov: 43},
    {beat: 'hush', at: 0.1, eye: [0.7, 31, 11.4], look: [0.25, 31.9, 0], fov: 42},
    {beat: 'blow', at: 0, eye: [1.4, 31.1, 10.8], look: [0.75, 31.95, 0], fov: 40},     // 静下来的时候慢慢凑近
    {beat: 'blow', at: 0.3, eye: [1.6, 31.2, 11.6], look: [0.9, 33.2, 0], fov: 52},      // 炸开，往外让一步
    {beat: 'reach', at: 0, eye: [1.7, 31.4, 12.4], look: [0.9, 33.4, 0], fov: 54},
    {beat: 'reach', at: 1, eye: [1.4, 32.2, 14.4], look: [0.2, 35.6, 0], fov: 58},
  ]);
  const tall = timeline.story.frame === 'portrait';   // 竖屏窄，视角放宽，气球和山才都在画面里
  return {
    timeline, balloon, blow, lightAt: () => light, subjectAt: t => balloon(t).at,
    cameraAt(t) {
      const {eye, look, fov} = rig(t);
      const much = t < reach ? 0 : 0.34 * Math.exp(-(t - reach) * 1.5) * ease(0, 0.12, t - reach);
      const shake: V3 = [much * Math.sin(t * 23), much * Math.sin(t * 29 + 1), 0];
      return {eye: add(eye, shake), look: add(look, [shake[0] * 1.6, shake[1] * 1.6, 0]), up: [0.12 * much * Math.sin(t * 17), 1, 0], fov: tall ? fov * 1.36 : fov, near: 0.1, far: 3000};
    },
    weather: t => ({
      wind: [-7, 0, -1.5],
      layer: {
        bottom: -20, top: 8, cover: 0.86, puff: 12, shift: [480, 90],
        hole: {at: add(balloon(t).at, [1.2, -0.6, 4]), radius: mix(4.2, 7, ease(1, 3, t))},
        // 炸开以后，云海上一圈浪往外推，越近越高，reach 时正好漫到吊篮底下；过去以后云慢慢合拢
        ring: t > blow ? {at: PEAK, radius: ((t - blow) / (reach + 0.15 - blow)) ** 0.9 * 252, height: mix(13, 40, ease(blow + 1, reach, t)) * ease(0, 0.5, t - blow) * (1 - 0.7 * ease(reach + 0.3, reach + 2.6, t))} : undefined,
      },
      plumes: [
        {from: PEAK, since: -30, until: hush, width: 4, rise: 17, spread: 0.3, tint: [0.9, 0.9, 0.92], fade: 22 / (1 + 1.1 * Math.max(0, t - blow))},   // 平常的白汽，断在 hush；一炸就被冲散
        {from: PEAK, since: blow + 0.15, width: 16, tint: [0.055, 0.05, 0.046], fire: 40},                       // 炸开以后的黑烟
      ],
      bursts: [{at: PEAK, when: blow, size: 64, burn: 1.8}],
    }),
  };
}

const light: Light = {sun: sunAt(17, 62), sunColor: [4.6, 3.1, 1.85], zenith: [0.07, 0.15, 0.33], horizon: [0.5, 0.42, 0.4], glow: [0.75, 0.42, 0.2], fog: 0};
const air = {haze: 0.0009, veil: 0.5, disc: 1, stars: 0};

export const world: World<Summit> = {
  story: {
    title: '白汽断了', description: '热气球升出云海，远处山顶的白汽忽然断掉。先看见光，过了一会儿，声音才到。',
    beats: [{id: 'climb', seconds: 3.3, label: '从云里升出来'}, {id: 'steam', seconds: 2.2, label: '远处的山冒着白汽'}, {id: 'hush', seconds: 1.7, label: '白汽断了'}, {id: 'blow', seconds: 2.7, label: '山顶炸开，没有声音'}, {id: 'reach', seconds: 3.5, label: '浪和响声一起到'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['climb', 0], kind: 'field'}],
      layers: [
        {kind: 'wind', from: ['climb', 0], to: ['hush', 0.1], gain: 0.5, follow: 0.4}, {kind: 'air', from: ['climb', 0], to: ['reach', 1], gain: 0.7},
        {kind: 'rumble', from: ['reach', 0], to: ['reach', 1], gain: 1}, {kind: 'wind', from: ['reach', 0], to: ['reach', 1], gain: 0.8},
      ],
      hits: [
        {kind: 'whoosh', at: ['climb', 0.16], gain: 0.4}, {kind: 'whoosh', at: ['climb', 0.7], gain: 0.4},
        {kind: 'thud', at: ['reach', 0], gain: 1}, {kind: 'drum', at: ['reach', 0.005], gain: 1}, {kind: 'drum', at: ['reach', 0.12], gain: 0.5}, {kind: 'whoosh', at: ['reach', 0.5], gain: 0.4},
      ],
      sprinkles: [{kind: 'ticks', from: ['climb', 0], to: ['blow', 0], perSecond: 2, gain: 0.25}],
      pads: [{from: ['climb', 0.5], to: ['hush', 0], notes: [146.8, 220, 293.7], gain: 0.55}, {from: ['reach', 0.15], to: ['reach', 1], notes: [73.4, 110, 146.8], gain: 0.7}],
    },
  },
  air, createPath,
  look: cinema<Summit>({
    grade: (t, path) => ({...studio, exposure: 0.92, contrast: 1.1, vignette: 0.26, bloomFrom: 1.6, bloom: 0.26 + 0.2 * (t > path.blow ? Math.exp(-(t - path.blow) * 3) : 0), saturation: 1.06, shutter: 0.35}),
    air,
    extras: stage => ({volume: createBillow<Summit>(stage, (path, t) => path.weather(t), {plumes: 2, bursts: 1})}),
  }),
  build(stage) {
    const {three} = stage;
    const sky = createSky(three, stage.noise, stage.air);

    // ---- 山：一圈圈往外铺的格子，沟从山顶往下越分越宽，火口凹进去
    const [around, down] = [360, 120];
    const spots: number[] = [];
    const faces: number[] = [];
    for (let j = 0; j <= down; j += 1) {
      const r = 150 * (j / down) ** 1.6;
      for (let i = 0; i <= around; i += 1) {
        const a = (i / around) * Math.PI * 2;
        const gully = Math.abs(Math.sin(a * 7 + 1.3 * Math.sin(a * 3 + r * 0.02))) * 0.6 + Math.abs(Math.sin(a * 19 + 0.7 * Math.sin(r * 0.06))) * 0.3 + 0.12 * Math.sin(a * 41 + r * 0.21);
        const rim = CRATER * (1 + 0.16 * Math.sin(a * 2 + 1) + 0.08 * Math.sin(a * 5));
        const slope = TALL * (1 - clamp01((r - rim) / 150)) ** 1.9 - TALL;
        const inside = r < rim ? -7 * (1 - (r / rim) ** 2) + 1.6 * Math.sin(a * 2 + 1) : 1.6 * Math.sin(a * 2 + 1) * Math.exp(-(r - rim) / 6);
        spots.push(Math.cos(a) * r, slope + inside - gully * 7 * ease(rim, rim + 40, r), Math.sin(a) * r);
        if (i < around && j < down) { const k = j * (around + 1) + i; faces.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1); }
      }
    }
    const cone = new three.BufferGeometry();
    cone.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
    cone.setIndex(faces);
    cone.computeVertexNormals();
    const glare = {uGlare: {value: 0}};
    const mountain = createSolids(stage, {
      geometry: cone, color: hex('#4a403b'), roughness: 0.92, uniforms: glare, declare: 'uniform float uGlare;',
      surface: /* glsl */ `{
        vec4 g = noiseOn(vWorld*.021, n), s = noiseOn(vWorld*.09, n);
        albedo *= .6 + .8*g.g; albedo = mix(albedo, vec3(.2, .085, .05), smoothstep(-16., 0., vLocal.y + 14.*(g.r - .5))*.75);   // 火口边上烧红的土
        float snow = smoothstep(.42, .62, n.y*.75 + (g.r - .5)*1.1 + (s.g - .5)*.5)*smoothstep(-2., -12., vLocal.y)*smoothstep(-70., -40., vLocal.y);
        albedo = mix(albedo, vec3(.72, .77, .85), snow); rough = mix(rough, .6, snow);
        n = bumped(bumped(n, vWorld*.021, 2.6), vWorld*.09, .5);
        glow += albedo*vec3(9., 2.7, .5)*uGlare*exp(-dot(vLocal.xz, vLocal.xz)/900.)*(.3 + .7*max(n.y, 0.));
      }`,
    });
    mountain.place(0, PEAK);
    mountain.commit();

    // ---- 气球：伞面一瓣一瓣鼓出来，吊篮，四根绳，两个人，一把火
    const outline = [[0.001, 1.22], [0.22, 1.2], [0.5, 1.1], [0.78, 0.9], [0.96, 0.6], [1.02, 0.28], [0.98, -0.02], [0.86, -0.34], [0.66, -0.68], [0.44, -1], [0.27, -1.24], [0.24, -1.3]].map(p => new three.Vector2(p[0], p[1]));
    const cloth = new three.LatheGeometry(new three.SplineCurve(outline).getPoints(64), 192);
    const place = cloth.attributes.position!;
    for (let i = 0; i < place.count; i += 1) {
      const [x, y, z] = [place.getX(i), place.getY(i), place.getZ(i)];
      const puffed = 1 + 0.03 * Math.abs(Math.sin(Math.atan2(z, x) * 8)) * ease(-1.3, -0.4, y);
      place.setXYZ(i, x * puffed, y, z * puffed);
    }
    cloth.computeVertexNormals();
    const fire = {uBurn: {value: 0}};
    const envelope = createSolids(stage, {
      geometry: cloth, color: hex('#c8371f'), roughness: 0.6, thin: true, through: hex('#b8361a'), deep: 0.3, uniforms: fire, declare: 'uniform float uBurn;',
      surface: /* glsl */ `{
        float gore = floor(atan(vLocal.z, vLocal.x)/6.28318*16. + .5), pale = step(.5, fract(gore*.5));
        vec3 cream = vec3(.82, .68, .46);
        albedo = mix(albedo, cream, pale*step(-.62, vLocal.y)); albedo = mix(albedo, vec3(.03, .07, .13), smoothstep(.02, .0, abs(vLocal.y - .28) - .1));
        albedo *= .9 + .2*noiseOn(vLocal*1.3, n).g;
        glow += albedo*vec3(2.4, 1.25, .45)*uBurn*(.25 + 1.6*exp(-(vLocal.y + 1.3)*1.5));   // 点火时整个伞从里面亮起来
      }`,
    });
    const wicker = createSolids(stage, {
      geometry: new three.CylinderGeometry(0.17, 0.145, 0.2, 40, 6), color: hex('#7a4d28'), roughness: 0.8,
      surface: 'albedo *= .55 + .6*step(.5, fract(atan(vLocal.z, vLocal.x)*9. + floor(vLocal.y*46.)*.5))*fadeDetail(vec2(vLocal.y*46.)) + .2; if (abs(n.y) < .5 && vLocal.y > .075) albedo = vec3(.14, .06, .03);',
    });
    const ropes = createSolids(stage, {geometry: new three.CylinderGeometry(0.006, 0.006, 1, 8), count: 6, color: hex('#2a211a'), roughness: 0.8});
    const people = createSolids(stage, {
      geometry: new three.CapsuleGeometry(0.036, 0.11, 8, 20), count: 2, color: hex('#29455c'), roughness: 0.85, pick: i => [i, 0, 0, 0],
      surface: 'albedo = mix(albedo, vec3(.62, .42, .12), vPick.x); if (vLocal.y > .045) albedo = vLocal.y > .072 ? vec3(.05, .035, .03) : vec3(.5, .3, .2);',
    });
    const flame = createSolids(stage, {geometry: new three.SphereGeometry(0.045, 20, 20).scale(1, 3.4, 1), color: [0, 0, 0], surface: 'glow += mix(vec3(9., 3.4, .6), vec3(2., 3.4, 9.), smoothstep(.0, -.13, vLocal.y));'});
    // 炸出来的火星，落得比烟快
    const sparks = createPoints(stage, {count: 90, color: [5, 1.5, 0.3], size: 0.7, drift: 6, stagger: 0.25, place: (_, random) => {
      const [a, far] = [random() * Math.PI * 2, 25 + 65 * random()];
      return {from: add(PEAK, [0, 6, 0]), to: add(PEAK, [Math.cos(a) * far, 62 * random() - 14, Math.sin(a) * far])};
    }});
    const gear = [envelope, wicker, ropes, people];
    const shadow = createShadow(stage, gear, {center: [0, 0, 0], reach: 2.6, size: 1536, soft: 0.03});
    shadow.cover(...gear);

    const parts = [mountain, ...gear, flame];
    return {
      objects: [sky.mesh, shadow.mesh, ...parts.map(one => one.mesh)],
      front: [sparks.points],
      update(path, t, high) {
        const {at, lean, burn} = path.balloon(t);
        const [c, s] = [Math.cos(lean), Math.sin(lean)];
        /** 吊在伞下面的东西晃得比伞多一点 */
        const hang = (x: number, y: number, z: number): V3 => add(at, [x * c - y * s, x * s + y * c, z]);
        envelope.place(0, at, [1, 1, 1], [0, 0.4, lean]);
        wicker.place(0, hang(0, -1.78, 0), [1, 1, 1], [0, 0.3, lean]);
        for (let i = 0; i < 6; i += 1) {
          const a = (i / 6) * Math.PI * 2 + 0.3;
          ropes.place(i, hang(Math.cos(a) * 0.19, -1.49, Math.sin(a) * 0.19), [1, 0.42, 1], [0.11 * Math.sin(a), 0, lean - 0.11 * Math.cos(a)]);
        }
        people.place(0, hang(-0.06, -1.65, 0.03), [1, 1, 1], [0, 0, lean]);
        people.place(1, hang(0.07, -1.67, -0.02), [0.9, 0.9, 0.9], [0, 0, lean]);
        const lit = burn * (0.86 + 0.14 * Math.sin(t * 61));
        flame.place(0, hang(0, -1.4 + 0.05 * lit, 0), [lit + 1e-3, lit + 1e-3, lit + 1e-3], [0, 0, lean]);
        const since = t - path.blow;
        sparks.update({travel: 1 - Math.exp(-Math.max(0, since) * 1.1), alpha: since > 0 ? 1 - ease(1, 3, since) : 0, height: high});
        fire.uBurn.value = lit;
        glare.uGlare.value = t > path.blow ? mix(0.35, 1.6, Math.exp(-(t - path.blow) * 1.1)) * ease(0, 0.1, t - path.blow) : 0;
        for (const one of [...gear, flame]) one.commit();
        shadow.refresh(add(at, [0, -0.4, 0]));
      },
      dispose() { for (const part of [...parts, sky, sparks, shadow]) part.dispose(); },
    };
  },
};
