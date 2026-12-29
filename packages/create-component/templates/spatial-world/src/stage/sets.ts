/**
 * 布景多的片子用它：看的时候只搭要看的那一个，不用等全片搭完，网页会趁空闲把后面的先搭好。导出时一开始全搭好。
 *   const sets = createSets(stage, {sea: createSea, room: createRoom});      // 每个都写成 stage => ({objects, update, dispose})
 *   objects 里放 sets.group；update 里 sets.show(state.set).update(state, t)，别的布景自动藏起来；dispose 里 sets.dispose()
 */
import type * as THREE from 'three';
import {FRONT_LAYER} from './cinema';
import {setBuilder} from './maths';
import type {Stage} from './types';

type Built = {objects: THREE.Object3D[]; /** 光点和不能被抹糊的东西，用到时把 sets.front 放进返回值的 front */ front?: THREE.Object3D[]; resize?(width: number, height: number): void; dispose(): void};
type Makers = Record<string, (stage: Stage) => Built>;

let ahead = true;
/** 网页预览、本地预览和拍图先调一次：轮到哪个布景才搭哪个 */
export const buildOnDemand = () => { ahead = false; };

export function createSets<M extends Makers>(stage: Stage, makers: M) {
  const group = new stage.three.Group(), front = new stage.three.Group(), made = new Map<keyof M, {set: Built; group: THREE.Group; front: THREE.Group}>();
  const buildAs = setBuilder();
  let size: [number, number] | undefined;
  const get = (name: keyof M) => {
    let one = made.get(name);
    if (!one) {
      made.set(name, one = {set: buildAs(String(name), () => makers[name]!(stage)), group: new stage.three.Group(), front: new stage.three.Group()});
      one.group.add(...one.set.objects);
      group.add(one.group);
      if (one.set.front?.length) one.front.add(...one.set.front);
      one.front.traverse(object => object.layers.set(FRONT_LAYER));
      front.add(one.front);
      if (size) one.set.resize?.(...size);
    }
    return one;
  };
  if (ahead) for (const name of Object.keys(makers)) get(name);
  return {
    group, front,
    /** 只留这一个看得见 */
    show<K extends keyof M>(name: K) {
      const now = get(name);
      for (const one of made.values()) one.group.visible = one.front.visible = one === now;
      return now.set as ReturnType<M[K]>;
    },
    resize(width: number, height: number) {
      size = [width, height];
      for (const {set} of made.values()) set.resize?.(width, height);
    },
    dispose() { for (const {set} of made.values()) set.dispose(); },
  };
}
