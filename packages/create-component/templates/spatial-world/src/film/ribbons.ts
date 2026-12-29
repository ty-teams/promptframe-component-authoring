/** 贯穿全片的那几条丝带：弹珠芯里的三片是它，钻进去绕着飞的是它，最后挂在天上的极光还是它。 */
import {mix, softEase, type V3} from '../stage/maths';
import {AIR_GLSL, DICE_GLSL} from '../stage/air';
import type {Stage} from '../stage/types';

/** 三种颜色，三幕共用：翠绿、湖蓝、紫 */
export const COLORS: V3[] = [[0.03, 0.72, 0.36], [0.04, 0.4, 0.95], [0.62, 0.12, 0.85]];
/** 丝带们大致以哪里为中心、有多高。最后一幕把同一处放到天上去 */
export const HANGING = {at: [0, 9, -140] as V3, size: 20};

/** 第 k 条在 z 处：正中在哪、往哪边展开、展多宽。近处绕着正中拧，远处慢慢立直，像挂下来的帘子 */
function strip(k: number, z: number): {at: V3; wide: V3} {
  const loose = softEase(-20, -120, z), turn = (z + 60) * 0.045 * (1 - loose) + k * 1.257 * (1 - loose), away = mix(9.5, 0, loose);
  const [c, s] = [Math.cos(turn), Math.sin(turn)], half = mix(3.4, 11 + 3 * Math.sin(k * 2.1), loose);
  const spread = [-46, -17, 6, 27, 58][k]!;
  return {
    at: [c * away + loose * (spread + 11 * Math.sin(z * 0.031 + k * 1.9) + 5 * Math.sin(z * 0.083 + k)), s * away + loose * (15 + 4 * Math.sin(k * 3.7)), z],
    wide: [mix(-s * half, half * 0.12, loose), mix(c * half, half, loose), 0],
  };
}

/** glass 是玻璃时几成、极光时几成，两幕各给各的，换的那一下是一样的数 */
export function createRibbons({three, air, noise}: Stage) {
  const long = 420, across = 14, count = 5, position: number[] = [], where: number[] = [], index: number[] = [];
  for (let k = 0; k < count; k += 1) for (let i = 0; i <= long; i += 1) {
    const z = mix(34, -250, i / long), {at, wide} = strip(k, z);
    for (let j = 0; j <= across; j += 1) {
      const v = (j / across) * 2 - 1, n = position.length / 3;
      position.push(at[0] + wide[0] * v, at[1] + wide[1] * v, at[2]);
      where.push(-z, v * 0.5 + 0.5, k);
      if (i < long && j < across) index.push(n, n + 1, n + across + 1, n + 1, n + across + 2, n + across + 1);
    }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aWhere', new three.Float32BufferAttribute(where, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const uniforms = {...air.uniforms, uNoise: {value: noise}, uAurora: {value: 0}, uColors: {value: COLORS.map(color => new three.Vector3(...color))}};
  const material = new three.ShaderMaterial({
    uniforms, side: three.DoubleSide, transparent: true, depthWrite: false, blending: three.CustomBlending, blendSrc: three.OneFactor, blendDst: three.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec3 aWhere; uniform float uTime; varying vec3 vWhere; varying vec3 vWorld; varying vec3 vFace;
      void main(){
        vWhere = aWhere; vFace = normal;
        float far = smoothstep(30., 110., aWhere.x);
        vec3 p = position;
        p.x += (sin(aWhere.x*.07 - uTime*.9 + aWhere.z*2.)*2.2 + sin(aWhere.x*.19 + uTime*1.3 + aWhere.z)*.7)*(.15 + far)*(1.25 - aWhere.y*.6);   // 一直在慢慢飘
        vWorld = (modelMatrix*vec4(p, 1.)).xyz;
        gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL} ${DICE_GLSL}
      uniform sampler2D uNoise; uniform float uAurora; uniform vec3 uColors[3]; varying vec3 vWhere; varying vec3 vWorld; varying vec3 vFace;
      void main(){
        float s = vWhere.x, v = vWhere.y; int k = int(vWhere.z + .5);
        vec3 tint = uColors[int(mod(vWhere.z + .5, 3.))], other = uColors[int(mod(vWhere.z + 1.5, 3.))], view = normalize(vWorld - cameraPosition);
        vec3 n = normalize(vFace); if (dot(n, view) > 0.) n = -n;
        float side = 1. - abs(dot(n, view)), hem = smoothstep(0., .06, v)*smoothstep(1., .94, v);
        // 玻璃：一层层色线顺着长边走，斜着看最浓，边上一道亮
        float thread = texture2D(uNoise, vec2(s*.006, v*1.7 + vWhere.z*.37)).r, fine = texture2D(uNoise, vec2(s*.012, v*7.)).g;
        vec3 color = mix(tint, other, smoothstep(.45, .75, thread))*(.12 + 1.5*fine*fine);
        color *= color*.7 + .5;
        vec3 mirror = reflect(view, n), h = normalize(uSun - view);
        float gloss = pow(max(dot(n, h), 0.), 90.)*3. + pow(max(dot(n, h), 0.), 12.)*.25;
        vec3 glass = color*(uHorizon*2.2 + uSunColor*(.3 + 1.5*pow(max(dot(view, uSun), 0.), 3.)) + uZenith) + skyColor(mirror)*(.03 + .5*pow(side, 4.)) + uSunColor*gloss*.35;
        glass += (1. - hem)*(tint + .1)*(uHorizon + uSunColor*.2);
        float body = mix(.72, .97, pow(side, 1.5))*smoothstep(84., 34., length(vWorld - cameraPosition));
        // 极光：下沿最亮，往上散开变紫，一根根竖着的光在走
        float ray = texture2D(uNoise, vec2(s*.021 + uTime*.012, vWhere.z*.31)).g*.65 + texture2D(uNoise, vec2(s*.09 - uTime*.02, .4 + vWhere.z*.17)).b*.35;
        float wave = .35 + .65*smoothstep(.35, .75, texture2D(uNoise, vec2(s*.0035 - uTime*.028, vWhere.z*.23)).r);
        float tall = .3 + .75*ray, up = v/tall;
        float close_ = mix(1., smoothstep(62., 120., s), smoothstep(.6, 1., uAurora));                          // 头顶拧着的那一截，成了极光就散掉
        float light = close_*smoothstep(0., .13, v)*exp(-up*2.5)*(.35 + 1.5*ray*ray)*wave;
        vec3 sky = mix(vec3(.1, 1., .5), mix(vec3(.1, .45, 1.), vec3(.75, .16, .9), smoothstep(.25, .8, v)), smoothstep(.04, .5, v))*light*3.2*smoothstep(262., 200., s);
        sky += vec3(.9, .2, .5)*smoothstep(0., .02, v)*smoothstep(.05, .02, v)*wave*close_*.35;
        float gone = exp(-uAir.x*length(vWorld - cameraPosition));
        gl_FragColor = mix(vec4(mix(airColor(view), glass, gone)*body, body), vec4(sky, 0.), uAurora);
      }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return {mesh, uniforms, dispose() { geometry.dispose(); material.dispose(); }};
}
