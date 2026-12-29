/** 一盏马灯：油壶、玻璃罩、两边的管子、提梁。原点在提梁顶上，往下挂。 */
import type * as THREE from 'three';
import {hex, seededRandom, type V3} from '../../stage/maths';
import {createSolids} from '../../stage/solids';
import type {Stage} from '../../stage/types';
import {createWorkshop, skins, type Skin} from '../../stage/workshop';

/** 火苗比提梁低多少 */
export const FLAME = -0.232;

export function createLantern(stage: Stage) {
  const {three, air} = stage;
  const shop = createWorkshop(stage, {size: 0.3});
  const tin: Skin = {...skins.paint(hex('#3d4a3c')), rough: 0.42}, brass = skins.brass([0.55, 0.34, 0.12]), wire = skins.steel([0.3, 0.27, 0.23]);
  shop.turned([[0.066, -0.36], [0.076, -0.352], [0.076, -0.318], [0.06, -0.3], [0.03, -0.292]], tin);
  shop.turned([[0.03, -0.294], [0.033, -0.284], [0.026, -0.27], [0.02, -0.262]], brass);
  shop.turned([[0.03, -0.145], [0.046, -0.142], [0.044, -0.132], [0.027, -0.118], [0.031, -0.108], [0.026, -0.094], [0.01, -0.088]], tin);
  for (const s of [-1, 1]) {
    shop.tube([[s * 0.068, -0.325, 0], [s * 0.083, -0.28, 0], [s * 0.081, -0.19, 0], [s * 0.066, -0.128, 0], [s * 0.034, -0.118, 0]], 0.0062, tin);
    shop.tube([[s * 0.081, -0.2, 0.001], [s * 0.074, -0.09, 0.001], [s * 0.045, -0.02, 0.001], [0, 0, 0.001]], 0.0022, wire);
  }
  const body = shop.build({wear: 0.9, grime: 0.5});
  const flame = createSolids(stage, {
    geometry: new three.LatheGeometry([[0, 0], [0.55, 0.1], [0.8, 0.26], [0.72, 0.44], [0.4, 0.7], [0.14, 0.9], [0, 1]].map(([x, y]) => new three.Vector2(x!, y!)), 20),
    color: [0, 0, 0], surface: 'albedo = vec3(0.); glow = mix(vec3(9., 2.6, .45), vec3(17., 9.5, 3.2), smoothstep(.95, .25, vLocal.y));',
  });
  flame.mesh.userData.depth = undefined;
  // 玻璃罩：只看得见两边的亮边和火映在上面的一片暖
  const glass = new three.ShaderMaterial({
    transparent: true, depthWrite: false, side: three.DoubleSide, blending: three.AdditiveBlending, uniforms: {...air.uniforms, uGlow: {value: 1}},
    vertexShader: 'varying vec3 vN; varying vec3 vP; varying float vY; void main(){ vec4 p = modelMatrix*vec4(position, 1.); vP = p.xyz; vY = position.y; vN = mat3(modelMatrix)*normal; gl_Position = projectionMatrix*viewMatrix*p; }',
    fragmentShader: /* glsl */ `uniform float uGlow; varying vec3 vN; varying vec3 vP; varying float vY;
      void main(){ float rim = 1. - abs(dot(normalize(vN), normalize(cameraPosition - vP))); gl_FragColor = vec4(vec3(1., .5, .17)*uGlow*(.05 + .5*pow(rim, 3.) + .10*exp(-pow((vY + .22)/.03, 2.))), 1.); }`,
  });
  const globe = new three.Mesh(new three.LatheGeometry([[0.03, -0.266], [0.043, -0.25], [0.051, -0.225], [0.05, -0.195], [0.041, -0.165], [0.033, -0.143]].map(([x, y]) => new three.Vector2(x!, y!)), 40), glass);
  globe.renderOrder = 6;
  return {
    meshes: [body.mesh, flame.mesh, globe],
    /** 挂在哪，歪了多少，火多旺 */
    hang(at: V3, lean: number, bright: number) {
      body.place(0, at, [1, 1, 1], [0, 0, lean]);
      body.commit();
      flame.place(0, [at[0] + 0.254 * Math.sin(lean), at[1] - 0.254 * Math.cos(lean), at[2]], [0.0085, 0.036 * bright, 0.0085], [0, 0, lean * 0.3]);
      flame.commit();
      globe.position.set(...at);
      globe.rotation.z = lean;
      glass.uniforms.uGlow!.value = bright;
    },
    dispose() { body.dispose(); flame.dispose(); glass.dispose(); globe.geometry.dispose(); },
  };
}

/** 绕着灯飞的几只蛾子：各转各的圈，时近时远，翅膀扇得快 */
export function createMoths(stage: Stage, count = 5) {
  const {three} = stage, random = seededRandom(stage.seed + 31);
  const wing = new three.BufferGeometry();   // 一片翅膀，根在原点，朝 +x 张开
  wing.setAttribute('position', new three.Float32BufferAttribute([0, 0, -0.45, 0.95, 0, -0.75, 1, 0, 0.05, 0.62, 0, 0.55, 0, 0, 0.5], 3));
  wing.setAttribute('normal', new three.Float32BufferAttribute(Array.from({length: 5}, () => [0, 1, 0]).flat(), 3));
  wing.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4]);
  const wings = createSolids(stage, {geometry: wing, count: count * 2, color: hex('#b9a582'), roughness: 1, through: [0.3, 0.22, 0.12], deep: 0.01});
  (wings.mesh.material as THREE.ShaderMaterial).side = three.DoubleSide;
  wings.mesh.userData.depth = undefined;
  const own = Array.from({length: count}, () => Array.from({length: 6}, random) as [number, number, number, number, number, number]);
  return {
    mesh: wings.mesh, dispose: wings.dispose,
    update(lamp: V3, t: number) {
      own.forEach(([a, b, c, d, e, f], i) => {
        const at = (s: number): V3 => {
          const far = 0.13 + 0.26 * b + 0.09 * Math.sin(s * (0.6 + 0.5 * c) + f * 6), u = s * (1.2 + 1.3 * d) * (e < 0.5 ? 1 : -1) + a * 6.28;
          return [lamp[0] + far * Math.cos(u) + 0.03 * Math.sin(s * 6.7 + c * 6), lamp[1] + 0.02 + 0.17 * Math.sin(s * (1.5 + b) + e * 6) + 0.03 * Math.sin(s * 8.3 + a * 6), lamp[2] + far * Math.sin(u) + 0.03 * Math.sin(s * 5.9 + d * 6)];
        };
        const [here, next] = [at(t), at(t + 0.03)], heading = Math.atan2(-(next[0] - here[0]), -(next[2] - here[2])), beat = Math.sin(t * (41 + 9 * f) + a * 20), size = 0.0095 + 0.005 * e;
        for (const s of [0, 1]) wings.place(i * 2 + s, here, [size * (s ? 1 : -1), size, size], [0, heading, (s ? 1 : -1) * (0.25 + 0.95 * beat)]);
      });
      wings.commit();
    },
  };
}
