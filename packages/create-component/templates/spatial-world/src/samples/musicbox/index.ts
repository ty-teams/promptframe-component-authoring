/** 把盒子、光、对焦和字装到一起。 */
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {ease, hex} from '../../stage/maths';
import {createPage} from '../../stage/page';
import {createSky} from '../../stage/sky';
import {createShadow} from '../../stage/solids';
import {createText} from '../../stage/text';
import type {World} from '../../stage/types';
import {createParts} from './parts';
import {createPath, type BoxPath} from './path';
import {air, story} from './story';

export const world: World<BoxPath> = {
  story,
  air,
  createPath,
  look: cinema<BoxPath>({
    grade: {...studio, exposure: 1.1, bloom: 0.35, bloomFrom: 1.4, vignette: 0.3, contact: 0.9, tone: 0.5, contrast: 1.08, shutter: 0.45},
    air,
    extras: () => ({focus: (path, t) => path.focusAt(t)}),
  }),
  build(stage) {
    const {three, noise, words} = stage;
    const parts = createParts(stage);
    const sky = createSky(three, noise, stage.air);
    const table = createFloor(stage, {color: [0.022, 0.014, 0.01], wet: 0.7, rough: 0.35});
    // 影子只框住盒子，镜头贴着零件看时才够细
    const shadow = createShadow(stage, parts.all, {center: [0, 4, 0], reach: 9, size: 4096, soft: 0.04});
    shadow.cover(table, ...parts.all);
    const page = createPage(three);
    const title = page.add(createText(three, {
      text: words.title ?? '', size: 72, color: hex('#fff1d8'), weight: 700, align: 'center', lineHeight: 1.32, spacing: 2, fit: 620,
    }), 360, 210);
    return {
      objects: [shadow.mesh, sky.mesh, table.mesh, ...parts.objects],
      front: [page.group], // 字不进景深
      update(path, t) {
        const {when} = path.timeline;
        parts.update(path, t);
        shadow.refresh();
        page.follow(path.cameraAt(t));
        title.show(1 - ease(when('hook', 0.6), when('hook', 0.74), t));
      },
      resize: table.setSize,
      dispose() { for (const part of [parts, sky, table, shadow, page]) part.dispose(); },
    };
  },
};
