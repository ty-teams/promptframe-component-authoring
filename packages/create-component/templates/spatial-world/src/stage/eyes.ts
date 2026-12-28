/**
 * 第一视角：镜头就是当事人的眼睛。在找、在躲、在跑、脚下在晃，要让观众身在其中时用它。
 * 旁观的镜头用 timeline.ts 的 createRig、createShots。
 *
 *   // createPath 里，返回的 eyes 直接当 cameraAt。每一行是“从这一刻起”
 *   const eyes = createEyes(timeline, {
 *     body: [                                                          // 眼睛在哪。中间平滑走过，两行一样就是站住
 *       {beat: 'look', at: 0, eye: [0, 1.5, 0]},
 *       {beat: 'run', at: 0, eye: [0, 1.5, -0.2]},
 *       {beat: 'run', at: 1, eye: [0, 1.4, -6]},
 *     ],
 *     gaze: [                                                          // 看什么。一眼一眼地换，不用跟身体同时
 *       {beat: 'look', at: 0, to: CUP, fov: 40},
 *       {beat: 'look', at: 0.7, to: DOOR, fov: 55},
 *       {beat: 'run', at: 0, to: ballAt},                              // 一路盯着会动的东西
 *     ],
 *     breath: [{beat: 'look', at: 0, much: 0.3}, {beat: 'run', at: 1, much: 1}],
 *     steps: [{beat: 'run', at: 0, to: 1, count: 8}],
 *     hits: [{beat: 'run', at: 0.6, much: 1}],
 *   });
 *   return {timeline, cameraAt: eyes, lightAt: () => light};
 *
 * 为什么这样不晕：人走着跑着，眼睛也总钉在一样东西上，所以身体再颠，画面中间那样东西是稳的。位置和目光分开写，
 * 就有东西可钉。把位置、朝向、视角、歪头写进同一张密表一起过渡，没有东西被盯住，画面一直在漂，看几秒就晕。
 *
 * gaze 的列：
 *   to     世界里的一个点；会动的写 t => 点，跳一下、弹一下目光会自己放柔；或者 {yaw, pitch}（度：yaw 0 朝 -z，往右为正；
 *          pitch 往上为正），正脚下、正头顶用这一种，写成点会打转
 *   takes  看过去花几秒，不写就按转多大角度算：近旁换一眼约 0.4 秒，回头约 1.5 秒。慢慢打量写 1.5 到 3.5。盯住以后停一停再换
 *   way    'left' | 'right'，身后的东西从哪边转过去，不写就走近的一边
 *   fov    盯着细看就收窄，跑起来放宽；roll 是头往右歪几度。这两样不写就接着上一行
 *
 * 抖动分三路，每一下都要有来由，不写就是一点不动。要安静的地方写 0，这一下停住比一直抖更紧张。幅度按 1 个单位是 1 米写的：
 *   breath 呼吸和发紧。0.3 是平静，1 是刚跑完，1.7 是吓坏了；行与行之间慢慢变
 *   steps  从 at 到 to 踩 count 步，much 不写是 1（跑），走路 0.4。第 k 步落地在 at + (to - at)*k/count，
 *          声音表照着排 thud，脚步声才踩得准。跑步一秒 2.5 步左右，to 可以大于 1，接着跑进下一段
 *   hits   被撞、脚下一震：一到就最重，takes 秒收住，不写是 0.2。0.2 是敲在旁边的门上，1 是撞在身上，1.7 是整间屋子一震。
 *          撞得人歪出去，要在 body 里再加一行，roll 也给几度；快门收小到 0.1 左右，那几帧才看得清
 *
 * 换了配音长度，两眼之间可能变挤：零件自己把看过去的时间缩短，最多缩掉六成，再挤就报错，说清是哪一行。
 */
import {curve, curve3, ease, mix, softEase, type V3} from './maths';
import {keyTimes, smoothed, type Timeline} from './timeline';
import type {CameraPose, When} from './types';

/** 朝哪，度 */
export type Aim = {yaw: number; pitch: number};
export type Eyes = {
  body: (When & {eye: V3})[];
  gaze: (When & {to: V3 | Aim | ((t: number) => V3); takes?: number; way?: 'left' | 'right'; fov?: number; roll?: number})[];
  breath?: (When & {much: number})[];
  steps?: (When & {to: number; count: number; much?: number})[];
  hits?: (When & {much: number; takes?: number})[];
};

const DEG = Math.PI / 180;
/** 晃多少度是按这个视角调的。收窄以后同样的角度在画面上更大，按比例减小 */
const FOV = 52;

export function createEyes(timeline: Timeline, {body, gaze, breath, steps = [], hits = []}: Eyes): (t: number) => CameraPose {
  const place = curve3(keyTimes(timeline, body, '身体表'), body.map(one => one.eye));
  const at = keyTimes(timeline, gaze, '目光表');
  const targets = gaze.map(({to}) => (typeof to === 'function' ? smoothed(to, timeline.total) : to));
  const aimAt = (i: number, eye: V3, t: number): Aim => {
    const to = targets[i]!;
    if (!Array.isArray(to) && typeof to === 'object') return to;
    const p = typeof to === 'function' ? to(t) : to;
    const [x, y, z] = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
    return {yaw: Math.atan2(x, -z) / DEG, pitch: Math.atan2(y, Math.hypot(x, z)) / DEG};
  };
  /** 同一个方向差一圈也算，取离 to 最近的那个，转身才不会绕远路 */
  const near = (yaw: number, to: number) => yaw + Math.round((to - yaw) / 360) * 360;

  // 每一眼转到哪、花多久。角度要接着上一眼算，所以从头排一遍
  const wrong: string[] = [];
  const turns: {yaw: number; takes: number}[] = [];
  gaze.forEach((one, i) => {
    const start = at[i]!;
    const last = turns[i - 1];
    const aim = aimAt(i, place(start + (one.takes ?? 0.6)), start + (one.takes ?? 0.6));
    if (!last) { turns.push({yaw: aim.yaw, takes: 0}); return; }
    const from = aimAt(i - 1, place(start), start);
    from.yaw = near(from.yaw, last.yaw);
    let yaw = near(aim.yaw, from.yaw);
    if (one.way === 'right' && yaw < from.yaw) yaw += 360;
    if (one.way === 'left' && yaw > from.yaw) yaw -= 360;
    const takes = one.takes ?? 0.35 + Math.hypot(yaw - from.yaw, aim.pitch - from.pitch) / 160;
    const room = (at[i + 1] ?? Infinity) - start;
    if (room < takes * 0.4) wrong.push(`目光表第 ${i + 1} 行（${one.beat} ${one.at}，第 ${start.toFixed(2)} 秒）离下一行只有 ${room.toFixed(2)} 秒，看过去要 ${takes.toFixed(2)} 秒。把两行隔开，或者删掉一眼`);
    turns.push({yaw, takes: Math.min(takes, room)});
  });
  if (wrong.length) throw new Error(wrong.join('\n'));
  const looks = (i: number, eye: V3, t: number): Aim => { const {yaw, pitch} = aimAt(i, eye, t); return {yaw: near(yaw, turns[i]!.yaw), pitch}; };
  const carried = (key: 'fov' | 'roll', start: number) => { let last = start; return gaze.map(one => (last = one[key] ?? last)); };
  const [fovs, rolls] = [carried('fov', FOV), carried('roll', 0)];

  const breathing = breath?.length ? curve(keyTimes(timeline, breath, '呼吸表'), breath.map(one => one.much)) : () => 0;
  const runs = steps.map(one => ({from: timeline.when(one.beat, one.at, one.later), to: timeline.when(one.beat, one.to, one.later), count: one.count, much: one.much ?? 1}));
  const knocks = hits.map(one => ({at: timeline.when(one.beat, one.at, one.later), much: one.much, takes: one.takes ?? 0.2}));

  return t => {
    const still = place(t);
    let i = 0;
    while (i < gaze.length - 1 && t >= at[i + 1]!) i += 1;
    const before = Math.max(0, i - 1);
    const u = i ? softEase(at[i]!, at[i]! + turns[i]!.takes, t) : 1;
    const [a, b] = [looks(before, still, t), looks(i, still, t)];
    const fov = mix(fovs[before]!, fovs[i]!, u);

    // 活人的晃动：几条互不成比例的正弦，任何一帧都能直接算出来
    const {sin, cos, abs, max, min, PI} = Math;
    const n = breathing(t);
    let yaw = n * (0.42 * sin(t * 0.83) + 0.2 * sin(t * 2.17 + 1) + 0.09 * sin(t * 6.9));
    let pitch = n * (0.5 * sin(t * 1.62 + 0.4) + 0.16 * sin(t * 3.4 + 2) + 0.07 * sin(t * 8.3));
    let roll = n * 0.35 * sin(t * 0.61 + 2);
    const move: V3 = [0, n * 0.007 * sin(t * 1.62), 0];                          // 往右、往上、往前
    for (const run of runs) {
      if (t <= run.from || t >= run.to) continue;
      const s = run.much * ease(run.from, run.from + 0.2, t) * (1 - ease(run.to - 0.2, run.to, t));
      const step = (PI * run.count * (t - run.from)) / (run.to - run.from);   // 每走一步是半圈：左右脚各偏一边，每一步低头一次
      yaw += s * 1.1 * sin(step);
      pitch += s * 1.5 * sin(step * 2 + 0.7);
      roll += s * 1.6 * sin(step + 0.9);
      move[0] += s * 0.03 * sin(step);
      move[1] += s * 0.055 * abs(sin(step));                                   // 落地最低
      move[2] += s * 0.02 * cos(step);
    }
    const q = max(0, ...knocks.map(one => one.much * min(ease(one.at - 0.02, one.at + 0.02, t), 1 - ease(one.at + 0.02, one.at + one.takes, t))));
    yaw += q * 0.42 * (sin(t * 97) + 0.7 * sin(t * 61 + 1));
    pitch += q * 0.5 * (sin(t * 83 + 2) + 0.7 * sin(t * 71));
    roll += q * 0.6 * sin(t * 53);
    move[0] += q * 0.006 * sin(t * 89);
    move[1] += q * 0.008 * sin(t * 103);

    const [y, p, r] = [(mix(a.yaw, b.yaw, u) + (yaw * fov) / FOV) * DEG, (mix(a.pitch, b.pitch, u) + (pitch * fov) / FOV) * DEG, (mix(rolls[before]!, rolls[i]!, u) + roll) * DEG];
    const [cy, sy, cp, sp, cr, sr] = [cos(y), sin(y), cos(p), sin(p), cos(r), sin(r)];
    const eye: V3 = [still[0] + cy * move[0] + sy * move[2], still[1] + move[1], still[2] + sy * move[0] - cy * move[2]];
    return {eye, look: [eye[0] + sy * cp, eye[1] + sp, eye[2] - cy * cp], up: [cy * sr - sy * sp * cr, cp * cr, sy * sr + cy * sp * cr], fov};
  };
}
