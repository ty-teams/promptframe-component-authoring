/** 把厨房、空气、水汽和字装到一起。 */
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {clamp01, ease, hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createPage} from '../../stage/page';
import {createPoints} from '../../stage/points';
import {createSky} from '../../stage/sky';
import {createShadow} from '../../stage/solids';
import {createText} from '../../stage/text';
import type {World} from '../../stage/types';
import {createDust} from './dust';
import {CAN, createPath, type DewPath} from './path';
import {createGlow} from './kit';
import {createRoom} from './room';
import {createShafts} from './shafts';
import {air, story} from './story';

export const world: World<DewPath> = {
  story,
  air,
  createPath,
  look: cinema<DewPath>({
    grade: {...studio, exposure: 1.18, bloom: 0.15, vignette: 0.3, grain: 0.012, shutter: 0.45, contact: 0.75, rays: 0.35, tone: 0.8},
    air,
    extras: stage => ({
      volume: createShafts(stage),
      focus: (path, t) => path.focusAt(t),
      lens: (path, t) => {
        const pose = path.cameraAt(t);
        const m = path.moteAt(t);
        const away = Math.hypot(pose.eye[0] - m[0], pose.eye[1] - m[1], pose.eye[2] - m[2]);
        // 拉远以后也要找得到它：画面上至少有这么大
        const r = Math.max(path.radiusAt(t), away * Math.tan((pose.fov * Math.PI) / 360) * 0.0085);
        // light 是主角自己的冷光：夜里和天亮时太阳光的颜色差得很远，靠它才一直找得到
        return {position: m, radii: [r, r * mix(1, 0.86, clamp01((r - 0.03) / 0.1)), r], glint: path.glintAt(t), light: [1.5, 1.85, 2.4]};
      },
    }),
  }),
  build(stage) {
    const {three, noise, air: shared, words} = stage;
    const glow = createGlow(three);
    const room = createRoom(stage, glow);
    const sky = createSky(three, noise, shared);
    const floor = createFloor(stage, {
      color: [0.05, 0.055, 0.055], wet: 0.62, rough: 0.55,
      surface: `vec2 cell = floor(p/3.); vec2 q = abs(fract(p/3.) - .5)*3.; float gap = smoothstep(1.44, 1.48, max(q.x, q.y));
        albedo *= mix(.55, 1.35, mod(cell.x + cell.y, 2.)); albedo *= 1. - .7*gap; wet *= (1. - gap)*(.6 + .6*grain.r); rough = .35 + .5*grain.g;
        if (p.y < -7.2) { albedo = vec3(.01, .016, .012); wet = 0.; }`,
    });
    const shadow = createShadow(stage, room.casts, {center: [-4, 8, -1], reach: 19, size: 2048, soft: 0}); // 月光和朝阳都远，影子边处处一样清楚
    shadow.cover(floor, ...room.receivers);
    const dust = createDust(stage);
    // 同伴：从四周聚到罐子上
    const random = seededRandom(stage.seed + 77);
    const friends = createPoints(stage, {
      count: 420, color: [1.2, 1.4, 1.7], size: 0.0075, drift: 0.35, stagger: 0.8,
      place: () => {
        const a = -0.42 + (random() - 0.5) * 2.4;
        const out = 1.2 + random() * 1.6;
        const y = 0.25 + random() * 0.9;
        const at = (r: number, up: number): V3 => [CAN[0] + Math.sin(a) * r, CAN[1] + up, CAN[2] + Math.cos(a) * r];
        return {from: at(out, y + 0.6 + random() * 1.2), to: at(0.37, y)};
      },
    });
    const page = createPage(three);
    // 字底下垫两层深色，落在亮的地方也读得清
    const under = [[3, 4, 0.5], [-2, 5, 0.35]].map(([dx, dy, a]) => ({a: a!, text: page.add(createText(three, {
      text: words.title ?? '', size: 74, color: hex('#1a0d06'), weight: 700, align: 'center', lineHeight: 1.32, spacing: 2, fit: 600,
    }), 360 + dx!, 250 + dy!)}));
    const title = page.add(createText(three, {
      text: words.title ?? '', size: 74, color: hex('#fff3e0'), weight: 700, align: 'center', lineHeight: 1.32, spacing: 2, fit: 600,
    }), 360, 250);
    const pipe = page.add(createText(three, {text: words.pipe ?? '', size: 58, color: hex('#ffd9a8'), weight: 600, align: 'center', spacing: 10, fit: 500}), 360, 300);

    return {
      objects: [shadow.mesh, ...room.objects, floor.mesh, sky.mesh],
      front: [dust.points, friends.points, page.group], // 字和浮尘不进景深，浮尘自己算虚化
      update(path, t, height) {
        const {when} = path.timeline;
        const on = (a: number, b: number) => ease(a, b, t);
        glow.uMote.value.set(...path.moteAt(t));
        glow.uMoteOn.value = path.glintAt(t);
        glow.uHeat.value = path.heatAt(t);
        glow.uRim.value = path.rimAt(t);
        glow.uOpen.value = path.openAt(t);
        glow.uSoft.value = mix(0.2, 0.012, clamp01((path.cameraAt(t).eye[2] - 3) / 9)); // 贴着管子飞时，里面虚掉
        const wet = clamp01((t - when('can', 0.22)) / (when('want', 0.1) - when('can', 0.22)));
        room.update(wet, on(when('roam', 0.8), when('can', 0.3)) * (1 - on(when('want', 0.05), when('want', 0.35))));
        friends.update({
          travel: clamp01((t - when('can', 0.08)) / (when('can', 0.95) - when('can', 0.08))),
          alpha: on(when('can', 0), when('can', 0.18)) * (1 - on(when('can', 0.85), when('want', 0.05))) * 0.9, height,
        });
        dust.update(path.focusAt(t), height, path.heatAt(t), 1 - on(when('leaf', 0.2), when('leaf', 0.4)));
        shadow.refresh();
        page.follow(path.cameraAt(t));
        const shown = (1 - on(when('hook', 0.62), when('hook', 0.74)));
        title.show(shown);
        for (const one of under) one.text.show(shown * one.a);
        pipe.show(on(when('inside', 0.16), when('inside', 0.21)) * (1 - on(when('inside', 0.4), when('inside', 0.46))));
      },
      resize: floor.setSize,
      dispose() { for (const part of [room, sky, floor, shadow, dust, friends, page]) part.dispose(); },
    };
  },
};
