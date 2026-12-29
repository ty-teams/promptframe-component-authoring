/**
 * 水面（y = 0）：起伏、倒影、透光、闪光和太阳的光路。湖、河、岸边、要看清倒影的近水用它；镜头会升高、有船、看得见天边的大海用 sea.ts。
 *
 * 想要湖、河、涟漪这些变化，不用改本文件，传三段 GLSL 进来：
 *   - shape：改 open（0 平静，1 开阔）、depth（水深）、lit（受光）、near（平静处的波）、sparkle（闪光）
 *   - ripple：往 slope 上加水波，例如落水的圆波、船尾的波
 *   - paint：改最后的 color，例如岸边白沫、发亮的线
 * 例子见 samples/water/index.ts。
 */
import {AIR_GLSL, createWaveTexture} from './air';
import {LAMP_GLSL} from './lamps';
import {createMirror} from './mirror';
import type {Stage, V3} from './types';

export function createWater({three, air, noise, seed}: Stage, input: {
  deep: V3; shallow: V3;
  uniforms?: Record<string, {value: unknown}>;
  declare?: string; shape?: string; ripple?: string; paint?: string;
}) {
  const waves = createWaveTexture(three, seed + 5);
  const geometry = new three.PlaneGeometry(4200, 4200, 1, 1).rotateX(-Math.PI / 2);
  const mesh = new three.Mesh(geometry);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  const mirror = createMirror(three, air, mesh);
  const uniforms: Record<string, {value: unknown}> = {
    ...air.uniforms, ...mirror.uniforms, uNoise: {value: noise}, uWaves: {value: waves},
    uDeep: {value: new three.Vector3(...input.deep)}, uShallow: {value: new three.Vector3(...input.shallow)},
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
      ${air.lamps ? LAMP_GLSL : ''}
      uniform sampler2D uMirrorMap; uniform sampler2D uNoise; uniform sampler2D uWaves;
      uniform vec3 uDeep; uniform vec3 uShallow;
      varying vec3 vWorld; varying vec4 vMirror;
      vec2 wave(vec2 uv){ return texture2D(uWaves, uv).xy*2. - 1.; }
      ${input.declare ?? ''}
      void main(){
        vec2 p = vWorld.xz;
        vec3 ray = vWorld - cameraPosition;
        float far = length(ray);
        vec3 view = -ray/far;

        // ---------- 水波 ----------
        float open = 1., depth = 1.6, lit = 1., sparkle = 1.;
        vec2 near = (wave(p*.32 + uTime*vec2(.012, .02)) + wave(p.yx*.83 - uTime*vec2(.021, .013)))*.012;
        vec2 swell = wave(p*vec2(.045, .06) + uTime*vec2(.004, .012))*1.2 + wave(p*vec2(.17, .23) + uTime*vec2(-.012, .034)) + .7*wave(p*.71 + uTime*vec2(.03, .05));
        ${input.shape ?? ''}
        vec2 slope = mix(near, swell*.05, open)/(1. + far*.045);
        ${input.ripple ?? ''}
        vec3 n = normalize(vec3(-slope.x, 1., -slope.y));

        // ---------- 反射、透射 ----------
        float fresnel = .02 + .98*pow(1. - max(dot(n, view), 0.), 5.);
        vec2 mirrorUv = vMirror.xy/vMirror.w;
        vec2 bend = slope*vec2(1.1, 1.6)*(.35 + .65/(1. + far*.12));
        // 倒影怎么碎：近处看得清一道道浪，浪是横着的，就把倒影横着一段段错开；远处的浪小于一个像素，才上下抹开。近处也抹，会拉出一道道竖丝
        vec2 chop = (wave(vec2(p.x*.05, p.y*.34) + uTime*vec2(.008, .03))*.6 + wave(vec2(p.x*.17, p.y*1.1) - uTime*vec2(.015, .05))*.5)*smoothstep(4., 30., far)*mix(1., .2, smoothstep(80., 350., far));
        vec2 apart = bend + chop*vec2(.012, .03);
        float smear = .03*smoothstep(4., 30., far) + .26*smoothstep(60., 320., far);
        float shift = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
        vec3 mirror = vec3(0.);
        for (int i = 0; i < 8; i++) {
          float s = (float(i) + .5 + shift)/8. - .5;
          vec3 one = texture2D(uMirrorMap, clamp(mirrorUv + apart + vec2(s*(.01 + smear*.08)*smoothstep(4., 30., far), s*smear), .002, .998)).rgb;
          // 越远越不靠贴图里的日轮：它只有一个圆点，怎么拉都是一团光，远处的光路在下面另算。压亮要三个颜色一起压，各压各的，橙色会变成黄绿
          mirror += one*min(1., mix(6., 1., smoothstep(12., 60., far))/max(max(one.r, one.g), max(one.b, .001)));
          if (smear < .001) { mirror *= 8.; break; }
        }
        mirror /= 8.;
        vec3 body = mix(uShallow, uDeep, 1. - exp(-depth*5.));
        body = body*(uZenith*2.6 + uHorizon*.9 + uSunColor*.1*lit);
        // 逆光下浪尖透出一点青绿
        body += uShallow*uSunColor*.22*lit*pow(max(dot(-view, uSun), 0.), 3.)*clamp(slope.y*6. + .3, 0., 1.);
        vec3 color = mix(body, mirror, clamp(fresnel*1.02, 0., 1.));

        // 细碎的太阳闪光。镜像里已有太阳，这里补亚像素的小波面
        vec2 fineSlope = wave(p*1.9 + uTime*vec2(.05, .08)) + wave(p.yx*3.1 - uTime*vec2(.07, .04));
        vec3 fineN = normalize(vec3(-slope.x - fineSlope.x*.07, 1., -slope.y - fineSlope.y*.07));
        float glint = pow(max(dot(reflect(-view, fineN), uSun), 0.), 340.);
        color += uSunColor*glint*2.6*lit*sparkle*(1. - smoothstep(20., 130., far));

        // 远处的光路：要把太阳照进眼睛，波面得倾斜多少？倾斜越大，这样的波面越少，光就越暗
        vec3 halfway = normalize(view + uSun);
        vec2 needed = halfway.xz/halfway.y;
        float path = exp(-dot(needed, needed)/(2.*.013));
        float broken = mix(smoothstep(-.1, .9, fineSlope.x + swell.y*.5)*1.6, .8, smoothstep(30., 140., far));
        color += uSunColor*path*broken*.95*lit*smoothstep(12., 60., far);
        ${air.lamps ? `vec3 lampLit, lampGloss, lampBack, lampRoom;
        studioLight(vWorld, n, vec3(0., 1., 0.), view, .12, vec3(.02), lampLit, lampGloss, lampBack, lampRoom);
        color += (mix(uShallow, uDeep, .5)*lampLit + lampGloss)*1.7;` : ''}
        ${input.paint ?? ''}
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), 1.);
      }`,
  });
  mesh.material = material;

  return {
    mesh, uniforms, setSize: mirror.setSize,
    dispose() {
      geometry.dispose();
      material.dispose();
      waves.dispose();
      mirror.dispose();
    },
  };
}
