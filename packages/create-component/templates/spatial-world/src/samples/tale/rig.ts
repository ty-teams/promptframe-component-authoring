/**
 * 镜头：看着哪一点、离多远、从哪个方向看，四样各走各的曲线，远近按倍数走。
 * 世界跟着缩放，镜头离看着的那一点永远是 1，所以从一座山扎进一页纸，雾、影子和裁切都不用改。
 *
 * 正俯视也能用：方向用方位角和高度角写，画面的上方由它们直接算出来，不会在头顶翻跟头。
 */
import type * as THREE from 'three';
import {add, curve, curve3, scale, type V3} from '../../stage/maths';
import type {CameraPose} from '../../stage/types';

export type Key = {
  at: number;
  /** 看着哪一点 */
  focus: V3;
  /** 离它多远 */
  far: number;
  /** 镜头在它的哪一边：0 在正前方（+z），90 在右边；el 是高度角，90 是正俯视。单位度 */
  az: number;
  el: number;
  fov: number;
  roll?: number;
};

const RAD = Math.PI / 180;
/** 从看着的那一点指向镜头 */
export const side = (az: number, el: number): V3 => [Math.sin(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD), Math.cos(az * RAD) * Math.cos(el * RAD)];
const above = (az: number, el: number): V3 => [-Math.sin(az * RAD) * Math.sin(el * RAD), Math.cos(el * RAD), -Math.cos(az * RAD) * Math.sin(el * RAD)];
const across = (az: number): V3 => [Math.cos(az * RAD), 0, -Math.sin(az * RAD)];

/** 已知眼睛和看着的点，换算成一行机位 */
export function keyFrom(at: number, eye: V3, focus: V3, fov: number, roll = 0, near = 0): Key {
  const [x, y, z] = [eye[0] - focus[0], eye[1] - focus[1], eye[2] - focus[2]];
  const far = Math.hypot(x, y, z);
  let az = Math.atan2(x, z) / RAD;
  while (az - near > 180) az -= 360;
  while (az - near < -180) az += 360;
  return {at, focus, far, az, el: Math.asin(y / far) / RAD, fov, roll};
}

export function createOrbit(keys: Key[]) {
  const at = keys.map(key => key.at);
  const focus = curve3(
    at,
    keys.map(key => key.focus),
  );
  const far = curve(
    at,
    keys.map(key => Math.log(key.far)),
  );
  const az = curve(
    at,
    keys.map(key => key.az),
  );
  const el = curve(
    at,
    keys.map(key => key.el),
  );
  const roll = curve(
    at,
    keys.map(key => key.roll ?? 0),
  );
  const fov = curve(
    at,
    keys.map(key => key.fov),
  );
  const farAt = (t: number) => Math.exp(far(t));
  return {
    focusAt: focus,
    farAt,
    cameraAt(t: number, seenFrom = t): CameraPose {
      const small = 1 / farAt(seenFrom);
      const [a, e, r] = [az(t), el(t), roll(t) * RAD];
      const home = focus(seenFrom);
      const look = scale(add(focus(t), scale(home, -1)), small);
      const eye = add(look, scale(side(a, e), farAt(t) * small));
      const up = add(scale(above(a, e), Math.cos(r)), scale(across(a), Math.sin(r)));
      return {eye, look, up, fov: fov(t), near: 0.012, far: 260};
    },
    /** 把这个世界摆到镜头面前 */
    place(t: number, group: THREE.Object3D) {
      const small = 1 / farAt(t);
      group.scale.setScalar(small);
      group.position.set(...scale(focus(t), -small));
    },
  };
}
export type Orbit = ReturnType<typeof createOrbit>;
