/**
 * 会反光的地面：湿路面、打磨过的桌面、棚拍的台面。带倒影和影子，远处自然化进背景。
 * wet 是反光多少，rough 是倒影多糊。想画格线、道路、水渍，传 surface 改 albedo、wet、rough、glow。
 */
import type * as THREE from 'three';
import {AIR_GLSL, DETAIL_GLSL, GOBO_GLSL} from './air';
import {LAMP_GLSL} from './lamps';
import {createMirror} from './mirror';
import {SHADOW_GLSL} from './solids';
import type {Stage, V3} from './types';

export function createFloor({three, air, noise}: Stage, input: {
  color: V3; wet?: number; rough?: number; height?: number;
  declare?: string; surface?: string; uniforms?: Record<string, {value: unknown}>;
}) {
  const height = input.height ?? 0;
  // 切成小块：只用两个极大的三角形时，没有显卡会把地上的花纹和影子算偏几个像素，偶尔还会算错远近、闪一帧
  const geometry = new three.PlaneGeometry(4200, 4200, 48, 48).rotateX(-Math.PI / 2);
  const mesh = new three.Mesh(geometry);
  mesh.position.y = height;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  const mirror = createMirror(three, air, mesh, height);
  const uniforms: Record<string, {value: unknown}> = {
    ...air.uniforms, ...mirror.uniforms, uNoise: {value: noise},
    uColor: {value: new three.Vector3(...input.color)}, uWet: {value: input.wet ?? 0.5}, uRough: {value: input.rough ?? 0.4}, uHeight: {value: height},
    uShadowMap: {value: null as THREE.Texture | null}, uShadowMatrix: {value: new three.Matrix4()}, uShadowOn: {value: new three.Vector3()},
    ...input.uniforms,
  };
  const material = new three.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform mat4 uMirrorMatrix; varying vec3 vWorld; varying vec4 vMirror;
      void main(){ vWorld = (modelMatrix*vec4(position, 1.)).xyz; vMirror = uMirrorMatrix*vec4(vWorld, 1.);
        gl_Position = projectionMatrix*viewMatrix*vec4(vWorld, 1.); }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      ${SHADOW_GLSL}
      ${DETAIL_GLSL}
      ${GOBO_GLSL}
      ${air.lamps ? LAMP_GLSL : ''}
      uniform sampler2D uMirrorMap; uniform sampler2D uNoise; uniform vec3 uColor; uniform float uWet; uniform float uRough;
      varying vec3 vWorld; varying vec4 vMirror;
      ${input.declare ?? ''}
      void main(){
        vec2 p = vWorld.xz;
        vec3 ray = vWorld - cameraPosition;
        float far = length(ray);
        vec3 view = -ray/far;
        vec4 grain = texture2D(uNoise, p*.31), fine = texture2D(uNoise, p*2.3);
        vec3 albedo = uColor*(.75 + .5*fine.b), glow = vec3(0.);
        float wet = uWet, rough = uRough;
        ${input.surface ?? ''}
        { // 单独一层作用域，surface 里的变量名可以随便起
        float lit = sunlight(vWorld, vec3(0., 1., 0.))*throughGobo(vWorld);
        if (uShadowOn.z > 0.) lit = calm(lit);
        vec3 color = albedo*(uSunColor*max(uSun.y, 0.)*lit*1.7 + uZenith*4.2 + uHorizon*.9);${air.lamps ? `
        vec3 lampLit, lampGloss, lampBack, lampRoom;
        studioLight(vWorld, vec3(0., 1., 0.), vec3(0., 1., 0.), view, clamp(rough, .06, 1.), vec3(.04), lampLit, lampGloss, lampBack, lampRoom);
        color += albedo*lampLit*1.7;` : ''}
        // 倒影上下拉长：粗糙的地面就是这样把灯光拖成一条的
        vec2 uv = vMirror.xy/vMirror.w + (vec2(grain.g, fine.g) - .5)*rough*.03;
        float shift = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
        vec3 mirror = vec3(0.);
        for (int i = 0; i < 9; i++) {
          float s = (float(i) + .5 + shift)/9. - .5;
          mirror += min(texture2D(uMirrorMap, clamp(uv + vec2(s*rough*.02*(mod(float(i), 2.)*2. - 1.), s*rough*.22), .002, .998)).rgb, vec3(6.));
        }
        mirror /= 9.;
        float fresnel = .05 + .95*pow(1. - max(view.y, 0.), 4.);
        color = mix(color, mirror, clamp(fresnel*wet*1.5, 0., .92)) + glow;${air.lamps ? `
        color += lampGloss*1.7;` : ''}
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), 1.);
        }
      }`,
  });
  mesh.material = material;
  return {
    mesh, uniforms, setSize: mirror.setSize,
    dispose() {
      geometry.dispose();
      material.dispose();
      mirror.dispose();
    },
  };
}
