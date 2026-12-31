/**
 * 时间忽快忽慢：快进里忽然慢到几乎停住，看清了再冲出去。片子照旧一秒是一秒，旁白、声音、字都不受影响，慢下来的只是画面里那个世界。
 *
 *   const tempo = createTempo(timeline, [
 *     {beat: 'rush', at: 0, speed: 1},                       // 从这一刻起走多快：1 是照常，.01 几乎停住，8 是快进
 *     {beat: 'still', at: 0, speed: .012, takes: .35},       // takes 是用几秒变过去，不写 .4
 *     {beat: 'still', at: 1, speed: 8, takes: .8},
 *   ]);
 *   tempo.at(t)       片子第 t 秒，那个世界走到了第几秒。会动的东西都拿它当时间：雨、人的动作、水波
 *   tempo.speed(t)    这一刻走多快。雨丝拉多长、声音多闷照它写
 *   tempo.when(s)     反过来查：那个世界走到第 s 秒，是片子的第几秒。撞上、点亮那一下的声音照它放
 *
 * 好看的慢，靠三样：
 *   1 冲的时候要真快，慢的时候要真慢，差五十倍以上。只慢一半，看着像卡顿
 *   2 停在有东西看的地方：雨点、水花、扬起来的灰，平时看不清的都悬着。镜头这时候别停，绕着它走
 *   3 慢下来那一下要短（.3 秒），给一声闷响，别的声音一起收掉；放开那一下可以长一点，再给一声往上拔的
 */
import {clamp01, mix, softEase} from './maths';
import {keyTimes, type Timeline} from './timeline';

export type TempoKey = {beat: string | number; at: number | string; later?: number; /** 走多快，1 是照常 */ speed: number; /** 从上一行的快慢变过来用几秒 */ takes?: number};
export type Tempo = ReturnType<typeof createTempo>;
/** 一秒里分几格去累加 */
const STEPS = 240;

export function createTempo(timeline: Timeline, keys: TempoKey[]) {
  const at = keyTimes(timeline, keys, '快慢表'), least = 1e-4;
  /** 快慢按倍数变：1 到 .01 的半路是 .1。照数字变的话，快完了才忽然一刹 */
  const speed = (t: number) => {
    let now = Math.log(Math.max(least, keys[0]?.speed ?? 1));
    keys.forEach((key, i) => { if (i && t > at[i]!) now = mix(now, Math.log(Math.max(least, key.speed)), softEase(0, Math.max(1e-3, key.takes ?? 0.4), t - at[i]!)); });
    return Math.exp(now);
  };
  const count = Math.ceil((timeline.total + 1) * STEPS), gone = new Float64Array(count + 1);
  for (let i = 0; i < count; i += 1) gone[i + 1] = gone[i]! + (speed(i / STEPS) + 4 * speed((i + 0.5) / STEPS) + speed((i + 1) / STEPS)) / 6 / STEPS;
  const world = (t: number) => {
    if (t <= 0) return t * speed(0);
    const i = Math.min(count - 1, Math.floor(t * STEPS)), u = clamp01(t * STEPS - i), long = gone[i + 1]! - gone[i]!;
    const [a, b] = [speed(i / STEPS) / STEPS, speed((i + 1) / STEPS) / STEPS];   // 格子里头也照两头的快慢走，慢到几乎停住时才不会一格一格地跳
    return gone[i]! + u * (a + u * (3 * long - 2 * a - b + u * (a + b - 2 * long)));
  };
  return {
    speed, at: world,
    when(s: number) {
      let [low, high] = [0, timeline.total + 1];
      for (let k = 0; k < 48; k += 1) { const middle = (low + high) / 2; if (world(middle) < s) low = middle; else high = middle; }
      return low;
    },
  };
}
