/** 夜里的厨房和窗外：四处地方装到一起。 */
import type {Stage} from '../../stage/types';
import {createCan} from './can';
import {createFridge} from './fridge';
import {createKit, type createGlow} from './kit';
import {createKitchen} from './kitchen';
import {createOutside} from './outside';

export function createRoom(stage: Stage, glow: ReturnType<typeof createGlow>) {
  const kit = createKit(stage, glow);
  createFridge(stage, kit);
  createKitchen(stage, kit);
  const can = createCan(stage, kit);
  const {ridge} = createOutside(stage, kit);
  const {all, casts} = kit;
  return {
    objects: all.map(one => one.mesh), casts, receivers: all.filter(one => one !== ridge),
    update: can.update,
    dispose() { for (const one of all) one.dispose(); },
  };
}
