import {useLayoutEffect, useRef} from 'react';
import {useVideoConfig} from 'remotion';
import {
  BoxGeometry, BufferGeometry, DirectionalLight, Float32BufferAttribute, HemisphereLight,
  Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, WebGLRenderer,
} from 'three';
import {spatialComponentEntrySchema} from '@promptframe/contracts';
import manifest from '../manifest.json';
import type {ComponentProps} from './schema';

const entry = spatialComponentEntrySchema.parse(manifest.spatialEntry);
if (entry.kind !== 'scene_object') throw Error('Expected a scene object declaration.');
const parts = entry.object.geometry;

export default function Component({azimuthDegrees}: ComponentProps) {
  const {width, height} = useVideoConfig();
  const canvas = useRef<HTMLCanvasElement>(null);
  const render = useRef<(angle: number) => void>(null);

  useLayoutEffect(() => {
    if (!canvas.current) return;
    const renderer = new WebGLRenderer({canvas: canvas.current, alpha: true, antialias: true});
    renderer.setSize(width, height, false);
    const scene = new Scene();
    const camera = new PerspectiveCamera(45, width / height, 0.01, 100);
    scene.add(new HemisphereLight(0xffffff, 0x536279, 1.7));
    const light = new DirectionalLight(0xffffff, 1.8);
    light.position.set(-3, 7, 2);
    scene.add(light);
    const objects = parts.map(part => {
      const geometry = part.kind === 'box' ? new BoxGeometry(...part.size) : new BufferGeometry();
      if (part.kind === 'mesh') {
        geometry.setAttribute('position', new Float32BufferAttribute(part.vertices.flat(), 3));
        geometry.setIndex(part.triangles.flat());
        geometry.computeVertexNormals();
      }
      const object = new Mesh(geometry, new MeshStandardMaterial({color: part.color, roughness: 0.76}));
      if (part.kind === 'box') object.position.set(...part.center);
      scene.add(object);
      return object;
    });
    render.current = angle => {
      const radians = angle * Math.PI / 180;
      camera.position.set(4.5 * Math.sin(radians), 1.4, 4.5 * Math.cos(radians));
      camera.lookAt(0, 0.85, 0);
      renderer.render(scene, camera);
    };
    return () => {
      render.current = null;
      for (const {geometry, material} of objects) {
        geometry.dispose();
        material.dispose();
      }
      renderer.dispose();
    };
  }, [width, height]);
  useLayoutEffect(() => { render.current?.(azimuthDegrees); }, [azimuthDegrees, width, height]);

  return <canvas aria-label="Spatial object" ref={canvas} style={{width: '100%', height: '100%'}} />;
}
