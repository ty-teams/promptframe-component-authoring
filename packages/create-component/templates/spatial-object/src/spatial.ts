import type {CreateSpatial} from '@promptframe/component-kit/spatial-program';
import type {ComponentProps} from './schema';

export const createSpatial = (({three, root}) => {
  const pillar = new three.Mesh(
    new three.BoxGeometry(0.9, 1.7, 0.8),
    new three.MeshStandardMaterial({color: '#31767f'}),
  );
  pillar.position.y = 0.85;
  const hinge = new three.Group();
  hinge.position.set(0.45, 1.12, 0.4);
  const panel = new three.Mesh(
    new three.BoxGeometry(0.72, 0.5, 0.12),
    new three.MeshStandardMaterial({color: '#e1a65c'}),
  );
  panel.position.x = 0.36;
  hinge.add(panel);
  root.add(pillar, hinge);
  const identity = new three.Matrix4();
  const face = new three.Matrix4().makeTranslation(0.72, 0, 0.06);
  return {
    sample(clock) {
      hinge.rotation.y = clock.props.foldDegrees * Math.PI / 180 * clock.progress;
      hinge.updateMatrix();
    },
    anchor(name) {
      if (name === 'base') return identity.clone();
      if (name === 'face') return new three.Matrix4().multiplyMatrices(hinge.matrix, face);
    },
    dispose() {
      for (const mesh of [panel, pillar]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      root.remove(hinge, pillar);
    },
  };
}) satisfies CreateSpatial<ComponentProps>;
