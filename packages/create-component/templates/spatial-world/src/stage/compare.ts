/**
 * 同一个镜头拍几版，并排画在一帧里，左上角标名字。挑机位、光、动作快慢时临时用，拍一张就能比，不用一版一版改、一版一版拍。
 * 在 src/world.ts 里把那一行换成下面这样，挑完换回来：
 *
 *   import {world as film} from './film';
 *   import {compare, nudge} from './stage/compare';
 *   export const world = compare(film, {
 *     A: film,                                                                   // 原来的
 *     B: path => ({cameraAt: nudge(path, {turn: 30, lift: 1.5})}),               // 绕着看的东西转 30 度，再抬高一个半单位
 *     'C 傍晚': path => ({lightAt: () => hourLight(18.2, 60)}),                   // path 里的任何一样都能换：机位、光、灯、片子自己加的动作
 *     D: {...film, look: cinema({grade: {...studio, exposure: 0.8}})},           // 成像、空气、整个世界：写成一部片
 *   });
 *
 * 看动作：第三个参数写 {rows: [0, 0.3, 0.6]}，每一版一列，往下是 0、0.3、0.6 秒以后，一帧就看得出谁更利落。
 * 看字幕：写 {captions: true}，这一刻的旁白按平台字幕的位置和大小叠上去。四格以上时，一格差不多就是手机上看到的大小。
 *
 * 一格一格真画，运动模糊、泛光都和单独拍的一样，只是小。只换 path 的几版共用一个世界，搭建不多花时间；世界不同的各搭各的。
 * 各版的画幅和每段时长要一样，按 film 的来。
 */
import type * as THREE from 'three';
import {createAir} from './air';
import {FRONT_LAYER, FRONT_NAME} from './cinema';
import {add} from './maths';
import {createText, type Text} from './text';
import {pathFor} from './timeline';
import type {CameraPose, Look, Path, World} from './types';

type Change<P extends Path> = (path: P) => Partial<P>;
type Room = {world: World; group: THREE.Group; air: ReturnType<typeof createAir>; built: ReturnType<World['build']>};
const NAME = 'compare';

/** 在原来的机位上动一点：绕着看的那一点往右转几度、眼睛抬高多少、凑近几倍、换个视角。时间照走，运镜还是原来的 */
export const nudge = (path: Path, {turn = 0, lift = 0, closer = 1, fov}: {turn?: number; lift?: number; closer?: number; fov?: number}) => (t: number, seenFrom?: number): CameraPose => {
  const pose = path.cameraAt(t, seenFrom), a = (turn * Math.PI) / 180;
  const [x, y, z] = [0, 1, 2].map(i => (pose.eye[i]! - pose.look[i]!) / closer) as [number, number, number];
  return {...pose, fov: fov ?? pose.fov, eye: add(pose.look, [x * Math.cos(a) + z * Math.sin(a), y + lift, z * Math.cos(a) - x * Math.sin(a)])};
};

export function compare<P extends Path>(film: World<P>, versions: Record<string, World<P> | Change<P>>, {rows = [0], captions = false}: {rows?: number[]; captions?: boolean} = {}): World {
  const all = Object.entries(versions).map(([name, one]) => ({
    name,
    world: (typeof one === 'function'
      ? {...film, createPath: timeline => { const path = film.createPath(timeline); return Object.assign(Object.create(path) as P, one(path)); }}
      : {...one}) as World<P> as unknown as World,
  }));
  const union = (key: 'pictures' | 'clips' | 'models') => [...new Set(all.flatMap(({world}) => world[key] ?? []))];

  const look: Look<Path> = () => (host, initial) => {
    const {three, root} = host;
    const looks = new Map<World, ReturnType<ReturnType<Look<Path>>>>();
    const camera = new three.PerspectiveCamera();
    const scene = new three.Group(), flat = new three.OrthographicCamera(0, 1, 0, -1, -1, 1);
    const cell = new three.WebGLRenderTarget(2, 2, {depthBuffer: false}), color = new three.WebGLRenderTarget(2, 2, {type: three.HalfFloatType, samples: 4, depthTexture: new three.DepthTexture(2, 2)});
    const paste = new three.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, uniforms: {uCell: {value: cell.texture}, uFill: {value: 0}},
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
      fragmentShader: 'uniform sampler2D uCell; uniform float uFill; varying vec2 vUv; void main(){ gl_FragColor = uFill > 0. ? vec4(vec3(.02), uFill) : vec4(texture2D(uCell, vUv).rgb, 1.); }',
      transparent: true,
    });
    const quad = new three.Mesh(new three.PlaneGeometry(1, 1).translate(0.5, -0.5, 0), paste);
    const words = new Map<string, Text>();
    const write = (text: string, size: number, style: Partial<Parameters<typeof createText>[1]>) => {
      const key = `${text}/${size}`;
      if (!words.has(key)) words.set(key, createText(three, {text, size, color: [1, 1, 1], weight: 600, sharp: 1.5, ...style}));
      return words.get(key)!;
    };
    return {
      render({renderer, target, width, height, clock}) {
        const group = root.getObjectByName(NAME);
        if (!group) return;
        const rooms = group.userData.rooms as Map<World, Room>;
        // 一行放几格：哪种排法格子最大就用哪种；看动作时固定一版一列
        const ratio = width / height, sizeOf = (across: number, down: number) => Math.min(width / across, (height / down) * ratio);
        const across = rows.length > 1 ? all.length : all.reduce((best, _, i) => sizeOf(i + 1, Math.ceil(all.length / (i + 1))) > sizeOf(best, Math.ceil(all.length / best)) + 0.5 ? i + 1 : best, 1);
        const w = Math.floor(sizeOf(across, rows.length > 1 ? rows.length : Math.ceil(all.length / across))), h = Math.floor(w / ratio);
        const clear = renderer.autoClear, unit = Math.min(w, h) / 1080;
        [flat.right, flat.bottom] = [width, -height];
        flat.updateProjectionMatrix();
        const stamp = (mesh: THREE.Object3D, x: number, y: number, wide = 1, tall = 1) => {
          mesh.position.set(x, -y, 0);
          mesh.scale.set(wide, tall, 1);
          scene.children = [mesh];
          renderer.autoClear = false;
          renderer.setRenderTarget(target);
          renderer.render(scene, flat);
        };
        paste.uniforms.uFill!.value = 1;
        stamp(quad, 0, 0, width, height);
        for (const [row, later] of rows.entries()) for (const [i, {name, world}] of all.entries()) {
          const path = pathFor(world, clock.props.beats), room = rooms.get(world)!, {air, built} = room;
          const t = Math.min(clock.worldFrame / clock.fps + later, path.timeline.total - 1 / clock.fps), pose = path.cameraAt(t), light = path.lightAt?.(t);
          color.setSize(w, h);
          cell.setSize(w, h);
          Object.assign(camera, {fov: pose.fov, near: pose.near ?? 0.05, far: pose.far ?? 2600, aspect: w / h});
          camera.position.set(...pose.eye);
          camera.up.set(...pose.up);
          camera.lookAt(...pose.look);
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld(true);
          if (light) air.update(light, t);
          air.lamps?.set(path.lampsAt?.(t) ?? []);
          built.update(path, t, h);
          air.follow(camera.position);
          built.resize?.(w, h);
          group.children.forEach(one => { one.visible = one === room.group; });
          group.visible = true;
          renderer.autoClear = true;
          renderer.setRenderTarget(color);
          renderer.render(group as THREE.Group, camera);
          renderer.setRenderTarget(cell);
          renderer.clear();
          if (!looks.has(world)) looks.set(world, world.look(world)({...host, root: room.group}, initial));
          looks.get(world)!.render({renderer, color: color.texture, depth: color.depthTexture ?? undefined, target: cell, camera, width: w, height: h, clock: {...clock, worldFrame: t * clock.fps, seconds: t}});
          group.visible = false;

          const [x, y] = [(i % across) * w, (rows.length > 1 ? row : Math.floor(i / across)) * h];
          paste.uniforms.uFill!.value = 0;
          stamp(quad, x, y, w, h);
          if (captions) for (const {beat, offset, seconds, text} of world.story.narration) {
            const from = path.timeline.when(beat) + offset;
            if (t < from || t >= from + seconds) continue;
            const size = 48 * unit, letters = Math.floor((w * 0.8) / size), lines = Array.from({length: Math.ceil([...text].length / letters)}, (_, k) => [...text].slice(k * letters, (k + 1) * letters).join(''));
            const line = write(lines.join('\n'), size, {align: 'center', lineHeight: 1.4});
            stamp(line.mesh, x + w / 2, y + h * 0.92 - size * (0.35 + 1.4 * (lines.length - 1)));
          }
          const size = Math.max(14, 46 * unit), label = write(rows.length > 1 ? `${name}  +${later} 秒` : name, size, {fit: w * 0.8});
          paste.uniforms.uFill!.value = 0.72;
          stamp(quad, x, y, label.width + size, size * 1.5);
          stamp(label.mesh, x + size / 2, y + size * 1.1);
        }
        renderer.autoClear = clear;
      },
      dispose() {
        for (const one of [...looks.values(), ...words.values(), cell, color, paste, quad.geometry]) one.dispose();
      },
    };
  };

  return {
    story: {...film.story, title: `${film.story.title}（并排比较）`}, pictures: union('pictures'), clips: union('clips'), models: union('models'), look,
    createPath: timeline => ({timeline, cameraAt: pathFor(all[0]!.world, timeline.seconds).cameraAt}),
    build(stage) {
      const {three} = stage, group = new three.Group(), rooms = new Map<World, Room>();
      group.name = NAME;
      group.visible = false;                     // 平台画的那一遍什么都不用画，全在成像里一格一格画
      group.userData.rooms = rooms;
      for (const {world} of all) {
        const lit = Boolean(pathFor(world, {}).lampsAt);
        let room = [...rooms.values()].find(one => one.world.build === world.build && one.world.air === world.air && Boolean(one.air.lamps) === lit);
        if (!room) {
          const air = createAir(three, world.air, lit), built = world.build({...stage, air, words: {...world.story.words, ...stage.words}});
          const front = new three.Group(), own = new three.Group();
          front.name = FRONT_NAME;
          if (built.front?.length) front.add(...built.front);
          front.traverse(object => object.layers.set(FRONT_LAYER));
          own.add(...built.objects, front, ...(air.lamps ? [air.lamps.mesh] : []));
          group.add(own);
          room = {world, group: own, air, built};
        }
        rooms.set(world, room);
      }
      return {
        objects: [group],
        update() {},
        dispose() { for (const {air, built} of new Set(rooms.values())) { built.dispose(); air.lamps?.dispose(); } },
      };
    },
  };
}
