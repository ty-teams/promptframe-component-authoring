/**
 * 沿着一条路走的东西：光线、激光、电流、信号、气流、水流、热气、轨迹。讲清楚“什么从哪儿到哪儿”就用它。
 *
 *   const wire = createFlow(stage, {kind: 'beads', paths: [[[0, 0, 0], [1, .5, 0], [2, 0, 0]]], color: [2, 1.1, .3], width: .02});
 *   wire.update({reach: ease(2, 4, t), height});      // reach 从 0 到 1，从第一个点长到最后一个点。height 是 update 收到的那个
 *
 * 三种走法：
 *   light  一整条亮线：光线、激光、轨迹
 *   beads  一粒一粒往前跑，拖着小尾巴：电流、信号、数据、血液
 *   wisp   一束断断续续的细丝：气流、水流、热气、烟
 *
 * `.mesh` 放进 objects，会被前面的东西挡住；放进 front 就永远在最上面，适合要透过外壳看见的。背景亮就加 solid: 1，不然只会发白。
 * 镜头想骑着它走，用 trace(同样的点).at(0~1) 当主角的位置。
 */
import type * as THREE from 'three';
import {DICE_GLSL} from './air';
import {mix, seededRandom} from './maths';
import type {Stage, V3} from './types';

const length = (a: V3, b: V3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

const closed = (points: V3[]) => points.length > 3 && length(points[0]!, points[points.length - 1]!) < 1e-6;

/** 过每个点的一条路。at(0~1) 按走过的长度算，匀速走不会忽快忽慢。首尾写成同一个点就是一圈。straight 是点和点之间走直线 */
export function trace(points: V3[], straight = false): {at(u: number): V3; length: number} {
  const n = points.length;
  const point = (i: number): V3 => {
    if (i >= 0 && i < n) return points[i]!;
    if (closed(points)) return points[(i + n - 1) % (n - 1)]!;
    const [end, next] = i < 0 ? [points[0]!, points[1]!] : [points[n - 1]!, points[n - 2]!];
    return [2 * end[0] - next[0], 2 * end[1] - next[1], 2 * end[2] - next[2]];
  };
  const spot = (i: number, u: number): V3 => {
    const [a, b, c, d] = [point(i - 1), point(i), point(i + 1), point(i + 2)];
    if (straight) return [mix(b[0], c[0], u), mix(b[1], c[1], u), mix(b[2], c[2], u)];
    // 按点距开方取参数，点一疏一密时也不打圈
    const [ab, bc, cd] = [[a, b], [b, c], [c, d]].map(([p, q]) => Math.sqrt(length(p!, q!)) || 1e-4) as V3;
    return [0, 1, 2].map(k => {
      const m1 = ((b[k]! - a[k]!) / ab - (c[k]! - a[k]!) / (ab + bc) + (c[k]! - b[k]!) / bc) * bc;
      const m2 = ((c[k]! - b[k]!) / bc - (d[k]! - b[k]!) / (bc + cd) + (d[k]! - c[k]!) / cd) * bc;
      const [u2, u3] = [u * u, u * u * u];
      return (2 * u3 - 3 * u2 + 1) * b[k]! + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * c[k]! + (u3 - u2) * m2;
    }) as V3;
  };
  const FINE = 32;
  const steps = (n - 1) * FINE;
  const walked = [0];
  let last = spot(0, 0);
  for (let i = 1; i <= steps; i += 1) {
    const next = i === steps ? points[n - 1]! : spot(Math.floor(i / FINE), (i % FINE) / FINE);
    walked.push(walked[i - 1]! + length(last, next));
    last = next;
  }
  const total = walked[steps]!;
  return {
    length: total,
    at(u) {
      const want = Math.min(1, Math.max(0, u)) * total;
      let [low, high] = [0, steps];
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (walked[middle]! <= want) low = middle; else high = middle;
      }
      const k = low + (want - walked[low]!) / (walked[high]! - walked[low]! || 1);
      const i = Math.min(n - 2, Math.floor(k / FINE));
      return spot(i, k / FINE - i);
    },
  };
}

export function createFlow({three, air, noise, seed}: Stage, input: {
  kind: 'light' | 'beads' | 'wisp';
  /** 每条线经过的点，从第一个流向最后一个。首尾是同一个点就绕圈流 */
  paths: V3[][];
  /** 线性值，可以大于 1。要每条不同就写 i => 颜色 */
  color: V3 | ((i: number) => V3);
  /** 芯有多粗，世界单位。外面还有一圈柔光，宽是它的 7 倍 */
  width: number;
  /** 点和点之间走直线：光的反射、折射，电路板上的走线 */
  straight?: boolean;
  /** 两粒之间、两段丝之间隔多远，世界单位。不写是 width 的 14 倍，wisp 是 60 倍 */
  gap?: number;
  /** 每秒走多远，世界单位。不写是 gap 的 1.2 倍；超过 gap 的 10 倍，眼睛会看成倒着走 */
  speed?: number;
  /** 一条路上分几股、散多开。wisp 不写是 9 股，散开 width 的 8 倍；另外两种是 1 股 */
  strands?: number;
  spread?: number;
  /** 0 是所有线一起长，1 是一条接一条 */
  stagger?: number;
  /** 外圈柔光多强，不写是 1。看着像霓虹灯管就调小 */
  halo?: number;
  /** 亮的背景上写 1，用自己的颜色盖住背景，不然加上去只会发白。不写是 0，像光一样叠加 */
  solid?: number;
}) {
  const wisp = input.kind === 'wisp';
  const strands = input.strands ?? (wisp ? 9 : 1);
  const spread = input.spread ?? (wisp ? input.width * 8 : input.width * 2);
  let gap = input.gap ?? input.width * (wisp ? 60 : 14);
  let around = 10000;
  const [first] = input.paths;
  if (first && closed(first)) {          // 一圈要正好放下整数粒，接头处才不会跳
    const total = trace(first, input.straight).length;
    around = Math.max(1, Math.round(total / gap));
    gap = total / around;
  }
  const random = seededRandom(seed + input.paths.length * 31 + strands);
  const data: Record<'position' | 'aAhead' | 'aSpan' | 'aEdge' | 'aTint', number[]> = {position: [], aAhead: [], aSpan: [], aEdge: [], aTint: []};
  const index: number[] = [];
  input.paths.forEach((points, line) => {
    const tint = typeof input.color === 'function' ? input.color(line) : input.color;
    const order = input.paths.length > 1 ? line / (input.paths.length - 1) : 0;
    const total = trace(points, input.straight).length;
    for (let strand = 0; strand < strands; strand += 1) {
      const [angle, away, pick] = [random() * 6.2832, strands > 1 ? Math.sqrt(random()) * spread : 0, strand > 0 || wisp ? random() : (line * 0.37) % 1];
      // 走直线时每一段单独成一条，拐弯处两个圆头叠在一起，正好是光打在镜面上的那一点亮
      const pieces = input.straight ? points.slice(1).map((to, i) => [points[i]!, to]) : [points];
      const aside = new three.Vector3();
      let from = 0;
      for (const piece of pieces) {
        const road = trace(piece, input.straight);
        const many = input.straight ? 1 : Math.min(240, Math.max(24, points.length * 20));
        const base = data.aAhead.length / 3;
        for (let i = 0; i <= many; i += 1) {
          const u = i / many;
          const here = road.at(u);
          const [back, on] = [road.at(u - 0.004), road.at(u + 0.004)];
          const step = length(back, on) || 1;
          const ahead = [0, 1, 2].map(k => (on[k]! - back[k]!) / step) as V3;
          if (away > 0) {
            // 离开中线的方向：起头取一个和前进方向垂直的，往后跟着路一点点转。每个点各取各的，路一竖起来就跳到另一边，线上打一个折
            const way = new three.Vector3(...ahead);
            if (!aside.lengthSq()) aside.set(...(Math.abs(ahead[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0]) as V3).cross(way);
            aside.addScaledVector(way, -aside.dot(way)).normalize();
            const [side, over] = [aside.clone(), way.clone().cross(aside)];
            const turn = angle + u * (pick - 0.5) * 2;
            const far = away * (0.55 + 0.45 * u);
            side.multiplyScalar(Math.cos(turn) * far).addScaledVector(over, Math.sin(turn) * far);
            here[0] += side.x; here[1] += side.y; here[2] += side.z;
          }
          for (const edge of [-1, 1]) {
            data.position.push(...here);
            data.aAhead.push(...ahead);
            data.aSpan.push(from, from + road.length, total, pick);
            data.aEdge.push(edge, from + road.length * u, i === 0 ? -1 : i === many ? 1 : 0, order);
            data.aTint.push(...tint);
          }
          if (i > 0) index.push(base + i * 2 - 2, base + i * 2 - 1, base + i * 2, base + i * 2, base + i * 2 - 1, base + i * 2 + 1);
        }
        from += road.length;
      }
    }
  });
  const geometry = new three.BufferGeometry();
  for (const [name, values] of Object.entries(data)) {
    geometry.setAttribute(name, new three.BufferAttribute(new Float32Array(values), name === 'aSpan' || name === 'aEdge' ? 4 : 3));
  }
  geometry.setIndex(index);
  const uniforms = {
    ...air.uniforms, uNoise: {value: noise as THREE.Texture}, uHeight: {value: 1080}, uMoved: {value: new three.Vector2()}, uAlpha: {value: 1},
    uReach: {value: new three.Vector3(1, 0, input.stagger ?? 0)}, uGap: {value: gap}, uWidth: {value: input.width * 0.5},
    uHalo: {value: input.halo ?? 1}, uSolid: {value: input.solid ?? 0},
  };
  const material = new three.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: three.DoubleSide,
    blending: three.CustomBlending, blendSrc: three.OneFactor, blendDst: three.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec3 aAhead; attribute vec4 aSpan; attribute vec4 aEdge; attribute vec3 aTint;
      uniform float uHeight; uniform float uWidth; uniform vec2 uMoved; uniform float uTime; uniform float uGap; uniform vec4 uAir;
      varying vec4 vSpan; varying vec4 vAt; varying vec3 vTint; varying float vWorldY;
      void main(){
        float scale = length(modelMatrix[0].xyz);
        vec4 mv = viewMatrix*modelMatrix*vec4(position, 1.);
        vec3 ahead = normalize(mat3(viewMatrix)*mat3(modelMatrix)*aAhead);
        float far = max(-mv.z, 1e-3);
        float pixels = uHeight*.5*projectionMatrix[1][1]/far;          // 一个世界单位占多少像素
        float grow = max(1., .8/(uWidth*scale*pixels));                // 细过一个像素就不再变细，改成变暗，免得闪
        float half_ = uWidth*scale*grow*7.;
        vec3 side = cross(ahead, normalize(mv.xyz));
        side = length(side) > 1e-4 ? normalize(side) : vec3(1., 0., 0.);
        ${wisp ? 'mv.xyz += side*sin((aEdge.y - (uMoved.x + uMoved.y*uTime)*.7)*3.1/uGap + aSpan.w*40.)*uWidth*scale*2.5*(aEdge.y/aSpan.z);' : ''}
        mv.xyz += side*aEdge.x*half_ + ahead*aEdge.z*half_;
        gl_Position = projectionMatrix*mv;
        // 贴着桌面、墙面走时，柔光有一半会陷进去。把远近往镜头这边挪一点，只有真挡在前面的东西才挡得住它
        float lift = min(half_, far*.5);
        vec4 near_ = projectionMatrix*vec4(mv.xy, mv.z + lift, 1.);
        gl_Position.z = near_.z/near_.w*gl_Position.w;
        vSpan = aSpan;
        vAt = vec4(aEdge.x, aEdge.y + aEdge.z*half_/scale, half_/scale, aEdge.w);
        vTint = aTint*min(1., 1./grow)*exp(-uAir.x*far)*smoothstep(0., half_*1.5, far);   // 贴到镜头上时淡掉
        vWorldY = (modelMatrix*vec4(position, 1.)).y;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise; uniform vec3 uReach; uniform float uAlpha; uniform vec2 uMoved; uniform float uTime; uniform float uGap; uniform float uHalo; uniform float uSolid; uniform vec2 uMirror;
      varying vec4 vSpan; varying vec4 vAt; varying vec3 vTint; varying float vWorldY;
      ${DICE_GLSL}
      float pick(float x){ return dice(vec2(floor(mod(x + .5, ${around.toFixed(1)})), floor(vSpan.w*4096.))).x; }   // 加半格再取余，正好整圈的那一粒才不会算成两样
      void main(){
        if (uMirror.x > .5 && vWorldY < uMirror.y) discard;
        vec2 grown = clamp(uReach.xy*(1. + uReach.z) - vAt.w*uReach.z, 0., 1.)*vSpan.z;
        float low = max(vSpan.x, grown.y), high = min(vSpan.y, grown.x);
        if (high <= low) discard;
        float s = clamp(vAt.y, low, high), moved = uMoved.x + uMoved.y*uTime;
        float past = (vAt.y - s)/vAt.z;                                  // 超出两头多少，用来画圆头
        float r = length(vec2(vAt.x, past));
        if (r >= 1.) discard;
        float head = uReach.x < 1. ? exp(-(high - s)/(vAt.z*.8))*step(grown.x, vSpan.y) : 0.;   // 正在往前长的那一头更亮
        float core, halo;
        ${{
          light: /* glsl */ `
        core = exp(-r*r*60.);
        halo = pow(1. - r, 3.)*(.85 + .3*texture2D(uNoise, vec2((s - moved)/uGap*.06, vSpan.w)).g);
        float along = 1. + head;`,
          beads: /* glsl */ `
        // 每粒前面一颗圆的，后面一条细尾巴。尾巴要是宽着收尖，看着就成了反着指的箭头
        float x = (s - moved)/uGap - vSpan.w, next = ceil(x), near = floor(x + .5);
        float ball = length(vec2(vAt.x, past + abs(x - near)*uGap/vAt.z)), size = .7 + .6*pick(near);
        float tail = exp(-(next - x)*uGap/vAt.z*2.2)*(.7 + .6*pick(next));
        core = exp(-ball*ball*42.)*1.6*size + exp(-r*r*170.)*(.1 + .8*tail);
        halo = pow(max(1. - ball, 0.), 3.)*size + pow(1. - r, 4.)*(.05 + .3*tail);
        float along = 1. + head*.6;`,
          wisp: /* glsl */ `
        float x = (s - moved*(.8 + .5*vSpan.w))/uGap;
        float streak = smoothstep(.42, .8, texture2D(uNoise, vec2(x*.13 + vSpan.w*7., vSpan.w*3.)).r);
        core = exp(-r*r*16.)*streak*.5;
        halo = pow(1. - r, 2.)*streak*.35;
        float along = smoothstep(0., .22, s/vSpan.z)*smoothstep(0., .3, 1. - s/vSpan.z)*(uReach.x < 1. ? smoothstep(0., .2, (high - s)/vSpan.z) : 1.);`,
        }[input.kind]}
        halo *= uHalo*.22;
        float peak = max(vTint.r, max(vTint.g, vTint.b));
        vec3 color = (mix(vTint, vec3(peak), .45*(1. - uSolid))*core + vTint*halo)*along*uAlpha;   // 芯偏白、外圈才是本色，这样才像在发光
        gl_FragColor = vec4(color, min((core + halo)*along, 1.)*uAlpha*uSolid);
      }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const speed = input.speed ?? gap * 1.2;
  return {
    mesh,
    /**
     * reach：头走到哪；tail：尾巴收到哪，两个一起往前就是一小段光飞过去；alpha：多亮。
     * moved：一共流过去多远，要停下来、变快，或者镜头跟着某一粒走时自己算（第一条线上离起点 moved 的地方正好有一粒）；不写就按 speed 匀速流
     */
    update({reach = 1, tail = 0, alpha = 1, height, moved}: {reach?: number; tail?: number; alpha?: number; height: number; moved?: number}) {
      mesh.visible = alpha > 0.001 && reach > tail;
      uniforms.uReach.value.x = reach;
      uniforms.uReach.value.y = tail;
      uniforms.uAlpha.value = alpha;
      uniforms.uHeight.value = height;
      uniforms.uMoved.value.set(moved ?? 0, moved === undefined ? speed : 0);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
