/** 最朴素的成像：场景是什么颜色，画面就是什么颜色。不调色、不加泛光、暗角、颗粒和运动模糊。 */
import {layPages} from './page';
import type {Look, Path} from './types';

export const plain = <P extends Path>(): Look<P> => Object.assign(() => (({three, root}) => {
  const scene = new three.Scene();
  const flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new three.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false, uniforms: {uScene: {value: null}},
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: /* glsl */ `uniform sampler2D uScene; varying vec2 vUv;
      void main(){ vec3 c = clamp(texture2D(uScene, vUv).rgb, 0., 1.);
        gl_FragColor = vec4(mix(c*12.92, 1.055*pow(c, vec3(1./2.4)) - .055, step(vec3(.0031308), c)), 1.); }`,
  });
  const quad = new three.Mesh(new three.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  return {
    render({renderer, color, target, camera, bare}: Parameters<ReturnType<ReturnType<Look<P>>>['render']>[0] & {bare?: boolean}) {
      material.uniforms.uScene!.value = color;
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, flat);
      if (!bare) layPages(renderer, root, camera, target);
      renderer.autoClear = autoClear;
    },
    dispose() { material.dispose(); quad.geometry.dispose(); },
  };
}) satisfies ReturnType<Look<P>>, {pages: true});
