/**
 * 查画面是不是只由时间决定：同一帧，顺着放、倒着放、打乱放，算出来必须一模一样。plan.mjs 每次都会带着跑，不用单独运行。
 * 对不上，就是哪一处把共用的东西就地改了，比如给一盏灯乘了个数，每画一帧它就永久再亮一截。
 * 单张看图看不出来；导出时几路一起画，相邻两帧就会忽明忽暗，或者越来越白。
 *
 * 只查 createPath 交出来的、给一个秒数就能算的函数（镜头、光、东西在哪）。build 里的 update 要显卡，这里查不了，
 * 写它时也守同一条：每帧把要用的值从头写一遍，别在上一帧的值上加减。
 */
import {createHash} from 'node:crypto';
import {isMainThread, parentPort, Worker, workerData} from 'node:worker_threads';

const FPS = 30;
const ORDERS = {
  顺着放: list => list,
  倒着放: list => list.reverse(),
  打乱放: list => list.sort((a, b) => ((a * 7919) % 10007) - ((b * 7919) % 10007)),
};

if (!isMainThread) parentPort.postMessage(await play(workerData));

/** 每种顺序单开一个线程，源码从头加载，谁也沾不到谁改过的东西。keep 里的帧把内容整份带回来 */
async function play({order, keep}) {
  const {createTimeline} = await import('../src/stage/timeline');
  const {world} = await import('../src/world');
  const timeline = createTimeline(world.story);
  const path = world.createPath(timeline);
  const total = Math.round(timeline.total * FPS);
  const names = Object.keys(path).filter(name => typeof path[name] === 'function');
  const marks = new Array(total);
  const kept = {};
  for (const frame of ORDERS[order](Array.from({length: total}, (_, i) => i))) {
    const text = JSON.stringify(names.map(name => [name, call(path, name, frame / FPS)]));
    marks[frame] = createHash('md5').update(text).digest('base64');
    if (keep.includes(frame)) kept[frame] = Object.fromEntries(JSON.parse(text));
  }
  return {marks, kept};
}

/** 有的函数还要别的参数，只给秒数会报错，那就不归这里查 */
function call(path, name, t) {
  try {
    return path[name](t);
  } catch {
    return undefined;
  }
}

function run(order, keep = []) {
  return new Promise((done, fail) => {
    new Worker(new URL(import.meta.url), {workerData: {order, keep}}).once('message', done).once('error', fail);
  });
}

/** 两份内容里差得最多的那个数 */
function widest(a, b, where = '', best = {size: 0}) {
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) best = widest(a[key], b[key], where ? `${where}.${key}` : key, best);
    return best;
  }
  if (a === b) return best;
  const size = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)) : 1;
  return size > best.size ? {size, where, a, b} : best;
}

/** 都对得上就什么也不还；对不上，用一段话说清是哪几段、差得最多的是哪一帧的哪个数 */
export async function unsteady() {
  const orders = Object.keys(ORDERS);
  const [base, ...others] = await Promise.all(orders.map(order => run(order)));
  const wrong = base.marks.flatMap((mark, frame) => (others.some(one => one.marks[frame] !== mark) ? [frame] : []));
  if (!wrong.length) return undefined;
  const spans = [];
  for (const frame of wrong) {
    if (frame === spans.at(-1)?.[1] + 1) spans.at(-1)[1] = frame;
    else spans.push([frame, frame]);
  }
  const say = ([from, to]) => `${(from / FPS).toFixed(2)}～${(to / FPS).toFixed(2)} 秒`;

  // 从对不上的帧里匀着挑二十来帧，说出差得最多的是哪个数，好去源码里找。三种顺序都要比：有的错只在打乱时才露出来
  const keep = wrong.filter((_, i) => i % Math.ceil(wrong.length / 24) === 0);
  const [one, ...rest] = await Promise.all(orders.map(order => run(order, keep)));
  const gaps = keep.flatMap(frame => rest.map((other, i) => ({frame, other: orders[i + 1], ...widest(one.kept[frame], other.kept[frame])}))).sort((a, b) => b.size - a.size);
  const {frame, other, where, a, b} = gaps[0];
  return `有 ${wrong.length} 帧换个顺序画就变样：${spans.slice(0, 6).map(say).join('、')}${spans.length > 6 ? ' 等' : ''}，导出后会忽明忽暗。${where ? `差得最多的是第 ${frame} 帧的 ${where}，${orders[0]}是 ${a}，${other}是 ${b}。` : ''}`
    + '往回找是谁把共用的常量就地改了（*=、+=、push、sort、Object.assign），先拷一份再改，比如 const light = {...base}；用了 Math.random 或 Date 也会这样。';
}
