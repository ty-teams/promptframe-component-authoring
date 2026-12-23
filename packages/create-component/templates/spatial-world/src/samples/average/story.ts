/**
 * 《平均数》：平均月薪涨了，为什么多数人没感觉。数据是示例，见 data.ts。
 *
 * 该长什么样，为什么：
 *   - 讲的是一个数字怎么骗过人，所以主角是字和柱子。一根柱子就是一个人，全片不换。
 *   - 像一份摊开的报纸：大字、留白、对齐到同一条左边线。只有黄、白、黑三种底色，换底色就是换一层意思。
 *   - 平面就够用的地方一律平面。只有两处例外：第 100 个人太高，一屏放不下，镜头得一路往上找；
 *     要让人感到差距有多大，就把原来的工资抽走，站到第 1 个人旁边往那头看：九十五个人几乎贴着地，五个人拔起来。
 *     全片只有这一次转成立体。
 *   - 数字直接给，不滚动。观众要读的是结论，不是数字在跳。
 */
import type {Story} from '../../stage/types';
import {facts, yuan} from './data';

export const story: Story = {
  title: '平均数',
  description: '平均月薪涨了 12%，为什么多数人没感觉。示例数据。',
  beats: [
    {id: 'ask', seconds: 5.6, label: '一个好消息，和一句「没感觉」'},
    {id: 'people', seconds: 3.6, label: '把 100 个人从低到高排开'},
    {id: 'mean', seconds: 4.0, label: '平均线画上去'},
    {id: 'tail', seconds: 4.2, label: '往上找第 100 个人'},
    {id: 'turn', seconds: 5.0, label: '站到第 1 个人旁边，往那头看'},
    {id: 'middle', seconds: 4.2, label: '回到正中间的那个人'},
    {id: 'rule', seconds: 3.4, label: '结论'},
  ],
  words: {
    askTitle: '平均月薪', askNumber: `+${facts.growth}%`,
    askDetail: `去年 ${yuan(facts.meanBefore)} 元，今年 ${yuan(facts.meanAfter)} 元`,
    askTurn: '可大多数人说：没感觉。',
    peopleTitle: '把 100 个人，\n按月薪从低到高排开',
    meanTitle: `高过平均线的，\n只有 ${facts.above} 个人`, meanLine: `平均 ${yuan(facts.meanAfter)} 元`,
    tailName: '第 100 个人', tailNumber: yuan(facts.top), tailUnit: '元 / 月',
    turnTitle: `今年涨的钱，${facts.topShare}% 落在\n最右边 5 个人身上`,
    middleTitle: '正中间，第 50 个人', middleNumber: `+${yuan(facts.middleAfter - facts.middleBefore)} 元`,
    middleDetail: `去年 ${yuan(facts.middleBefore)} 元，今年 ${yuan(facts.middleAfter)} 元`,
    ruleTitle: '看平均，\n也看中间。',
    source: '示例数据：虚构的 100 个人',
  },
  narration: [
    {beat: 'ask', offset: 0.4, seconds: 2.2, text: '平均月薪，涨了百分之十二。'},
    {beat: 'ask', offset: 3.75, seconds: 1.8, text: '可大多数人说，没感觉。'},
    {beat: 'people', offset: 1.05, seconds: 2.7, text: '把一百个人，按月薪从低到高排开。'},
    {beat: 'mean', offset: 1.3, seconds: 2.5, text: '高过平均线的，只有十四个人。'},
    {beat: 'tail', offset: 0.9, seconds: 2.6, text: '因为第一百个人，在这么高的地方。'},
    {beat: 'turn', offset: 0.4, seconds: 3.9, text: '今年涨的钱，九成以上落在最右边这五个人身上。'},
    {beat: 'middle', offset: 0.45, seconds: 2.7, text: '而正中间的那个人，只多了一百元。'},
    {beat: 'rule', offset: 0.4, seconds: 1.8, text: '看平均，也看中间。'},
  ],
  sound: {
    layers: [],
    hits: [
      {kind: 'pluck', at: ['ask', 0.02], note: 196, gain: 1}, {kind: 'pluck', at: ['ask', 0.05], note: 293.7, gain: 0.8},
      {kind: 'pluck', at: ['ask', 0.65], note: 185, gain: 0.9},
      {kind: 'pluck', at: ['people', 0.01], note: 196, gain: 0.8},
      {kind: 'pluck', at: ['mean', 0.08], note: 146.8, gain: 1}, {kind: 'pluck', at: ['mean', 0.3], note: 220, gain: 0.8},
      {kind: 'pluck', at: ['tail', 0.76], note: 587.3, gain: 0.9}, {kind: 'pluck', at: ['tail', 0.8], note: 880, gain: 0.5},
      {kind: 'pluck', at: ['turn', 0.0], note: 98, gain: 1.1}, {kind: 'whoosh', at: ['turn', 0.45], gain: 0.25},
      {kind: 'pluck', at: ['middle', 0.01], note: 220, gain: 0.9}, {kind: 'pluck', at: ['middle', 0.24], note: 293.7, gain: 0.8},
      {kind: 'pluck', at: ['rule', 0.02], note: 196, gain: 1}, {kind: 'pluck', at: ['rule', 0.2], note: 246.9, gain: 0.8}, {kind: 'pluck', at: ['rule', 0.38], note: 293.7, gain: 0.9},
    ],
    sprinkles: [
      {kind: 'ticks', from: ['people', 0.04], to: ['people', 0.44], perSecond: 34, gain: 0.7},
      {kind: 'ticks', from: ['tail', 0.2], to: ['tail', 0.78], perSecond: 12, gain: 0.9},
    ],
    pads: [],
  },
};

/** 三种底色，加上柱子用的几级灰 */
export const COLOR = {
  yellow: '#FFD21F', white: '#F6F6F3', black: '#121316',
  ink: '#121316', quiet: '#B9BBBF', line: '#D9DAD8', note: '#46484E', noteOnBlack: '#A3A6AC', past: '#6A6D74',
};
