/**
 * 《没有喇叭的曲子》。
 * 主角是滚筒上的一根钉子。观众该看见的关系：曲子不是录下来的，是一根根钉出来的，钉子拨到哪根钢片，就响哪个音。
 * 镜头不站在外面看剖面图：掀开盖子钻进去，落在滚筒上，跟着这根钉子转到钢片跟前，看着它拨响，再沿着零件走出来。
 * 哪里快：扎进盒子、离开钢片。哪里停：钉子碰到钢片那一下、风扇、最后的全貌。
 * 光：盒子里只有左上方一盏暖灯，黄铜暖、钢片冷，一眼分得开。
 */
import type {AirSettings, Story} from '../../stage/types';
import {hits} from './song';

const HOOK = 5.2;
export const story: Story = {
  frame: 'portrait',
  title: '没有喇叭的曲子',
  description: '钻进八音盒，跟着一根钉子去拨响钢片。',
  beats: [
    {id: 'hook', seconds: HOOK, label: '盖子掀开，一头扎进去'},
    {id: 'drum', seconds: 6.6, label: '落在滚筒上，满眼是钉子'},
    {id: 'pluck', seconds: 6.4, label: '钉子压住钢片，松手，响了'},
    {id: 'comb', seconds: 8, label: '沿着钢片从低音走到高音'},
    {id: 'fan', seconds: 7.4, label: '顺着齿轮找到小风扇'},
    {id: 'out', seconds: 8.8, label: '退出来，全都在动'},
  ],
  words: {title: '没有电，没有喇叭\n曲子藏在哪？'},
  narration: [
    {beat: 'hook', offset: 0.1, seconds: 5.448, text: '八音盒里没有电，也没有喇叭。这首曲子，藏在哪儿？'},
    {beat: 'drum', offset: 0.6, seconds: 5.064, text: '就藏在这个铜滚筒上。每一根小钉子，都是一个音。'},
    {beat: 'pluck', offset: 0.3, seconds: 5.352, text: '钉子转过来，压住一根钢片。一松手，它就唱一声。'},
    {beat: 'comb', offset: 0.4, seconds: 7.512, text: '钢片长的，声音低；短的，声音高。一共十八根，就是它全部的嗓子。'},
    {beat: 'fan', offset: 0.5, seconds: 5.472, text: '它能转得不紧不慢，靠的是这片小风扇，一直在跟空气较劲。'},
    {beat: 'out', offset: 0.5, seconds: 6.864, text: '所以你听见的，不是录音。是有人把一首歌，一根一根，钉在了铜上。'},
  ],
  sound: {
    layers: [
      {kind: 'air', from: ['hook', 0], to: ['out', 1], gain: 0.35, follow: 0.4},
      {kind: 'hum', from: ['hook', 0.6], to: ['out', 0.3], gain: 0.16},
    ],
    hits: [
      ...hits('hook', HOOK),
      {kind: 'knock', at: ['hook', 0.06], gain: 0.3},
      {kind: 'whoosh', at: ['hook', 0.45], gain: 0.4},
      {kind: 'whoosh', at: ['pluck', 0.72], gain: 0.25},
      {kind: 'whoosh', at: ['fan', 0.9], gain: 0.35},
    ],
    sprinkles: [{kind: 'ticks', from: ['fan', 0], to: ['out', 0.15], perSecond: 7, gain: 0.12}],
    pads: [{from: ['hook', 0], to: ['out', 1], notes: [65.4, 130.8, 196], gain: 0.16}],
  },
};

/** 一个单位是 1 厘米 */
export const air: AirSettings = {haze: 0.002, veil: 0, disc: 0, stars: 0};
