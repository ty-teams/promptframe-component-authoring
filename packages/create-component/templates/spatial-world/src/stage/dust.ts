/**
 * 受光的尘土：东西落地喷开的一圈灰，墙倒下来贴着地涌出来的灰，根底下一直往外漫的淡烟，高楼顶上挂着的云，太阳里飘的浮尘。
 * 重的东西落地不扬灰，看着就像纸片。每一粒是一小团软边的灰：朝着光的半边亮、背面暗，迎着太阳看是透亮的，碰到实物软着消失，背景虚掉时它跟着虚。
 *
 *   const hits = [{at: [0, 0, 0] as V3, when: 3, size: 1, foot: .4}, …];         // 在哪、第几秒、多高、脚印多大
 *   const dust = createDust(stage, {count: 24*hits.length, each: (i, t, dice) => puffed(hits[i % hits.length]!, t, dice)});
 *   shadow.cover(floor, box, dust);                                             // 飘进影子里的灰跟着暗；不写就一直晒着
 *   dust.update(t);                                                             // 每帧；dust.mesh 和别的东西一样放进 objects，装进会缩放的 Group 里也行
 *
 * each 说第 i 粒这时候在哪、多大、多浓，没有它就返回 undefined。dice 是这一粒固定的四个数，0 到 1，用来错开位置、快慢和大小。
 * 全由时间算，跳到哪一帧都一样。现成的三种，远近高低都按那样东西的高度给，换大换小不用重调：
 *   puffed   落地、撞上、倒下：先贴着地冲出去，再慢慢扬起来、散掉。灰从脚印边上起，脚印写小了就全被东西自己挡住；
 *            倒下来的牌、墙不写 foot，写 edge（从着地那条边的中间到一头），灰从整条边底下挤出来；
 *            慢慢压下来的墙，灰是一路往外涌的，让 when 一粒比一粒晚：when: 3 + (i % 24)/24*.8
 *   seeping  根底下一直往外漫的淡烟，大东西立在那儿不动时用
 *   adrift   太阳里飘的浮尘，很小，大光圈下是一个个虚的亮点
 * 自己写一种：楼顶的云就是不动的一圈，wide 写 1.7，横着拉长。
 *
 * color 写灰自己的颜色，亮暗跟着 lightAt、lampsAt 走：水泥、石头 [.62, .58, .54]（默认，干石粉略微偏暖，太阳下近白、影子里是灰），黄土 [.6, .44, .26]，煤烟 [.12, .11, .1]，云和水汽 [.95, .95, .95]。
 * 多少粒：落一下 24 粒正好连成淡淡一圈，重重一砸 40 粒，少于 12 粒看得出一团一团；一面墙、一座楼倒下来 150 粒。想更猛先加粒数，别先加浓。
 * 灰是配角，盖住三分之一个画面就多了；要能钻进去的大团烟、云海，用 billow.ts。成像用 cinema 才画得出来；云（volume）挡在灰前面时，灰会透出来。
 */
import type * as THREE from 'three';
import {AIR_GLSL} from './air';
import {clamp01, ease, mix, seededRandom} from './maths';
import type {Stage, V3} from './types';

/** 尘土在单独的图层。成像在对焦之前补画它（cinema.ts 第 2 步），那时知道实物有多远，碰上了才能软着消失 */
export const DUST_LAYER = 3;

/** 一粒灰这时候的样子。size 是半径；thick 是多浓，0 到 1；wide 是横着拉长几倍 */
export type Speck = {at: V3; size: number; thick: number; wide?: number};
export type Dice = [a: number, b: number, c: number, d: number];

// ---- 手感都在这里。长度是那样东西高度的几倍，两个数的是最少到最多
/**
 * 喷开的灰：
 *   rush  往外冲多急。3.2 是头三分之一的时间跑完六成半，后面几乎停住，看着才是砸出来的；写 1 就成了慢慢散开的雾
 *   lift  往上扬多急。比往外冲慢一半，所以头几帧是贴着地的一片，然后才卷起来；写得和 rush 一样就像炸开的棉花
 *   far   跑多远。多数挤在脚边，少数冲到快一个身高，边上才不是齐整的一圈
 *   high  扬多高。多数贴着地，少数扬到大半个身高
 *   puff  一团多大，从刚出来到散开。大而淡的叠在一起是烟尘，小而浓的一粒是一粒，像棉球
 *   flat  刚出来时横着拉长几倍，散开以后变圆
 */
const PUFF = {rush: 3.2, lift: 1.5, far: [0.15, 0.95], high: [0.06, 0.65], puff: [0.09, 0.34], flat: 2.4} as const;
/** 漫出来的淡烟：每秒走完全程的几成（十到二十秒一趟，快了像蒸汽），漫多远、多高，一团多大 */
const SEEP = {pace: [0.045, 0.095], far: [0.25, 0.75], high: [0.05, 0.25], puff: [0.05, 0.27]} as const;
/** 浮尘：游开范围的几成，每秒转多少（半分钟才来回一趟，快了像虫子），亮度一明一暗差几成（翻身时反光变了） */
const DRIFT = {sway: 0.05, pace: 0.13, blink: 0.4} as const;

/**
 * 撞一下喷开的灰。size 是那样东西多高，灰按它的大小来；foot 是脚印的半径，方的写半个边长。
 * last 是几秒散完：越大的东西灰扬得越高、落得越久，小东西 .6 秒，一间屋 1.2 秒，一座楼 2.4 秒。
 * much 是多浓：.6 是十来粒叠起来的地方看不透、边上看得透；写到 1 会把砸下来的东西自己盖没，桌上的小东西 .2 就够
 */
export function puffed({at, when, size, edge, foot = edge ? 0 : size * 0.4, last = 1.2, much = 0.6}: {at: V3; when: number; size: number; foot?: number; edge?: V3; last?: number; much?: number}, t: number, [a, b, c, d]: Dice): Speck | undefined {
  const u = (t - when) / last;
  if (u <= 0 || u >= 1) return;
  const out = 1 - Math.exp(-PUFF.rush * u), up = 1 - Math.exp(-PUFF.lift * u), along = 2 * a - 1, half = edge ?? [0, 0, 0], long = Math.hypot(half[0], half[2]);
  // 有边的往边的两头和前后挤，没有边的往四面散
  const [x, z] = long ? [half[0] / long, half[2] / long] : [Math.cos(a * 6.283), Math.sin(a * 6.283)], side = (b - 0.6) * 1.5, run = along * 1.4 + (c - 0.5) * 0.8;
  const way = long ? [x * run + z * side, z * run - x * side] : [x, z], far = (foot + size * mix(...PUFF.far, d * d) * out) / Math.max(Math.hypot(way[0]!, way[1]!), 0.2);
  return {
    at: [at[0] + half[0] * along + way[0]! * far, at[1] + half[1] * along + size * (0.03 + 0.03 * c + mix(...PUFF.high, c * c) * up), at[2] + half[2] * along + way[1]! * far],
    size: size * mix(...PUFF.puff, out) * (0.55 + 0.8 * b), wide: mix(PUFF.flat, 1.1, ease(0, 0.7, u)), thick: much * (1 - u) ** 1.7 * ease(0, 0.08, u),
  };
}

/** 根底下一直往外漫的淡烟。at 是根的正中，edge 是从正中到一头，size 是那样东西多高。much 多浓：.26 只把根和地面那条硬线化开，还看得见后面的东西 */
export function seeping({at, size, edge = [size * 0.2, 0, 0], much = 0.26}: {at: V3; size: number; edge?: V3; much?: number}, t: number, [a, b, c, d]: Dice): Speck {
  const u = (t * mix(...SEEP.pace, a) + b) % 1, along = 2 * c - 1, long = Math.hypot(edge[0], edge[2]) || 1, out = u * mix(...SEEP.far, d) * size, side = (a - 0.5) * 2;
  return {
    at: [at[0] + edge[0] * along + ((edge[2] * side + edge[0] * along) / long) * out, at[1] + edge[1] * along + u * mix(...SEEP.high, d) * size, at[2] + edge[2] * along + ((edge[2] * along - edge[0] * side) / long) * out],
    size: size * mix(...SEEP.puff, u) * (0.6 + 0.8 * b), thick: much * ease(0, 0.2, u) * (1 - u),
  };
}

/** 太阳里飘的浮尘：在 at 周围 reach（三个方向各多远）这么大一片里慢慢游。size 是一粒多大，看得见的浮尘在镜头跟前也就半厘米。much 多浓：.7，粒太小，再淡就没了 */
export function adrift({at, reach, size, much = 0.7}: {at: V3; reach: V3; size: number; much?: number}, t: number, [a, b, c, d]: Dice): Speck {
  const {sway, pace, blink} = DRIFT, swim = (k: number, far: number) => far * sway * (Math.sin(t * (pace + 0.11 * b) + k * 40) + Math.sin(t * (pace * 2.4 + 0.17 * c) + k * 71) * 0.4);
  return {
    at: [at[0] + reach[0] * (2 * a - 1) + swim(a, reach[0]), at[1] + reach[1] * (2 * b - 1) + swim(b, reach[1]), at[2] + reach[2] * (2 * c - 1) + swim(c, reach[2])],
    size: size * (0.5 + 0.8 * d), thick: much * (1 - blink + blink * Math.sin(t * (0.7 + d) + a * 50)),
  };
}

export function createDust({three, air, noise, seed}: Stage, input: {
  count: number;
  color?: V3;
  each(i: number, t: number, dice: Dice): Speck | undefined;
}) {
  const {count, each, color = [0.62, 0.58, 0.54]} = input, random = seededRandom(seed + count);
  const rolled = Array.from({length: count}, (): Dice => [random(), random(), random(), random()]);
  const geometry = new three.InstancedBufferGeometry();
  const place = new three.InstancedBufferAttribute(new Float32Array(count * 4), 4), look = new three.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  geometry.setAttribute('position', new three.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute('aPlace', place);
  geometry.setAttribute('aLook', look);
  const uniforms = {
    ...air.uniforms, uNoise: {value: noise}, uColor: {value: new three.Vector3(...color)},
    uShadowMap: {value: null as THREE.Texture | null}, uShadowMatrix: {value: new three.Matrix4()}, uShadowOn: {value: new three.Vector3()},   // shadow.cover 填
    uDepth: {value: null as THREE.Texture | null}, uClip: {value: new three.Vector4()}, uPixels: {value: new three.Vector2(1, 1)},
  };
  const material = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aPlace; attribute vec4 aLook; uniform vec2 uPixels; uniform sampler2D uShadowMap; uniform mat4 uShadowMatrix; uniform vec3 uShadowOn;
      varying vec2 vOn; varying vec3 vWorld; varying vec4 vLook; varying vec3 vAway;   // vAway：离镜头多远、半径多大、几成晒着太阳
      void main(){
        vec4 p = modelMatrix*vec4(aPlace.xyz, 1.), mv = viewMatrix*p;
        float size = aPlace.w*length(modelMatrix[0].xyz), pixel = -mv.z/(projectionMatrix[1][1]*uPixels.y*.5);   // 这么远的地方，一个像素有多大
        float least = max(size, pixel*1.1), sunny = 1.;                // 小过一个像素的改成变淡，不然一闪一闪
        if (uShadowOn.x > .5) {
          sunny = 0.;
          for (int i = 0; i < 5; i++) {                                 // 正中和四周各看一眼，半边进了影子就暗一半
            vec2 side = i == 0 ? vec2(0.) : vec2(float(i%2)*2. - 1., float(i/2%2)*2. - 1.)*.5;
            vec3 q = (uShadowMatrix*vec4(p.xyz + size*vec3(side.x, .3, side.y), 1.)).xyz;
            sunny += any(lessThan(q, vec3(0.))) || any(greaterThan(q, vec3(1.))) ? .2 : .2*step(q.z - .002, texture2D(uShadowMap, q.xy).x);
          }
        }
        vOn = position.xy; vWorld = p.xyz; vLook = aLook; vAway = vec3(-mv.z, least, sunny);
        vLook.x *= pow(size/least, 2.)*smoothstep(1.2, 3.8, -mv.z/least);   // 飘到镜头跟前的淡掉，不糊满整个画面
        mv.xy += position.xy*vec2(aLook.y, 1.)*least;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      uniform sampler2D uNoise; uniform sampler2D uDepth; uniform vec4 uClip; uniform vec2 uPixels; uniform vec3 uColor;
      varying vec2 vOn; varying vec3 vWorld; varying vec4 vLook; varying vec3 vAway;
      ${air.lamps ? 'uniform vec4 uStudioAt[4]; uniform vec4 uStudioAim[4]; uniform vec4 uStudioColor[4];' : ''}
      // 当成一小团来照，l 是镜头里看光从哪边来：朝着光的半边亮、另一半暗。灰是透的，光从背后来不会黑下去，反而更亮一点
      float facing(vec3 l){ return .5 + .52*dot(vOn, l.xy) + (l.z > 0. ? .52*l.z*sqrt(1. - dot(vOn, vOn)) : -.25*l.z); }
      void main(){
        float r2 = dot(vOn, vOn);
        vec4 g = texture2D(uNoise, vOn*vec2(.24*vLook.y, .24) + vLook.zw*7. + uTime*vec2(.006, -.004));
        if (r2 > 1. || vLook.x < .003) discard;
        float n = g.r*.62 + g.g*.38, r = sqrt(r2);
        float body = smoothstep(0., .8, 1. - r2 + (n - .5)*1.2)*smoothstep(1., .58, r);     // 边上被咬得坑坑洼洼，不是一个个圆
        if (uClip.z > .5) {
          float z = texture2D(uDepth, gl_FragCoord.xy/uPixels).x, solid = uClip.x*uClip.y/mix(uClip.y, uClip.x, z);
          body *= clamp((solid - vAway.x)/(vAway.y*.7) + .15, 0., 1.);                      // 后面的实物挨得越近越淡
        }
        // 再让噪声把明暗打散。光大半穿过去了，最亮处也只有同色实心面的三成（.51 = 1.7*.3）
        vec3 toward = normalize(vWorld - cameraPosition), sky = skyOn(vec3(0., 1., 0.));
        float broken = (n - .5)*.75, sun = clamp(facing(mat3(viewMatrix)*uSun) + broken, 0., 1.4) + .5*pow(max(dot(toward, uSun), 0.), 8.);   // 迎着太阳看，灰是透亮的
        sky = mix(sky, vec3(dot(sky, vec3(.3, .5, .2))), .6);                              // 天光在灰里来回撞，颜色被搅匀了，影子里不那么蓝
        vec3 light = sky*.85 + uSunColor*max(uSun.y + .25, 0.)/(abs(uSun.y) + .25)*.51*sun*vAway.z;${air.lamps ? `
        for (int i = 0; i < 4; i++) {
          vec3 way = uStudioAt[i].xyz - vWorld;
          float far = max(length(way), 1e-4), cone = smoothstep(uStudioAim[i].w, max(uStudioColor[i].w, uStudioAim[i].w + 1e-4), dot(-way/far, uStudioAim[i].xyz));
          light += uStudioColor[i].rgb*cone/(far*far + uStudioAt[i].w*uStudioAt[i].w + 1e-4)*.51*clamp(facing(mat3(viewMatrix)*way/far) + broken, 0., 1.4);
        }` : ''}
        gl_FragColor = vec4(throughAir(uColor*light, cameraPosition, vWorld), body*vLook.x);
      }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.layers.set(DUST_LAYER);
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    const target = renderer.getRenderTarget(), depth = target?.texture.userData.depth as THREE.Texture | undefined, {near, far} = camera as THREE.PerspectiveCamera;
    uniforms.uDepth.value = depth ?? null;                             // 画水里的倒影时没有这张图，那时靠平常的远近遮挡
    uniforms.uClip.value.set(near, far, depth ? 1 : 0, 0);
    if (target) uniforms.uPixels.value.set(target.width, target.height);
    material.uniformsNeedUpdate = true;
  };
  return {
    mesh, uniforms,
    update(t: number) {
      let live = 0;
      rolled.forEach((dice, i) => {
        const one = each(i, t, dice);
        if (!one || one.thick < 0.003 || one.size <= 0) return;
        place.setXYZW(live, ...one.at, one.size);
        look.setXYZW(live, clamp01(one.thick), one.wide ?? 1, dice[0], dice[1]);
        live += 1;
      });
      geometry.instanceCount = live;
      mesh.visible = live > 0;
      place.needsUpdate = look.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
