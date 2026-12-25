/** 画幅。只在 story.ts 写 frame，版面、预览、作品尺寸和组件声明的比例都从这里来。 */
export type Frame = 'landscape' | 'portrait' | 'square';

/** width、height 是版面坐标，也是看图用的 720p 尺寸；定稿放大 1.5 倍 */
export const FRAMES = {
  landscape: {width: 1280, height: 720, ratio: '16:9'},
  portrait: {width: 720, height: 1280, ratio: '9:16'},
  square: {width: 720, height: 720, ratio: '1:1'},
} as const;

export const frameOf = (story: {frame?: Frame}) => FRAMES[story.frame ?? 'landscape'];
