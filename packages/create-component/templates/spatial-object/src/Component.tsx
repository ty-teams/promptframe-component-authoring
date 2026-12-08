import {useLayoutEffect, useRef} from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import * as three from 'three';
import {createSpatial} from './spatial';
import type {ComponentProps} from './schema';

export {createSpatial} from './spatial';

export default function Component(props: ComponentProps) {
  const frame = useCurrentFrame();
  const {width, height, fps, durationInFrames} = useVideoConfig();
  const canvas = useRef<HTMLCanvasElement>(null);
  const draw = useRef<(frame: number, props: ComponentProps) => void>(null);

  useLayoutEffect(() => {
    if (!canvas.current) return;
    const renderer = new three.WebGLRenderer({canvas: canvas.current, alpha: true, antialias: true});
    renderer.setSize(width, height, false);
    const scene = new three.Scene();
    const root = new three.Group();
    const camera = new three.PerspectiveCamera(45, width / height, 0.01, 100);
    scene.add(root, new three.HemisphereLight(0xffffff, 0x536279, 1.7));
    const light = new three.DirectionalLight(0xffffff, 1.8);
    light.position.set(-3, 7, 2);
    scene.add(light);
    const abort = new AbortController();
    const unavailable = async (slot: string): Promise<never> => {
      throw new Error(`The local scaffold declares no resource slot named ${slot}.`);
    };
    const instance = createSpatial({three, scene, root, signal: abort.signal,
      device: {maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
        floatColorTarget: renderer.extensions.has('EXT_color_buffer_float'), maxSamples: renderer.capabilities.maxSamples},
      assets: {bytes: unavailable, texture: unavailable, videoTexture: unavailable, model: unavailable, font: unavailable}});
    draw.current = (frame, props) => {
      const radians = props.azimuthDegrees * Math.PI / 180;
      camera.position.set(4.5 * Math.sin(radians), 1.4, 4.5 * Math.cos(radians));
      camera.lookAt(0, 0.85, 0);
      instance.sample({frame, fps, localFrame: frame, worldFrame: frame, seconds: frame / fps,
        progress: frame / Math.max(1, durationInFrames - 1), seed: 1, props, beat: null});
      renderer.render(scene, camera);
    };
    return () => {
      draw.current = null;
      abort.abort();
      instance.dispose();
      renderer.dispose();
    };
  }, [width, height, fps, durationInFrames]);

  useLayoutEffect(() => { draw.current?.(frame, props); }, [frame, props, width, height, fps, durationInFrames]);
  return <canvas aria-label="Spatial object" ref={canvas} style={{width: '100%', height: '100%'}} />;
}
