/**
 * 曲子只写在这里一份：每个音既是滚筒上的一根钉子，也是声音表里的一下。
 * 画面和声音出自同一份数据，钉子拨到哪根钢片，就响哪个音，改了曲子两边一起变。
 */
import type {Sound} from '../../stage/types';

/** 十八根钢片，从低到高的音，写成 MIDI 音高 */
export const TEETH = [55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84];
const BEAT = 0.62;
/** 滚筒转一圈多少秒，正好放完一遍 */
export const TURN = BEAT * 48;
/** 发条到这一刻走完，滚筒慢慢停住 */
const RUN_OUT = 38.9;

/** 《小星星》，数字是第几根钢片，-1 是空一拍。下面垫一条分解和弦 */
const A = [10, 10, 14, 14, 15, 15, 14, -1, 13, 13, 12, 12, 11, 11, 10, -1];
const B = [14, 14, 13, 13, 12, 12, 11, -1];
const CHORD = {C: [3, 7, 5, 7], F: [1, 6, 3, 6], G: [2, 7, 4, 7]};
const UNDER = ['C', 'C', 'F', 'C', 'F', 'C', 'G', 'C', 'C', 'F', 'C', 'G', 'C', 'F', 'C', 'G', 'C', 'C', 'F', 'C', 'F', 'C', 'G', 'C'] as const;

/** time 是滚筒转到第几秒时松开这根钢片，只写一圈 */
export type Note = {tooth: number; time: number; lead: boolean};
const FIRST = 0.35;
// 从最后一段唱起，全片正好是 主题、主题、中段、主题
const place = (beat: number) => FIRST + (((beat + 16) % 48) * BEAT);
export const notes: Note[] = [
  ...[...A, ...B, ...B, ...A].flatMap((tooth, i) => (tooth < 0 ? [] : [{tooth, time: place(i), lead: true}])),
  ...UNDER.flatMap((name, i) => CHORD[name].map((tooth, k) => ({tooth, time: place(i * 2 + k / 2), lead: false}))),
];

/** 片子的第 t 秒，滚筒转到了第几秒。发条走完以后越来越慢 */
const LAST = 0.36;
export const wound = (t: number) => (t < RUN_OUT ? t : RUN_OUT + LAST * (1 - Math.exp((RUN_OUT - t) / LAST)));
const unwound = (m: number) => (m < RUN_OUT ? m : RUN_OUT - LAST * Math.log(1 - (m - RUN_OUT) / LAST));

/** 声音表：第一段长 first 秒，时刻都从它算起 */
export const hits = (beat: string, first: number): Sound['hits'] => [0, 1].flatMap(turn => notes.flatMap(note => {
  const m = note.time + turn * TURN;
  return m < RUN_OUT + LAST * 0.98
    ? [{kind: 'pluck' as const, at: [beat, unwound(m) / first] as const, gain: note.lead ? 0.62 : 0.26, note: 440 * 2 ** ((TEETH[note.tooth]! + 12 - 69) / 12)}]
    : [];
})).sort((a, b) => a.at[1] - b.at[1]);
