/**
 * 贴在画面上的一页版面：里面的东西永远正对镜头，镜头怎么动都不变。
 * 坐标按 720p 的像素写（横屏 1280×720，竖屏 720×1280），左上角是 (0, 0)，往右是 +x，往下是 -y。出 1080p 时自动放大。
 *
 *   const page = createPage(three);
 *   page.add(title, 80, 120);                 // 左边 80、基线在上边往下 120
 *   page.follow(path.cameraAt(t));            // 每帧 update 里调用一次
 *
 * page.group 要放进 objects。后加的盖在先加的上面，都画在世界里的东西前面，镜头怎么冲、对焦怎么虚，字都是清楚的；
 * 要刻在石头上、印在机柜上的字不进 page，直接摆 createText 的 mesh，它就跟着那样东西一起动、一起糊；
 * 要当底色、压在世界后面，用 createPage(three, {behind: true})，里面只放 block。
 */
import type * as THREE from 'three';
import {FRAMES} from './frame';
import type {CameraPose, V3} from './types';

/** 版面所在的图层。成像会补画它的（cinema.ts 第 4 步），主画面和水里的倒影就不画 */
export const PAGE_LAYER = 2;
let size: {width: number; height: number} = FRAMES.landscape, apart = false;
/** spatial.ts 建世界之前按 story.frame 定版面大小，并说好版面由不由成像补画，片子里不用管 */
export function setPageFrame(frame: {width: number; height: number}, pages = false) { size = frame; apart = pages; }

export function createPage(three: typeof THREE, {behind = false} = {}) {
  const {width: WIDTH, height: HEIGHT} = size;
  const group = new three.Group();
  group.userData.page = true;   // 换画面时拍的那张照片里不要字
  const camera = new three.PerspectiveCamera(), toPage = new three.Vector3(), back = new three.Quaternion();
  let near = 0;   // 离镜头一个单位远的地方，一个单位有几个像素
  const owned: {dispose(): void}[] = [];
  let order = behind ? -100 : 100;
  const lift = (mesh: THREE.Mesh) => {
    mesh.renderOrder = order += 1;
    mesh.frustumCulled = false;
    if (apart && !behind) mesh.layers.set(PAGE_LAYER);
    const material = mesh.material as THREE.Material;
    material.depthTest = false;
    material.depthWrite = false;
    material.transparent = !behind; // 透明的东西最后画，版面才盖得住世界
    group.add(mesh);
  };
  return {
    group, width: WIDTH, height: HEIGHT,
    /** 放一段字 */
    add<T extends {mesh: THREE.Mesh; dispose(): void}>(part: T, x: number, y: number): T {
      lift(part.mesh);
      part.mesh.position.set(x, -y, 0);
      owned.push(part);
      return part;
    },
    /** 放一块颜色。x、y 是左上角 */
    block(color: V3, x: number, y: number, width: number, height: number) {
      const geometry = new three.PlaneGeometry(1, 1).translate(0.5, -0.5, 0);
      const material = new three.MeshBasicMaterial({color: new three.Color(...color), toneMapped: false});
      const mesh = new three.Mesh(geometry, material);
      lift(mesh);
      const set = (nextX: number, nextY: number, nextWidth: number, nextHeight: number) => {
        mesh.position.set(nextX, -nextY, 0);
        mesh.scale.set(Math.max(nextWidth, 1e-4), Math.max(nextHeight, 1e-4), 1);
      };
      set(x, y, width, height);
      const part = {mesh, set, dispose() { geometry.dispose(); material.dispose(); }};
      owned.push(part);
      return part;
    },
    follow(pose: CameraPose) {
      camera.position.set(...pose.eye);
      camera.up.set(...pose.up);
      camera.lookAt(...pose.look);
      const away = Math.max(1, (pose.near ?? 0) * 2);   // 航拍的近裁面常在一米开外，版面得摆在它后面，不然整页被裁掉
      const scale = (2 * away * Math.tan((pose.fov * Math.PI) / 360)) / HEIGHT;
      near = away / scale;
      group.quaternion.copy(camera.quaternion);
      group.scale.setScalar(scale);
      group.position.set((-WIDTH / 2) * scale, (HEIGHT / 2) * scale, -away).applyQuaternion(camera.quaternion).add(camera.position);
    },
    /** 世界里的一点落在版面的哪里：[x, y, 那里一个单位有几个像素]。字要粘到东西上、线要牵到东西上，就每帧把 mesh.position 摆到 (x, -y)。先 follow 再问 */
    find(point: V3): V3 {
      const at = toPage.set(...point).sub(camera.position).applyQuaternion(back.copy(camera.quaternion).invert()), k = near / Math.max(-at.z, 1e-6);
      return [WIDTH / 2 + at.x * k, HEIGHT / 2 - at.y * k, k];
    },
    dispose() { for (const part of owned) part.dispose(); },
  };
}
