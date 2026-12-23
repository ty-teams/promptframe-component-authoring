/** 一部片由什么组成。每个世界的 story.ts 按 Story 填，index.ts 按 World 填。 */
import type * as THREE from 'three';
import type {V3} from './maths';
import type {Air} from './air';
import type {Timeline} from './timeline';

export type {V3};

/** 一段。seconds 改了，后面的镜头、动作、光线、旁白和声音都会自己顺延。 */
export type Beat = {id: string; seconds: number; label: string};

/**
 * 一个机位：在哪一段的百分之几，眼睛和视线相对「主角」偏多少，视角多大。
 * 机位之间速度连续；两行写成一样的值就是停住。
 */
export type CameraKey = {beat: string; at: number; eye: V3; look: V3; fov: number};

/** 某一刻的天光，中间平滑过渡。颜色是线性值，可以大于 1。 */
export type LightKey = {
  beat: string;
  at: number;
  /** 主光的高度角，度 */
  sun: number;
  sunColor: V3;
  /** 头顶、远处、主光周围的颜色 */
  zenith: V3;
  horizon: V3;
  glow: V3;
  /** 贴地雾的浓度 */
  fog: number;
};

export type Grade = {
  exposure: number;
  bloom: number;
  vignette: number;
  grain: number;
  saturation: number;
  /** 运动模糊的快门开合，0.5 是电影常用值，镜头很快时收小 */
  shutter: number;
  /** 物体缝隙和接触处的暗，0 是不算。实体多的世界用 0.8 左右 */
  contact: number;
  /** 主光穿过空隙时的光束，0 是没有 */
  rays: number;
};

/** 声音表。sound/make_sound.py 照着它合成，时间都写成「哪一段的百分之几」。 */
export type Moment = readonly [beat: string, at: number];
export type Sound = {
  /** 持续的底噪。follow 大于 0 时，镜头越快声音越大 */
  layers: {kind: 'wind' | 'stream' | 'waves' | 'rumble' | 'hum' | 'rain' | 'air'; from: Moment; to: Moment; gain: number; follow?: number}[];
  /** 落在某个动作上的短声 */
  hits: {kind: 'splash' | 'drop' | 'thud' | 'chime' | 'click' | 'whoosh'; at: Moment; gain: number}[];
  /** 一段时间里细碎的声音 */
  sprinkles: {kind: 'sparkle' | 'bubbles' | 'ticks'; from: Moment; to: Moment; perSecond: number; gain: number}[];
  /** 很淡的长音，把各段连成一口气。notes 是音高，单位 Hz */
  pads: {from: Moment; to: Moment; notes: number[]; gain: number}[];
};

export type Story = {
  title: string;
  description: string;
  beats: Beat[];
  /** 画面里的字。键名随意，在作品 props 的 words 里可以改 */
  words: Record<string, string>;
  camera: CameraKey[];
  light: LightKey[];
  /** 主光方位：从正前方（-z）往右偏多少度。整片不变，方向感才稳 */
  sunAzimuth: number;
  /** 空气：haze 是每单位距离变灰多少；veil 是薄云，disc 是日轮，stars 是星星，都是 0 到 1 */
  air: {haze: number; veil: number; disc: number; stars: number};
  grade: Grade;
  /** seconds 是预估长度，拿到真实旁白后按实际改 */
  narration: {beat: string; offset: number; seconds: number; text: string}[];
  sound: Sound;
};

export type CameraPose = {eye: V3; look: V3; up: V3; fov: number};
export type Light = {sun: V3; sunColor: V3; zenith: V3; horizon: V3; glow: V3; fog: number};

/** 由时间算出来的一切。必须是时间的纯函数，不能记住上一帧。 */
export type Path = {
  timeline: Timeline;
  /** 主角在哪。镜头跟着它走 */
  subjectAt(t: number): V3;
  cameraAt(t: number): CameraPose;
};

export type Stage = {
  three: typeof THREE;
  seed: number;
  words: Record<string, string>;
  air: Air;
  /** 四通道无缝噪声：r 大块、g 中块、b 细碎、a 柔和 */
  noise: THREE.Texture;
  /** 噪声 g 通道的坡度，bumped 用它 */
  slope: THREE.Texture;
};

/** 体积：云、烟、雾团。glsl 里要写 vec4 marchVolume(vec3 eye, vec3 ray, float stop, float jitter)，返回颜色和透过率 */
export type Volume<P extends Path> = {
  glsl: string;
  uniforms: Record<string, {value: unknown}>;
  /** 返回这一刻要不要画 */
  update(path: P, t: number): boolean;
  dispose?(): void;
};
/** 透镜：水滴、玻璃珠。会折射背后的真实画面 */
export type Lens<P extends Path> = (path: P, t: number) => {position: V3; radii: V3; glint: number} | undefined;

export type World<P extends Path = Path> = {
  story: Story;
  createPath(timeline: Timeline): P;
  build(stage: Stage): {
    /** 正常画的物体 */
    objects: THREE.Object3D[];
    /** 画在云和透镜前面的光点 */
    front?: THREE.Object3D[];
    /** 每帧更新。height 是画面高度，光点大小按它算 */
    update(path: P, t: number, height: number): void;
    resize?(width: number, height: number): void;
    dispose(): void;
  };
  film?(stage: Stage): {volume?: Volume<P>; lens?: Lens<P>};
};
