/**
 * 第二处交接：字和海面 → 光点 → 云 → 水滴。
 *
 * 光点从字的笔画和海面上起飞，跟着镜头一起上升，最后停在云的位置，云在同一个地方慢慢变浓。
 * 于是「光点聚成云」是同一批点走到了那里，而不是先放一群点、再淡入一朵云。
 *
 * 每个点的位置由顶点着色器按时间算出，不逐帧存状态，跳到任意一帧结果都一样。
 */
import type * as THREE from 'three';
import {PALETTE, PLACES} from './story';
import {ease, seededRandom, type V3} from '../../stage/maths';
import type {WaterPath} from './path';

type Three = typeof THREE;
const POINT_FRAGMENT = /* glsl */ `
  uniform vec3 uColor; varying float vAlpha; varying float vWarm;
  void main(){
    float r = length(gl_PointCoord - .5)*2.;
    if (r > 1.) discard;
    float disc = exp(-r*r*5.) + .7*exp(-r*r*40.);
    gl_FragColor = vec4(mix(vec3(.75,.85,1.1), uColor, vWarm)*disc*vAlpha, 1.);
  }`;

export function createVapor(three: Three, seed: number, wordPoint: (random: () => number) => V3) {
  const random = seededRandom(seed);
  const common = {transparent: true, depthWrite: false, depthTest: false, blending: three.AdditiveBlending};

  // ------------------------------------------------------------ 蒸腾
  const COUNT = 5200;
  const origin = new Float32Array(COUNT * 3);
  const goal = new Float32Array(COUNT * 3);
  const seeds = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i += 1) {
    if (i < 2100) origin.set(wordPoint(random), i * 3);
    else {
      const reach = 1 + 16 * Math.sqrt(random());
      const angle = random() * Math.PI * 2;
      origin.set([PLACES.sea[0] + Math.cos(angle) * reach, 0, PLACES.sea[2] - 7 + Math.sin(angle) * reach * 0.8], i * 3);
    }
    // 目标散布在云里：大多在镜头前方，少数从镜头旁边掠过
    const near = random() < 0.16;
    const spread = near ? 1.8 : 10;
    goal.set([(random() + random() - 1) * spread, (random() + random() - 1) * (near ? 1.3 : 5) - (near ? 0 : 0.6), near ? -random() * 3 : -3 - random() * 15], i * 3);
    seeds.set([random(), random(), random()], i * 3);
  }
  const riseGeometry = new three.BufferGeometry();
  riseGeometry.setAttribute('position', new three.BufferAttribute(origin, 3));
  riseGeometry.setAttribute('aGoal', new three.BufferAttribute(goal, 3));
  riseGeometry.setAttribute('aSeed', new three.BufferAttribute(seeds, 3));
  const riseMaterial = new three.ShaderMaterial({
    ...common,
    uniforms: {
      uColor: {value: new three.Vector3(...PALETTE.vapor)}, uTime: {value: 0}, uAmount: {value: 0}, uFade: {value: 1},
      uLift: {value: 0}, uSubject: {value: new three.Vector3()}, uPixels: {value: 1080}, uSince: {value: 0},
    },
    vertexShader: /* glsl */ `
      attribute vec3 aGoal; attribute vec3 aSeed;
      uniform float uTime; uniform float uAmount; uniform float uFade; uniform float uLift; uniform float uPixels; uniform float uSince; uniform vec3 uSubject;
      varying float vAlpha; varying float vWarm;
      void main(){
        // 每个点的起飞时间错开，先慢慢离开水面，再被上升气流带走
        float wait = aSeed.x*1.5;
        float age = max(0., uSince - wait);
        float leave = age*.32 + age*age*.2;
        vec3 p = position;
        p.y += leave*(.5 + .8*aSeed.y);
        float sway = min(age, 3.);
        p.x += .22*sway*sin(uTime*.9 + aSeed.z*40. + p.y*.8);
        p.z += .18*sway*cos(uTime*.7 + aSeed.y*37. + p.y*.6);
        // 跟上镜头：越往上，越靠近它在云里的位置
        float join = smoothstep(aSeed.x*.05, .16 + aSeed.x*.55, uLift);
        vec3 drift = .25*vec3(sin(uTime*.5 + aSeed.y*30.), sin(uTime*.6 + aSeed.z*20.) , cos(uTime*.45 + aSeed.x*25.));
        vec3 lag = vec3(0., -(1. - uLift)*uLift*6.*(aSeed.z - .35), 0.);
        p = mix(p, uSubject + aGoal + drift + lag, join);
        vec4 mv = viewMatrix*vec4(p, 1.);
        gl_Position = projectionMatrix*mv;
        float far = max(-mv.z, .05);
        float size = (.011 + .034*pow(aSeed.z, 5.))*mix(1., 1.25, join);   // 大多数很细，偶尔一颗大的，才像水汽不像雪
        float pixels = uPixels*size*projectionMatrix[1][1]/far;
        gl_PointSize = clamp(pixels, 1.6, uPixels*.045);
        float twinkle = .65 + .35*sin(uTime*(1.5 + 3.*aSeed.y) + aSeed.x*50.);
        // 小于一个多像素的点改成变暗，否则会闪
        vAlpha = uAmount*uFade*twinkle*min(1., pixels/1.6)*smoothstep(0., .25, age)*smoothstep(.12, .5, far)*.95;
        vWarm = .55 + .45*aSeed.y;
      }`,
    fragmentShader: POINT_FRAGMENT,
  });
  const rise = new three.Points(riseGeometry, riseMaterial);
  rise.frustumCulled = false;

  // ------------------------------------------------------------ 云里的水汽往一处聚，成为水滴（开场和收尾共用）
  const GATHER = 520;
  const start = new Float32Array(GATHER * 3);
  const gatherSeeds = new Float32Array(GATHER * 3);
  for (let i = 0; i < GATHER; i += 1) {
    const z = random() * 2 - 1;
    const a = random() * Math.PI * 2;
    const flat = Math.sqrt(1 - z * z);
    const reach = 0.12 + 0.75 * random();
    start.set([Math.cos(a) * flat * reach, z * reach * 0.8, Math.sin(a) * flat * reach * 0.8], i * 3);
    gatherSeeds.set([random(), random(), random()], i * 3);
  }
  const gatherGeometry = new three.BufferGeometry();
  gatherGeometry.setAttribute('position', new three.BufferAttribute(start, 3));
  gatherGeometry.setAttribute('aSeed', new three.BufferAttribute(gatherSeeds, 3));
  const gatherMaterial = new three.ShaderMaterial({
    ...common,
    uniforms: {
      uColor: {value: new three.Vector3(...PALETTE.vapor)}, uTime: {value: 0}, uProgress: {value: 0}, uFade: {value: 0},
      uCenter: {value: new three.Vector3()}, uPixels: {value: 1080},
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed; uniform float uTime; uniform float uProgress; uniform float uFade; uniform float uPixels; uniform vec3 uCenter;
      varying float vAlpha; varying float vWarm;
      void main(){
        float u = clamp(uProgress*1.45 - aSeed.x*.45, 0., 1.);
        float pull = u*u*(3. - 2.*u);
        float turn = pull*2.6 + uTime*.25;
        vec3 q = position*(1. - pull*.97);
        q.xz = mat2(cos(turn), -sin(turn), sin(turn), cos(turn))*q.xz;
        q += .02*(1. - pull)*vec3(sin(uTime*1.3 + aSeed.y*40.), cos(uTime*1.1 + aSeed.z*33.), 0.);
        vec4 mv = viewMatrix*vec4(uCenter + q, 1.);
        gl_Position = projectionMatrix*mv;
        float pixels = uPixels*(.0035 + .009*aSeed.y*aSeed.y)*projectionMatrix[1][1]/max(-mv.z, .05);
        gl_PointSize = clamp(pixels, 1.5, uPixels*.03);
        vAlpha = uFade*(1. - smoothstep(.86, 1., u))*(.35 + .65*aSeed.z)*min(1., pixels/1.5)*.5;
        vWarm = .35 + .5*aSeed.y;
      }`,
    fragmentShader: POINT_FRAGMENT,
  });
  const gather = new three.Points(gatherGeometry, gatherMaterial);
  gather.frustumCulled = false;

  // ------------------------------------------------------------ 坠落时擦身而过的雨丝
  const RAIN = 260;
  const rainPositions = new Float32Array(RAIN * 6);
  const rainSeeds = new Float32Array(RAIN * 8);
  for (let i = 0; i < RAIN; i += 1) {
    const angle = random() * Math.PI * 2;
    const reach = 0.5 + 5 * Math.pow(random(), 1.4);
    const x = Math.cos(angle) * reach;
    const z = Math.sin(angle) * reach - 0.6;
    const y = random();
    const brightness = random();
    const speed = random();
    rainPositions.set([x, 0, z, x, 1, z], i * 6);
    rainSeeds.set([y, brightness, speed, 0, y, brightness, speed, 1], i * 8);
  }
  const rainGeometry = new three.BufferGeometry();
  rainGeometry.setAttribute('position', new three.BufferAttribute(rainPositions, 3));
  rainGeometry.setAttribute('aSeed', new three.BufferAttribute(rainSeeds, 4));
  const rainMaterial = new three.ShaderMaterial({
    ...common,
    uniforms: {uSubject: {value: new three.Vector3()}, uSpeed: {value: 0}, uAlpha: {value: 0}, uTravel: {value: 0}},
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; uniform vec3 uSubject; uniform float uSpeed; uniform float uAlpha; uniform float uTravel;
      varying float vAlpha;
      void main(){
        // 雨丝比主角慢一点，所以相对镜头是往上飘的，速度感就来自这个差
        float span = 9.;
        float y = mod(aSeed.x*span + uTravel*(.25 + .3*aSeed.z), span) - span*.5;
        float length_ = .02 + uSpeed*.016*(.5 + aSeed.z);
        vec3 p = uSubject + vec3(position.x, y + position.y*length_, position.z);
        gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
        vAlpha = uAlpha*(.15 + .85*aSeed.y*aSeed.y)*smoothstep(4.5, 3., abs(y))*(1. - aSeed.w*.8);
      }`,
    fragmentShader: `varying float vAlpha; void main(){ gl_FragColor = vec4(vec3(.9,.86,.88)*vAlpha, 1.); }`,
  });
  const rain = new three.LineSegments(rainGeometry, rainMaterial);
  rain.frustumCulled = false;

  // ------------------------------------------------------------ 落水溅起的一圈水花，按抛物线飞
  const SPLASH = 90;
  const kick = new Float32Array(SPLASH * 3);
  const splashSeeds = new Float32Array(SPLASH);
  for (let i = 0; i < SPLASH; i += 1) {
    const angle = random() * Math.PI * 2;
    const out = 0.35 + 0.55 * random();
    kick.set([Math.cos(angle) * out, 1.3 + 1.5 * random() * random(), Math.sin(angle) * out], i * 3);
    splashSeeds[i] = random();
  }
  const splashGeometry = new three.BufferGeometry();
  splashGeometry.setAttribute('position', new three.BufferAttribute(kick, 3));
  splashGeometry.setAttribute('aSeed', new three.BufferAttribute(splashSeeds, 1));
  const splashMaterial = new three.ShaderMaterial({
    ...common,
    uniforms: {uColor: {value: new three.Vector3(1.5, 1.35, 1.2)}, uAge: {value: 0}, uPixels: {value: 1080}},
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform float uAge; uniform float uPixels; varying float vAlpha; varying float vWarm;
      void main(){
        vec3 p = position*uAge*vec3(1., 1., 1.);
        p.xz += normalize(position.xz)*.05;
        p.y -= 3.4*uAge*uAge;                                 // 重力
        vec4 mv = viewMatrix*vec4(p, 1.);
        gl_Position = projectionMatrix*mv;
        float pixels = uPixels*(.005 + .012*aSeed*aSeed)*projectionMatrix[1][1]/max(-mv.z, .05);
        gl_PointSize = clamp(pixels, 1.5, uPixels*.03);
        vAlpha = step(0., p.y)*smoothstep(0., .04, uAge)*(.4 + .6*aSeed)*min(1., pixels/1.5)*.8;
        vWarm = aSeed;
      }`,
    fragmentShader: POINT_FRAGMENT,
  });
  const splash = new three.Points(splashGeometry, splashMaterial);
  splash.frustumCulled = false;

  const group = new three.Group();
  group.add(rise, gather, rain, splash);
  const materials = [riseMaterial, gatherMaterial, rainMaterial, splashMaterial];
  const geometries = [riseGeometry, gatherGeometry, rainGeometry, splashGeometry];

  return {
    group,
    update(timeline: WaterPath, t: number, pixels: number) {
      const subject = timeline.smoothAt(t);
      const amount = timeline.vapor(t);
      const since = t - timeline.when('sea', 0.8);
      rise.visible = amount > 0.001;
      riseMaterial.uniforms.uTime!.value = t;
      riseMaterial.uniforms.uAmount!.value = amount;
      riseMaterial.uniforms.uSince!.value = since;
      riseMaterial.uniforms.uLift!.value = timeline.lift(t);
      riseMaterial.uniforms.uSubject!.value.set(...subject);
      riseMaterial.uniforms.uPixels!.value = pixels;
      // 云成形后光点慢慢融进云里
      riseMaterial.uniforms.uFade!.value = 1 - ease(timeline.when('home', 0.1), timeline.when('home', 0.62), t);

      const together = timeline.gather(t);
      gather.visible = together.alpha > 0.001;
      gatherMaterial.uniforms.uTime!.value = t;
      gatherMaterial.uniforms.uProgress!.value = Math.min(1, Math.max(0, together.progress));
      gatherMaterial.uniforms.uFade!.value = together.alpha;
      gatherMaterial.uniforms.uCenter!.value.set(...together.center);
      gatherMaterial.uniforms.uPixels!.value = pixels;

      const age = t - timeline.impact;
      splash.visible = age > 0 && age < 1;
      splashMaterial.uniforms.uAge!.value = age;
      splashMaterial.uniforms.uPixels!.value = pixels;

      const falling = t > timeline.when('fall') && t < timeline.impact;
      rain.visible = falling;
      const speed = falling ? (timeline.dropAt(t - 0.02)[1] - timeline.dropAt(t + 0.02)[1]) / 0.04 : 0;
      rainMaterial.uniforms.uSubject!.value.set(...subject);
      rainMaterial.uniforms.uSpeed!.value = Math.max(0, speed);
      rainMaterial.uniforms.uTravel!.value = PLACES.cloud[1] - subject[1];
      rainMaterial.uniforms.uAlpha!.value = Math.min(0.42, Math.max(0, speed) * 0.03) * Math.min(1, Math.max(0, timeline.impact - t) * 5); // 落水前收住，不能一帧就没
    },
    dispose() {
      for (const one of [...materials, ...geometries]) one.dispose();
    },
  };
}
