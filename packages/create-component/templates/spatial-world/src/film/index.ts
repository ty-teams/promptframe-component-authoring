/** 空台面：最少要写哪些东西，看这一个文件就够。 */
import {createPage} from '../stage/page';
import {plain} from '../stage/plain';
import {createShadow, createSolids} from '../stage/solids';
import {createText} from '../stage/text';
import {createShots, sunAt} from '../stage/timeline';
import type {Light, World} from '../stage/types';
import {shots, story} from './story';

/** 一盏白灯加均匀的环境光 */
const LIGHT: Light = {
  sun: sunAt(50, -140), sunColor: [0.5, 0.5, 0.5],
  zenith: [0.03, 0.03, 0.03], horizon: [0.12, 0.12, 0.12], glow: [0, 0, 0], fog: 0,
};

export const world: World = {
  story,
  look: plain(),
  createPath: timeline => ({timeline, cameraAt: createShots(timeline, shots), lightAt: () => LIGHT}),

  build(stage) {
    const {three} = stage;
    const table = createSolids(stage, {geometry: new three.BoxGeometry(600, 0.1, 600), color: [0.45, 0.45, 0.45], roughness: 0.95});
    table.place(0, [0, -0.05, 0]);
    const box = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), color: [0.6, 0.6, 0.6], roughness: 0.9});
    const shadow = createShadow(stage, [box], {center: [0, 0.5, 0], reach: 3});
    shadow.cover(table, box);
    const page = createPage(three);
    page.add(createText(three, {text: stage.words.note ?? '', size: 32, weight: 500, color: [0.02, 0.02, 0.02]}), 48, 660);
    const parts = [table, box, shadow, page];

    return {
      objects: [shadow.mesh, table.mesh, box.mesh, page.group],
      update(path, t) {
        box.place(0, [0, 0.5, 0], [1, 1, 1], [0, 0.4, 0]);
        box.commit();
        shadow.refresh();
        page.follow(path.cameraAt(t));
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};
