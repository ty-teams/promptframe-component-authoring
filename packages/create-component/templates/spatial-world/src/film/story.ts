/**
 * 你的片子从这里开始写。现在放的是一个 4 秒的空台面：一个方块、一盏灯、两个镜头，
 * 只为证明工程能跑。它没有风格，也不代表该怎么拍，先想好你这部片子的样子，再把它整个换掉。
 */
import type {Shot, Story} from '../stage/types';

export const story: Story = {
  title: '空台面',
  description: '证明工程能跑的起点，请换成你的片子。',
  beats: [
    {id: 'first', seconds: 2, label: '第一个镜头：慢慢推近'},
    {id: 'second', seconds: 2, label: '硬切到第二个镜头：锁死'},
  ],
  words: {note: '从这里开始'},
  narration: [],
  sound: {layers: [], hits: [], sprinkles: [], pads: []},
};

/** 镜头表。要一条连续的镜头，改用 timeline.ts 的 createRig；两种混着用就自己写 cameraAt(t) */
export const shots: Shot[] = [
  {beat: 'first', at: 0, from: {eye: [3.2, 3.4, 5.2], look: [0, 0.4, 0], fov: 30}, to: {eye: [2.9, 3.1, 4.7], look: [0, 0.4, 0], fov: 30}},
  {beat: 'second', at: 0, from: {eye: [0, 7, 0.01], look: [0, 0, 0], fov: 32}},
];
