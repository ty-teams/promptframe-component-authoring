import type * as THREE from 'three';

type SpatialPoint = readonly [number, number, number];

export type Pose = {
  eye: SpatialPoint;
  target: SpatialPoint;
  up: SpatialPoint;
  verticalFovDegrees: number;
  near: number;
  far: number;
};

export type Clock<P> = {
  frame: number;
  fps: number;
  worldFrame: number;
  localFrame: number;
  seconds: number;
  progress: number;
  seed: number;
  props: Readonly<P>;
  beat: {
    id: string;
    moveFrame: number;
    moveProgress: number;
    holdFrame: number | null;
  } | null;
};

export type Attach = {
  three: typeof THREE;
  scene: THREE.Scene;
  root: THREE.Group;
  signal: AbortSignal;
  /** 网页预览里是 true：眼前要看的先搭，别的等用到再搭，第一张画面早点出来。导出没有这一项。 */
  onDemand?: boolean;
  device: {maxAnisotropy: number; floatColorTarget: boolean; maxSamples: number};
  assets: {
    bytes(slot: string): Promise<ArrayBuffer>;
    texture(slot: string, usage: 'color' | 'data' | 'environment'): Promise<THREE.Texture>;
    videoTexture(slot: string): Promise<THREE.Texture>;
    model(slot: string): Promise<THREE.Object3D>;
    font(slot: string): Promise<FontFace>;
  };
};

export type View = {
  id: string;
  camera: THREE.PerspectiveCamera;
  width: number;
  height: number;
};

export interface SpatialInstance<P> {
  sample(clock: Clock<P>): void;
  anchor?(name: string): THREE.Matrix4 | undefined;
  cameraPose?(clock: Clock<P>, viewId: string, base: Pose): Pose;
  beforeView?(clock: Clock<P>, view: View): void;
  afterView?(clock: Clock<P>, view: View): void;
  dispose(): void;
}

export type CreateSpatial<P> = (host: Attach, initial: Readonly<P>) => SpatialInstance<P> | Promise<SpatialInstance<P>>;
export type MotionSample = {pose?: Pose; transform?: THREE.Matrix4};
export type CreateMotion<P> = (host: Attach, initial: Readonly<P>) => {
  sample(clock: Clock<P>, base: Pose): MotionSample;
  dispose(): void;
};

export interface HdrPass<P> {
  render(input: {
    renderer: THREE.WebGLRenderer;
    color: THREE.Texture;
    depth?: THREE.DepthTexture;
    target: THREE.WebGLRenderTarget;
    camera: THREE.Camera;
    width: number;
    height: number;
    clock: Clock<P>;
  }): void;
  dispose(): void;
}

export type CreateHdrPass<P> = (host: Attach, initial: Readonly<P>) => HdrPass<P> | Promise<HdrPass<P>>;
