/**
 * 平台入口：建世界，每帧把时间交给它，并给出镜头。换片子不用改。
 *
 * HDR 环境图没有接。要用时照下面读 pictures 的那行加一句 assets.texture(名字, 'environment')，槽名写进 manifest.json 的 spatialEntry.assets，localHost.ts 也照着补。
 */
import type {CreateSpatial} from '@promptframe/component-kit/spatial-program';
import type {ComponentProps} from './schema';
import {createAir, createNoiseTexture, createSlopeTexture} from './stage/air';
import {createPainter, joined} from './stage/changes';
import {FRONT_LAYER, FRONT_NAME} from './stage/cinema';
import {frameOf} from './stage/frame';
import {readModel} from './stage/model';
import {setPageFrame} from './stage/page';
import {buildOnDemand} from './stage/sets';
import {slotsOf} from './stage/slots';
import {setFonts} from './stage/text';
import {pathFor} from './stage/timeline';
import type {Path} from './stage/types';
import {world} from './world';

export const createHdrPass = joined(world);

export const createSpatial = (async ({three, root, assets, onDemand}, initial) => {
  if (onDemand) buildOnDemand();
  const {story} = world;
  const load = async <T>(files: Record<string, string>, read: (name: string) => Promise<T>) =>
    Object.fromEntries(await Promise.all(Object.keys(files).map(async name => [name, await read(name)] as const)));
  const pictures = await load(slotsOf(world.pictures), name => assets.texture(name, 'color'));
  const clips = await load(slotsOf(world.clips), name => assets.videoTexture(name));
  const models = await load(slotsOf(world.models), name => readModel(assets, name));
  setFonts(await load(slotsOf(world.fonts), async name => (await assets.font(name)).family));
  const noise = createNoiseTexture(three, initial.seed);
  const slope = createSlopeTexture(three, noise);
  const air = createAir(three, world.air, Boolean(pathFor(world, initial.beats).lampsAt));
  setPageFrame(frameOf(story), world.look.pages);
  const built = world.build({three, seed: initial.seed, words: {...story.words, ...initial.words}, air, noise, slope, pictures, clips, models});

  // 光点放在单独的图层：主画面不画，等云和透镜合成之后由成像叠上去，否则会被盖住
  const front = new three.Group();
  front.name = FRONT_NAME;
  if (built.front?.length) front.add(...built.front);
  front.traverse(object => object.layers.set(FRONT_LAYER));
  const objects = [...built.objects, front, ...(air.lamps ? [air.lamps.mesh] : [])];
  root.add(...objects);
  const painter = createPainter(three, {root, air, built});
  front.userData.painter = painter;   // 换画面时，成像要靠它把另一边也画一张

  let [width, height] = [0, 1080];
  let subject: [number, number, number] = [0, 0, 0];
  return {
    sample(clock) {
      const t = clock.worldFrame / clock.fps;
      const path = pathFor(world, clock.props.beats);
      const {subjectAt}: Path = path; // 有的片子不写
      painter.place(path, t, height);
      subject = subjectAt?.(t) ?? subject;
    },
    cameraPose(clock) {
      const pose = pathFor(world, clock.props.beats).cameraAt(clock.worldFrame / clock.fps);
      return {eye: pose.eye, target: pose.look, up: pose.up, verticalFovDegrees: pose.fov, near: pose.near ?? 0.05, far: pose.far ?? 2600};
    },
    beforeView(clock, view) {
      air.follow(view.camera.position);
      built.resize?.(view.width, view.height);
      if (width !== view.width || height !== view.height) {
        [width, height] = [view.width, view.height];
        built.update(pathFor(world, clock.props.beats), clock.worldFrame / clock.fps, height);
      }
    },
    /** 主角的位置，平台上可以拿它来跟随或对齐 */
    anchor: name => name === 'subject' ? new three.Matrix4().makeTranslation(...subject) : undefined,
    dispose() {
      painter.dispose();
      built.dispose();
      air.lamps?.dispose();
      noise.dispose();
      slope.dispose();
      root.remove(...objects);
    },
  };
}) satisfies CreateSpatial<ComponentProps>;
