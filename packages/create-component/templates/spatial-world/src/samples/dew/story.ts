/**
 * 《它碰过一次壁》。
 * 主角是一颗水汽，全片只跟着它走，不切：它在闷热的夜里找地方落脚，被冰箱门边的暖意推开，天亮前停在窗外的叶子上。
 * 观众该看见的关系：越凉的地方越留得住它（冰罐、叶子），门边那点热就是用来不留它的。
 * 光：屋里只有窗外的月光，唯一的暖色来自门边那条缝；到了窗外才换成清晨。
 */
import type {AirSettings, Story} from '../../stage/types';

export const story: Story = {
  frame: 'portrait',
  title: '冰箱门边为什么是热的',
  description: '一颗水汽在夏夜的厨房里找地方落脚，被冰箱门边的暖意推开。',
  beats: [
    {id: 'hook', seconds: 5.9, label: '整台冰箱门边发着热，一头扎向门缝'},
    {id: 'roam', seconds: 6.8, label: '退远，夜里的厨房'},
    {id: 'can', seconds: 7.4, label: '同伴在冰汽水罐上变成水珠'},
    {id: 'want', seconds: 5.9, label: '它飘向冰箱'},
    {id: 'push', seconds: 5.4, label: '快要落下，被托开'},
    {id: 'inside', seconds: 9.6, label: '门化开，看见一圈热管子'},
    {id: 'turn', seconds: 6.8, label: '门合上，冰箱安安静静'},
    {id: 'leaf', seconds: 9.6, label: '出窗，落在天亮前的叶子上'},
  ],
  words: {title: '冰箱门边\n为什么是热的？', pipe: '防露管'},
  narration: [
    {beat: 'hook', offset: 0, seconds: 5.48, text: '冰箱的门边，为什么是热的？这颗水汽，在那儿碰过一次壁。'},
    {beat: 'roam', offset: 0.2, seconds: 6.44, text: '夏天的夜里，又闷又潮。它飘来飘去，只想找个凉快的地方落脚。'},
    {beat: 'can', offset: 0.4, seconds: 6.51, text: '同伴们先找到一罐冰汽水。罐子够凉，水汽一贴上去，就成了水珠。'},
    {beat: 'want', offset: 0.3, seconds: 5.36, text: '它看中的是冰箱。门边紧挨着冷气，想必更凉快。'},
    {beat: 'push', offset: 0.5, seconds: 4.3, text: '可刚要落下，一股暖意，把它轻轻托开了。'},
    {beat: 'inside', offset: 0.5, seconds: 8.26, text: '很多冰箱的门框里，都藏着一圈热管子。制冷带出来的热，先从这儿绕一圈，门边就不会太凉。'},
    {beat: 'turn', offset: 0.3, seconds: 6.1, text: '所以门边温温的，通常不是坏了。是冰箱，怕自己出汗。'},
    {beat: 'leaf', offset: 1.0, seconds: 6.15, text: '那颗水汽呢？天亮前，它在窗外的一片叶子上，等到了它要的凉。'},
  ],
  sound: {
    layers: [
      {kind: 'hum', from: ['hook', 0], to: ['turn', 1], gain: 0.22},
      {kind: 'air', from: ['hook', 0], to: ['leaf', 1], gain: 0.4, follow: 0.5},
      {kind: 'wind', from: ['leaf', 0.1], to: ['leaf', 1], gain: 0.28},
    ],
    hits: [
      {kind: 'whoosh', at: ['hook', 0.2], gain: 0.5},
      {kind: 'pluck', at: ['hook', 0.45], gain: 0.35, note: 146.8},
      {kind: 'whoosh', at: ['inside', 0.14], gain: 0.5},
      {kind: 'whoosh', at: ['inside', 0.47], gain: 0.42},
      {kind: 'drop', at: ['can', 0.34], gain: 0.4},
      {kind: 'drop', at: ['can', 0.5], gain: 0.3},
      {kind: 'drop', at: ['can', 0.62], gain: 0.35},
      {kind: 'whoosh', at: ['push', 0.46], gain: 0.42},
      {kind: 'pluck', at: ['push', 0.46], gain: 0.35, note: 220},
      {kind: 'pluck', at: ['inside', 0.2], gain: 0.4, note: 146.8},
      {kind: 'pluck', at: ['inside', 0.55], gain: 0.3, note: 220},
      {kind: 'drop', at: ['leaf', 0.56], gain: 0.5},
      {kind: 'chime', at: ['leaf', 0.6], gain: 0.4},
    ],
    sprinkles: [
      {kind: 'sparkle', from: ['can', 0.2], to: ['can', 0.95], perSecond: 5, gain: 0.25},
      {kind: 'sparkle', from: ['leaf', 0.55], to: ['leaf', 1], perSecond: 2, gain: 0.2},
    ],
    pads: [
      {from: ['hook', 0], to: ['can', 0.1], notes: [73.4, 146.8, 220], gain: 0.42},
      {from: ['can', 0], to: ['want', 0.3], notes: [98, 196, 246.9, 293.7], gain: 0.42},
      {from: ['want', 0.1], to: ['inside', 0.1], notes: [82.4, 164.8, 246.9], gain: 0.42},
      {from: ['inside', 0], to: ['turn', 0.4], notes: [73.4, 146.8, 185, 220], gain: 0.5},
      {from: ['turn', 0.2], to: ['leaf', 0.4], notes: [98, 146.8, 246.9], gain: 0.42},
      {from: ['leaf', 0.3], to: ['leaf', 1], notes: [73.4, 146.8, 220, 277.2, 329.6], gain: 0.5},
    ],
  },
};

/** 一个单位是 10 厘米 */
export const air: AirSettings = {haze: 0.0045, veil: 0.5, disc: 0.8, stars: 0.35};
