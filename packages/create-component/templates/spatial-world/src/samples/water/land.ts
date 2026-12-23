/** 山河的网格和材质。 */
import type * as THREE from 'three';
import {PALETTE} from './story';
import {AIR_GLSL, type Air} from '../../stage/air';
import {CONTOUR_GLSL, GROWTH_GLSL, type createContour} from './contour';
import {LAND, type Terrain} from './terrain';
import {riverX} from './river';

type Three = typeof THREE;

export function createLand(three: Three, terrain: Terrain, noise: THREE.Texture, air: Air, contour: ReturnType<typeof createContour>) {
  const {halfX, zNear, zFar, columns, rows} = LAND;

  // ---------- 贴图 ----------
  const map = (data: Uint8Array) => {
    const texture = new three.DataTexture(data, columns, rows, three.RGBAFormat);
    texture.magFilter = three.LinearFilter;
    texture.minFilter = three.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  };
  const normalMap = map(terrain.normals);
  const shadowMap = map(terrain.shadows);
  // 高度用半精度浮点：所有 WebGL2 设备都能线性采样，全精度浮点不一定行
  // r 是真实高度，g 是磨平后的高度（画等高线用）
  const half = new Uint16Array(columns * rows * 2);
  for (let i = 0; i < columns * rows; i += 1) {
    half[i * 2] = three.DataUtils.toHalfFloat(terrain.height[i]!);
    half[i * 2 + 1] = three.DataUtils.toHalfFloat(terrain.smooth[i]!);
  }
  const heightMap = new three.DataTexture(half, columns, rows, three.RGFormat, three.HalfFloatType);
  heightMap.magFilter = heightMap.minFilter = three.LinearFilter;
  heightMap.needsUpdate = true;

  // ---------- 网格 ----------
  // 横向的格子跟着河道走，靠近河的地方密、远处疏。镜头贴水飞时岸边够细，总面数又不大。
  const across = 440;
  const along = 460;
  const positions = new Float32Array((across + 1) * (along + 1) * 3);
  for (let j = 0; j <= along; j += 1) {
    const z = zNear + (zFar - zNear) * (j / along);
    const center = z < 0 ? riverX(-z) : 0;
    for (let i = 0; i <= across; i += 1) {
      const u = (i / across) * 2 - 1;
      const reach = u < 0 ? center + halfX : halfX - center;
      const x = center + Math.sign(u) * reach * (0.17 * Math.abs(u) + 0.83 * Math.abs(u) ** 2.6);
      const k = (j * (across + 1) + i) * 3;
      positions[k] = x;
      positions[k + 1] = terrain.heightAt(x, z);
      positions[k + 2] = z;
    }
  }
  const index = new Uint32Array(across * along * 6);
  for (let j = 0, k = 0; j < along; j += 1) {
    for (let i = 0; i < across; i += 1) {
      const a = j * (across + 1) + i;
      const c = a + across + 1;
      index.set([a, a + 1, c, a + 1, c + 1, c], k);
      k += 6;
    }
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(positions, 3));
  geometry.setIndex(new three.BufferAttribute(index, 1));

  const material = new three.ShaderMaterial({
    side: three.DoubleSide,
    uniforms: {
      ...air.uniforms, ...contour.uniforms,
      uNormalMap: {value: normalMap}, uShadowMap: {value: shadowMap}, uNoise: {value: noise}, uHeightMap: {value: heightMap},
      uInk: {value: new three.Vector3(...PALETTE.ink)},
    },
    vertexShader: /* glsl */ `
      ${GROWTH_GLSL}
      varying vec3 vWorld; varying float vHeight; varying float vGrown;
      void main(){
        vec3 p = position;
        vHeight = p.y;
        vGrown = risen(length(p.xz));
        // 没长出来的地方沉在水面以下一点点，所以看到的是平静的水
        if (p.y > 0.) p.y = p.y*vGrown - .06*(1. - vGrown);
        vWorld = p;
        gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${AIR_GLSL}
      ${CONTOUR_GLSL}
      uniform sampler2D uNormalMap; uniform sampler2D uShadowMap; uniform sampler2D uNoise; uniform sampler2D uHeightMap;
      uniform vec3 uInk;
      varying vec3 vWorld; varying float vHeight; varying float vGrown;
      void main(){
        if (uMirror.x > .5 && vWorld.y < -.005) discard;      // 倒影里不该看到水下的地面
        vec2 at = vec2((vWorld.x + ${halfX.toFixed(1)})/${(halfX * 2).toFixed(1)}, (${zNear.toFixed(1)} - vWorld.z)/${(zNear - zFar).toFixed(1)});
        vec3 n = texture2D(uNormalMap, at).xyz*2. - 1.;
        n = normalize(vec3(n.x*vGrown, n.y, n.z*vGrown));
        vec3 shade = texture2D(uShadowMap, at).rgb;
        float steep = 1. - n.y;
        float eyeFar = length(vWorld - cameraPosition);

        // 近处补细节：平地按俯视铺噪声，崖壁按侧面铺，免得拉出竖条
        vec2 flatUv = vWorld.xz*.55;
        vec2 sideUv = vec2(vWorld.x + vWorld.z, vWorld.y*1.7)*.6;
        float wall = smoothstep(.25, .5, steep);
        vec4 grain = mix(texture2D(uNoise, flatUv), texture2D(uNoise, sideUv), wall);
        vec4 fine = mix(texture2D(uNoise, flatUv*5.3), texture2D(uNoise, sideUv*4.1), wall);
        vec4 broad = texture2D(uNoise, vWorld.xz*.035);
        float near = exp(-eyeFar*.05);
        n = normalize(n + (vec3(grain.r + fine.r, .9, grain.g + fine.g) - vec3(1., .9, 1.))*(.4 + .75*wall)*mix(.45, 1., near));

        // 材质：崖壁是岩石，缓坡是林草，高处积雪，水边是湿的
        float strata = texture2D(uNoise, vec2(vWorld.x*.02 + vWorld.z*.015, vWorld.y*.42 + broad.r*.6)).g;
        vec3 rock = mix(vec3(.03, .034, .042), vec3(.23, .2, .175), smoothstep(.2, .85, strata*.6 + fine.b*.3 + grain.g*.25));
        vec3 wood = mix(vec3(.007, .016, .013), vec3(.062, .076, .036), smoothstep(.25, .95, grain.g*.6 + fine.b*.55));
        wood = mix(wood, vec3(.115, .098, .05), smoothstep(.52, .8, broad.g)*.6);
        float green = (1. - smoothstep(.2, .42, steep + (grain.r - .5)*.3))*(1. - smoothstep(3.6, 5.6, vWorld.y + (broad.b - .5)*3.));
        vec3 albedo = mix(rock, wood, green);
        float snow = smoothstep(5.2, 7.2, vWorld.y + (grain.r - .5)*2.4)*(1. - smoothstep(.34, .56, steep + (fine.g - .5)*.2));
        albedo = mix(albedo, vec3(.72, .78, .88), snow);
        float wet = 1. - smoothstep(.02, .16, vWorld.y + (grain.g - .5)*.1);
        albedo *= 1. - .62*wet;

        // 光：直射光带山脊影子，天光从上方来，天边的暖光从侧面擦过
        float sunSlope = uSun.y/max(length(uSun.xz), .01);
        float lit = smoothstep(-.05, .06, sunSlope - shade.r*vGrown + .02);
        float facing = max(dot(n, uSun), 0.);
        vec3 light = uSunColor*facing*lit*1.7;
        light += (uZenith*4.2 + uHorizon*.9)*(.42 + .58*n.y)*shade.g;
        vec3 sunSide = normalize(vec3(uSun.x, .12, uSun.z));
        light += (uHorizon*.55 + uGlow*.3)*max(dot(n, sunSide)*.7 + .3, 0.)*shade.g*.75;
        vec3 color = albedo*light;
        // 逆光时草木和雪的边缘会透亮
        vec3 view = normalize(cameraPosition - vWorld);
        color += uSunColor*lit*pow(1. - max(dot(n, view), 0.), 3.)*max(dot(-view, uSun), 0.)*(.06*green + .1*snow)*1.6;

        // 刚长出来时是深色的面加发亮的等高线，然后材质显出来
        float d = length(vWorld.xz);
        float shown = smoothstep(0., 1., clamp((uMaterial - d)/(6. + d*.5), 0., 1.));
        vec3 ink = uInk*(1. + 2.2*max(n.y*.4 + dot(n, sunSide), 0.)) + skyColor(reflect(-view, n))*.05;
        // 刚冒出水面的地先和湖水一样暗，再慢慢亮起来。湖边很平，不这样做会整片一下子蹦出来
        float fresh = smoothstep(.55, 1., vGrown);
        color = mix(ink*mix(.35, 1., fresh), color, shown);
        if (uLine > .001) {
          float h = texture2D(uHeightMap, at).g;
          color += uLineColor*contourLine(vWorld.xz, h, bent(length(vWorld.xz)))*uLine*(1. - .75*shown)*mix(.35, 1., fresh);
        }
        gl_FragColor = vec4(throughAir(color, cameraPosition, vWorld), 1.);
      }`,
  });
  const mesh = new three.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh, material, heightMap, shadowMap,
    dispose() {
      geometry.dispose();
      material.dispose();
      normalMap.dispose();
      shadowMap.dispose();
      heightMap.dispose();
    },
  };
}
