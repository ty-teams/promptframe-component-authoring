/** 平台入口：建世界，每帧把时间交给它，并给出镜头。换片子不用改。 */
import type {CreateSpatial} from '@promptframe/component-kit/spatial-program';
import type {ComponentProps} from './schema';
import {createAir, createNoiseTexture, createSlopeTexture} from './stage/air';
import {FRONT_LAYER, FRONT_NAME} from './stage/cinema';
import {pathFor} from './stage/timeline';
import {world} from './world';

export const createHdrPass = world.look(world);

export const createSpatial = (({three, root}, initial) => {
  const {story} = world;
  const noise = createNoiseTexture(three, initial.seed);
  const slope = createSlopeTexture(three, noise);
  const air = createAir(three, world.air ?? {haze: 0, veil: 0, disc: 0, stars: 0});
  const built = world.build({three, seed: initial.seed, words: {...story.words, ...initial.words}, air, noise, slope});

  // 光点放在单独的图层：主画面不画，等云和透镜合成之后由成像叠上去，否则会被盖住
  const front = new three.Group();
  front.name = FRONT_NAME;
  if (built.front?.length) front.add(...built.front);
  front.traverse(object => object.layers.set(FRONT_LAYER));
  const objects = [...built.objects, front];
  root.add(...objects);

  let height = 1080;
  let subject: [number, number, number] = [0, 0, 0];
  return {
    sample(clock) {
      const t = clock.worldFrame / clock.fps;
      const path = pathFor(world, clock.props.beats);
      const light = path.lightAt?.(t);
      if (light) air.update(light, t);
      built.update(path, t, height);
      subject = path.subjectAt?.(t) ?? subject;
    },
    cameraPose(clock) {
      const pose = pathFor(world, clock.props.beats).cameraAt(clock.worldFrame / clock.fps);
      return {eye: pose.eye, target: pose.look, up: pose.up, verticalFovDegrees: pose.fov, near: 0.05, far: 2600};
    },
    beforeView(clock, view) {
      air.follow(view.camera.position);
      built.resize?.(view.width, view.height);
      if (height !== view.height) {
        height = view.height;
        built.update(pathFor(world, clock.props.beats), clock.worldFrame / clock.fps, height);
      }
    },
    /** 主角的位置，平台上可以拿它来跟随或对齐 */
    anchor: name => name === 'subject' ? new three.Matrix4().makeTranslation(...subject) : undefined,
    dispose() {
      built.dispose();
      noise.dispose();
      slope.dispose();
      root.remove(...objects);
    },
  };
}) satisfies CreateSpatial<ComponentProps>;
