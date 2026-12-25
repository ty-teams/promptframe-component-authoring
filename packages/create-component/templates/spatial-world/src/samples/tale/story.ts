/**
 * 《从前有座山》。
 * 主角是一个朱砂红的光标。它打出一行字，字长成一个世界，世界里有人举着一页纸，纸上又是一行字。
 * 改一个字，世界就换一个；每一层讲故事的人，接过旁白往更里面讲。讲到最里面那个小孩，话停在“从前有”，一口气倒回第一张纸。
 * 看完该留下的：一句话就够开头了，后面轮到你讲。
 */
import type {Story} from '../../stage/types';

export const story: Story = {
  title: '从前有座山',
  description: '一行字里长出一座山，山里有人在讲故事，故事里又是一行字。改一个字，世界就换一个。',
  beats: [
    {id: 'open', seconds: 4.2, label: '白纸上打出一行字'},
    {id: 'fly', seconds: 7.8, label: '字长成山，穿过群峰'},
    {id: 'temple', seconds: 6.4, label: '庙里的和尚在讲故事'},
    {id: 'edit2', seconds: 3.4, label: '山改成城'},
    {id: 'city', seconds: 7.8, label: '字长成城，低空穿街'},
    {id: 'tower', seconds: 6.2, label: '塔里的机器人在讲故事'},
    {id: 'edit3', seconds: 3.4, label: '城改成星'},
    {id: 'space', seconds: 7.0, label: '字化成星空'},
    {id: 'lamp', seconds: 6.0, label: '灯下的小孩在讲故事'},
    {id: 'edit4', seconds: 3.7, label: '停在从前有'},
    {id: 'rewind', seconds: 6.6, label: '一口气倒回第一张纸'},
    {id: 'end', seconds: 5.2, label: '轮到你讲了'},
  ],
  words: {},
  // 四个人接力：说书人、和尚、机器人、小孩，最后回到说书人
  narration: [
    {beat: 'open', offset: 0, seconds: 2.976, text: '从前，有座山。'},
    {beat: 'fly', offset: 4.6, seconds: 3.048, text: '山里，有座庙。'},
    {beat: 'temple', offset: 0.2, seconds: 3.672, text: '庙里有个和尚，在讲故事。'},
    {beat: 'temple', offset: 4.2, seconds: 1.968, text: '讲的是——'},
    {beat: 'edit2', offset: 0.9, seconds: 2.784, text: '从前，有座城。'},
    {beat: 'city', offset: 4.7, seconds: 2.952, text: '城里，有座塔。'},
    {beat: 'tower', offset: 0, seconds: 4.032, text: '塔里有个机器人，在讲故事。'},
    {beat: 'tower', offset: 4.12, seconds: 2.088, text: '讲的是——'},
    {beat: 'edit3', offset: 0.9, seconds: 2.832, text: '从前，有颗星。'},
    {beat: 'space', offset: 4.2, seconds: 2.688, text: '星上，有盏灯。'},
    {beat: 'lamp', offset: 0.1, seconds: 3.624, text: '灯下有个小孩，在讲故事。'},
    {beat: 'lamp', offset: 3.95, seconds: 1.896, text: '讲的是——'},
    {beat: 'edit4', offset: 1.0, seconds: 2.592, text: '从前……有……'},
    {beat: 'end', offset: 0.7, seconds: 3.168, text: '这回，轮到你讲了。'},
  ],
  sound: {layers: [], hits: [], sprinkles: [], pads: []}, // 这部的配乐是另外单独做的，思路见 README.md
};
