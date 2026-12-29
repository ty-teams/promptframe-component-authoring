/**
 * 成千上万盏灯：近了一盏盏分得开，灯下有一小圈照亮的地；远了连成一条河。赶夜路的人、城里的窗、江上的渔火、军营的火把都是它。
 *
 *   const river = createLights(stage, {count: 24000, ground: land.at, place: (i, random) => ({at: [x, y, z], bright: random(), wait: 离主角多远})});
 *   river.update({height, lit: 700});       // height 是画面高度；wait 小于 lit 的才亮着，慢慢加大就是一盏盏往外传
 *
 * at 是火苗的位置，不是地面。.objects 放进 objects，会被山挡住。
 * 远了的灯不会越来越小，只会越来越暗，小到一两个像素就停住，所以不闪；要连成河，靠的是多：一条路一公里排上千盏，疏密不匀才好看。
 * 离得近、要看清灯长什么样的那几盏，另外用 lamps.ts 和模型，这里 wait 从那几盏外面开始数。
 */
import type * as THREE from 'three';
import {AIR_GLSL, DICE_GLSL} from './air';
import {seededRandom, type V3} from './maths';
import type {Stage} from './types';

export type OneLight = {/** 火苗在哪 */ at: V3; /** 0 到 1，大多数写小一点，少数亮的才显得出来 */ bright: number; /** 轮到它亮要等到多少，单位随你，和 update 的 lit 比 */ wait?: number; /** 往哪边走、一秒几米 */ going?: V3};
export function createLights(stage: Stage, input: {
  count: number;
  place(i: number, random: () => number): OneLight;
  /** (x, z) 那里地面多高。写了，灯下才有照亮的那一圈地 */ ground?(x: number, z: number): number;
  /** 线性颜色，一头暗的、一头亮的，每盏在中间取 */ colors?: [V3, V3];
  /** 火苗多大，米 */ size?: number;
  /** 照亮的地有几米 */ pool?: number;
}) {
  const {three, air, seed, noise} = stage, {count, colors = [[1, 0.36, 0.085], [1, 0.6, 0.26]]} = input, random = seededRandom(seed + count);
  const at = new Float32Array(count * 3), facts = new Float32Array(count * 4), going = new Float32Array(count * 3), pools = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const one = input.place(i, random), [x, y, z] = one.at;
    at.set(one.at, i * 3); facts.set([one.wait ?? 0, one.bright, random(), random()], i * 4); going.set(one.going ?? [0, 0, 0], i * 3);
    if (input.ground) { const h = input.ground(x, z); pools.set([y - h, (input.ground(x + 2, z) - input.ground(x - 2, z)) / 4, (input.ground(x, z + 2) - input.ground(x, z - 2)) / 4], i * 3); }
  }
  const uniforms = {...air.uniforms, uNoise: {value: noise}, uLit: {value: 1e9}, uGain: {value: 1}, uHeight: {value: 1080}, uSize: {value: input.size ?? 0.16}, uPool: {value: input.pool ?? 3.4}, uDim: {value: new three.Vector3(...colors[0])}, uKeen: {value: new three.Vector3(...colors[1])}};
  const shared = /* glsl */ `
    attribute vec4 aFacts; attribute vec3 aGoing; uniform float uLit, uGain, uHeight, uSize; uniform vec3 uDim, uKeen; varying vec3 vColor;
    /** 亮起来的那一下比平时亮，随后落稳；火苗各抖各的 */
    float burning(){ float since = (uLit - aFacts.x)/max(uLit*.12, 1e-3); return smoothstep(0., 1., since)*(1. + 1.4*exp(-max(since, 0.)*1.3))*(.84 + .16*sin(uTime*(1.4 + 2.6*aFacts.z) + aFacts.w*40.)*sin(uTime*(.8 + aFacts.w) + aFacts.z*31.)); }
    vec3 tint(){ return mix(uDim, uKeen, aFacts.w); }`;
  const own = new three.BufferGeometry();
  own.setAttribute('position', new three.BufferAttribute(at, 3)); own.setAttribute('aFacts', new three.BufferAttribute(facts, 4)); own.setAttribute('aGoing', new three.BufferAttribute(going, 3));
  const flames = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: three.AdditiveBlending,
    vertexShader: /* glsl */ `${AIR_GLSL} ${shared}
      void main(){
        vec4 p = modelMatrix*vec4(position + aGoing*uTime, 1.), mv = viewMatrix*p; float far = max(-mv.z, .02), on = burning();
        gl_Position = projectionMatrix*vec4(mv.xyz*.985, 1.);                                    // 判断遮挡时往前挪一点，地面的网再疏也吞不掉它
        float pixel = uHeight/1080., real = uHeight*.5*projectionMatrix[1][1]*uSize*(.7 + .8*aFacts.y)/far, shown = clamp(real, 1.5*pixel, uHeight*.05);
        gl_PointSize = shown*4.; float keep = max(exp(-uAir.x*far), .25);
        // 小过下限就不再缩，改成变暗；但不照实暗到没有，眼睛看远处的灯总觉得比算出来的亮
        vColor = tint()*(.16 + 1.5*aFacts.y*aFacts.y)*on*uGain*keep*mix(1., pow(min(1., real/shown), .42), 1.)*3.2;
        if (on < .002) gl_Position = vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: /* glsl */ `varying vec3 vColor; void main(){ vec2 q = gl_PointCoord*2. - 1.; float r = dot(q, q); if (r > 1.) discard; gl_FragColor = vec4(vColor*(exp(-r*13.) + .05*(1. - r)*(1. - r)), 1.); }`,
  });
  const points = new three.Points(own, flames); points.frustumCulled = false; points.renderOrder = 3;
  // ---- 灯下照亮的地：贴着坡的一片，远到只剩几个像素就不画
  const disc = new three.InstancedBufferGeometry();
  disc.setAttribute('position', new three.BufferAttribute(new Float32Array([-1, 0, -1, -1, 0, 1, 1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0, -1]), 3));
  disc.setAttribute('aAt', new three.InstancedBufferAttribute(at, 3)); disc.setAttribute('aFacts', new three.InstancedBufferAttribute(facts, 4)); disc.setAttribute('aGoing', new three.InstancedBufferAttribute(going, 3)); disc.setAttribute('aPool', new three.InstancedBufferAttribute(pools, 3));
  disc.instanceCount = count;
  const earth = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: three.AdditiveBlending, side: three.DoubleSide,
    vertexShader: /* glsl */ `${AIR_GLSL} ${shared} attribute vec3 aAt, aPool; uniform float uPool; varying vec3 vSpot; varying vec2 vGround;
      void main(){
        vec2 o = position.xz*uPool; vec3 p = aAt + aGoing*uTime + vec3(o.x, o.x*aPool.y + o.y*aPool.z - aPool.x, o.y); vec4 mv = viewMatrix*modelMatrix*vec4(p, 1.);
        float far = max(length(mv.xyz), .02), wide = uHeight*.5*projectionMatrix[1][1]*uPool/far, on = burning()*smoothstep(3., 14., wide);
        gl_Position = projectionMatrix*vec4(mv.xyz*.99, 1.); vSpot = vec3(o, aPool.x); vGround = p.xz; vColor = tint()*(.5 + .9*aFacts.y)*on*uGain;
        if (on < .002) gl_Position = vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: /* glsl */ `${DICE_GLSL} uniform sampler2D uNoise; uniform float uPool; varying vec3 vColor, vSpot; varying vec2 vGround;
      void main(){
        float r = length(vSpot.xy); if (r > uPool) discard;
        vec4 a = texture2D(uNoise, vGround/7.3), b = texture2D(uNoise, vGround/1.7 + .4); float tuft = smoothstep(.3, .8, a.g*.55 + b.b*.45);
        float away = r*r + vSpot.z*vSpot.z, low = vSpot.z/sqrt(away);
        gl_FragColor = vec4(vColor*mix(vec3(.035, .028, .012), vec3(.2, .15, .06), tuft)*(.25 + .75*low)*1.5/(away + .5)*smoothstep(uPool, uPool*.3, r)*1.8, 1.);
      }`,
  });
  const grounds = new three.Mesh(disc, earth); grounds.frustumCulled = false; grounds.renderOrder = 2.5; grounds.visible = Boolean(input.ground);
  return {
    objects: [grounds, points] as THREE.Object3D[],
    /** height：画面高度，直接转交；lit：wait 小于它的亮着，不写是全亮；gain：整片多亮，天亮时调低 */
    update({height, lit = 1e9, gain = 1}: {height: number; lit?: number; gain?: number}) { uniforms.uHeight.value = height; uniforms.uLit.value = lit; uniforms.uGain.value = gain; points.visible = gain > 0.001; grounds.visible = Boolean(input.ground) && gain > 0.001; },
    dispose() { own.dispose(); disc.dispose(); flames.dispose(); earth.dispose(); },
  };
}
