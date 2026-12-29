export type V3 = [number, number, number];

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 缓入缓出。a、b 是起止位置。 */
export const ease = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** 更柔的缓入缓出，加速度也连续。 */
export const softEase = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const mix3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** 把设计稿里的颜色换成场景用的线性值：hex('#FFD400') */
export const hex = (color: string): V3 => [1, 3, 5].map(i => {
  const v = parseInt(color.slice(i, i + 2), 16) / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}) as V3;

let building = '';
/** 给 createSets 用：记住自己在哪个布景里，再逐个报出正在搭谁。片子里不用管 */
export function setBuilder() {
  const outer = building;
  return <T>(name: string, build: () => T): T => {
    const before = building;
    building = `${outer}/${name}`;
    try { return build(); } finally { building = before; }
  };
}

/**
 * 固定种子的随机数。平台要求同一帧每次画出来都一样，所以不能用 Math.random。
 * 几个布景共用一串时，每个布景各从自己的起点数起，先搭谁后搭谁都长得一样。
 */
export function seededRandom(seed: number) {
  const states = new Map<string, number>(), home = building;
  const startOf = (set: string) => {
    let start = seed;
    if (set !== home) for (let i = 0; i < set.length; i += 1) start = Math.imul(start ^ set.charCodeAt(i), 0x01000193);
    return start >>> 0;
  };
  let set = home, state = startOf(home);
  return () => {
    if (set !== building) {
      states.set(set, state);
      set = building;
      state = states.get(set) ?? startOf(set);
    }
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 保形三次曲线：过每个关键点，速度连续，相邻两个点相等时保持不动、不冲过头。
 * 机位和天光都用它。普通的缓入缓出每段都会停一下，整条镜头就会一顿一顿的。
 */
export function curve(times: number[], values: number[]) {
  const n = times.length;
  const slope: number[] = [];
  const tangent = new Array<number>(n).fill(0);
  for (let i = 0; i < n - 1; i += 1) slope.push((values[i + 1]! - values[i]!) / (times[i + 1]! - times[i]!));
  for (let i = 1; i < n - 1; i += 1) {
    const before = slope[i - 1]!;
    const after = slope[i]!;
    if (before * after <= 0) continue;
    const h0 = times[i]! - times[i - 1]!;
    const h1 = times[i + 1]! - times[i]!;
    const w0 = 2 * h1 + h0;
    const w1 = h1 + 2 * h0;
    tangent[i] = (w0 + w1) / (w0 / before + w1 / after);
  }
  return (t: number) => {
    if (t <= times[0]!) return values[0]!;
    if (t >= times[n - 1]!) return values[n - 1]!;
    let i = 0;
    while (t > times[i + 1]!) i += 1;
    const h = times[i + 1]! - times[i]!;
    const u = (t - times[i]!) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * values[i]! + (u3 - 2 * u2 + u) * h * tangent[i]!
      + (3 * u2 - 2 * u3) * values[i + 1]! + (u3 - u2) * h * tangent[i + 1]!;
  };
}
export function curve3(times: number[], values: V3[]) {
  const axes = [0, 1, 2].map(axis => curve(times, values.map(value => value[axis]!)));
  return (t: number): V3 => [axes[0]!(t), axes[1]!(t), axes[2]!(t)];
}
