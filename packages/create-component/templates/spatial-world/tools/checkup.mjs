/**
 * 成片体检：把草稿或成片从头看到尾，列出肉眼容易漏的地方。只说看到了什么，是有意的还是出了错，你来判断。
 *
 *   node tools/checkup.mjs 草稿.mp4
 *   node tools/checkup.mjs 草稿.mp4 --pace                  # 多列节奏：每个镜头多长，每隔两秒多亮、动多少、声音多大
 *   node tools/checkup.mjs 草稿.mp4 --pace 3.2,5.87         # 再看这几个时刻，画面最大的一跳和声音最陡的一下各差几帧
 *   node tools/checkup.mjs 草稿.mp4 --phone 3.2,8,15        # 这几个时刻缩到手机那么大拼成一张图，看字幕和画面里的字读不读得清
 *   node tools/checkup.mjs 新.mp4 --before 旧.mp4           # 先说两版差在哪几秒、从哪一秒起错开，再出一张图，变得最多的几处上旧下新对着看
 *   node tools/checkup.mjs 草稿.mp4 --sheet                 # 出审片图：密帧、响度、旁白画在同一条时间轴上，短片一行十秒
 *
 * 列出：一闪而过的画面、忽明忽暗的段落、黑白和没内容的帧、几乎不动的段落、硬切和突变的位置、声音的响度和最长的一段无声。
 * 片里有旁白时，再一行一句列出旁白比底下的音乐和环境声高多少，句子的时间从 dist/cues.json 读，出草稿前跑过 plan.mjs 就有。
 * 帧号从 0 数，和拍图的帧号一致。只用机器上的 ffmpeg，两三分钟的片子十几秒看完。
 *
 * 两版对着看时，重新压缩、换了清晰度不算变；画面里比三十分之一屏还小、又很淡的改动看不出来。
 *
 * 它看不出来的：很小的东西没了几帧（1080p 里不到两百个像素宽）；小东西冒出来一下，雨点、枪火也这样，分不开；镜头正在猛甩时的闪；整幅只忽闪一点点（亮度差不到百分之三）；颜色慢慢变错。
 */
import {spawn} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {availableParallelism} from 'node:os';
import {differ as versus, ear, framed, halve, pairs, plot, review} from './sheets.mjs';

const stop = text => { console.error(text); process.exit(1); };
const file = process.argv[2];
if (!file) stop('用法：node tools/checkup.mjs 草稿.mp4 [--pace [秒,秒]] [--phone 秒,秒] [--before 旧.mp4] [--sheet]');
/** 没写是 undefined，写了就是后面那串秒数 */
const moments = name => {
  const at = process.argv.indexOf(`--${name}`), list = process.argv[at + 1] ?? '';
  return at < 0 ? undefined : list.startsWith('--') ? [] : list.split(',').filter(Boolean).map(Number).filter(Number.isFinite);
};
const [pace, phone, sheet] = [moments('pace'), moments('phone'), moments('sheet')];
const before = process.argv.includes('--before') ? process.argv[process.argv.indexOf('--before') + 1] : undefined;
if (process.argv.includes('--before') && !existsSync(before ?? '')) stop(`--before 后面写旧的那份：没找到 ${before ?? '文件名'}`);

/** 跑一条命令。take 一块块接住画面，不写就把打印的字收回来；also 接第二路画面，input 是喂进去的 */
const run = (name, args, take, {also, input} = {}) => new Promise(done => {
  const child = spawn(name, args, {stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe', ...(also ? ['pipe'] : [])]});
  child.stdin?.on('error', () => {}).end(input);
  child.stdio[3]?.on('data', also);
  let [out, log] = ['', ''];
  child.on('error', () => stop(`这台机器上没有 ${name}。装好 ffmpeg 再跑：Mac 用 brew install ffmpeg，Windows 用 winget install ffmpeg，Linux 用 apt install ffmpeg。`));
  child.stdout.on('data', take ?? (part => { out += part; }));
  child.stderr.on('data', part => { log += part; });
  child.on('close', code => done({code, out, log}));
});
const lastLine = text => text.trim().split('\n').at(-1);
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

const probe = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,avg_frame_rate,duration', '-of', 'json', file]);
const streams = probe.code ? [] : JSON.parse(probe.out).streams;
const video = streams.find(one => one.codec_type === 'video');
const audio = streams.find(one => one.codec_type === 'audio');
if (!video) stop(`打不开 ${file}，或者里面没有画面。${lastLine(probe.log)}`);
const [top, bottom] = video.avg_frame_rate.split('/').map(Number);
const fps = top / bottom || 30;

// ---------------------------------------------------------------- 看：缩成长边 160 的小图，切成 10x10 的格子，一帧帧记下每格变了多少
const CELL = 10;
const MOST = 3;   // 最多几帧算“一闪”
const longer = Math.max(video.width, video.height);
const [cols, rows] = [video.width, video.height].map(x => Math.max(1, Math.round((x / longer) * 16)));
const [wide, tall, cells] = [cols * CELL, rows * CELL, cols * rows];
const second = Math.round(fps);
const kept = Array.from({length: second + 1}, () => new Uint8Array(wide * tall * 3));   // 只留最近一秒，片子再长也不占内存
const change = Array.from({length: MOST + 2}, () => []);   // change[k][t]：第 t 帧和它前面第 k 帧，每格差多少，0 到 255
const [alike, blank, still, detail, glow] = [[], [], [], [], []];   // detail[t]：第 t 帧每格里明暗起伏多大，有没有东西看它；glow[t]：整幅平均多亮
let count = 0;

const cellOf = (x, y) => Math.floor(y / CELL) * cols + Math.floor(x / CELL);
const differ = (now, before) => {
  const sum = new Float32Array(cells);
  for (let y = 0, i = 0; y < tall; y += 1) for (let x = 0; x < wide; x += 1, i += 3) sum[cellOf(x, y)] += Math.abs(now[i] - before[i]) + Math.abs(now[i + 1] - before[i + 1]) + Math.abs(now[i + 2] - before[i + 2]);
  return sum.map(x => x / (CELL * CELL * 3));
};
/** 两帧的轮廓像不像：同一个画面接近 1，换了镜头接近 0。只是变亮变暗不影响 */
const outline = (now, before) => {
  let [both, a, b] = [0, 1, 1];
  const step = (map, i, to) => Math.max(-60, Math.min(60, map[i + to] + map[i + to + 1] + map[i + to + 2] - map[i] - map[i + 1] - map[i + 2]));
  for (let y = 0; y < tall - 1; y += 1) for (let x = 0; x < wide - 1; x += 1) for (const to of [3, wide * 3]) {
    const i = (y * wide + x) * 3;
    const [p, q] = [step(now, i, to), step(before, i, to)];
    both += p * q; a += p * p; b += q * q;
  }
  return both / Math.sqrt(a * b);
};
/** 每格多亮、明暗起伏多大，整幅最亮的一点 */
const look = now => {
  const [sum, square] = [new Float32Array(cells), new Float32Array(cells)];
  let peak = 0;
  for (let y = 0, i = 0; y < tall; y += 1) for (let x = 0; x < wide; x += 1, i += 3) {
    const light = now[i] * 0.3 + now[i + 1] * 0.59 + now[i + 2] * 0.11;
    sum[cellOf(x, y)] += light;
    square[cellOf(x, y)] += light * light;
    peak = Math.max(peak, light);
  }
  const light = sum.map(x => x / (CELL * CELL));
  return {light, peak, rough: square.map((x, i) => Math.sqrt(Math.max(0, x / (CELL * CELL) - light[i] ** 2)))};
};
const small = [];   // 每帧的小图，两版对着看时才留
const see = () => {
  const now = kept[count % kept.length];
  if (before) small.push(halve(now, wide, tall));
  const back = k => kept[(count - k) % kept.length];
  for (let k = 1; k < change.length; k += 1) change[k].push(count >= k ? differ(now, back(k)) : new Float32Array(cells));
  alike.push(count ? outline(now, back(1)) : 1);
  const {light, peak, rough} = look(now);
  detail.push(rough);
  glow.push(mean(light));
  const things = rough.filter(x => x > 2.5).length;
  blank.push(peak < 48 && Math.max(...light) < 16 ? '全黑' : Math.min(...light) > 238 ? '全白' : things ? '' : '几乎没内容');
  // 和一秒前比，有东西的格子里动了的不到一成半。只有字幕在换也算没动
  const moved = count >= second && things ? differ(now, back(second)) : undefined;
  still.push(!!moved && rough.filter((x, i) => x > 2.5 && moved[i] > 1.2).length < things * 0.15);
  count += 1;
};
const cuesFile = new URL('../dist/cues.json', import.meta.url);
const cues = existsSync(cuesFile) ? JSON.parse(readFileSync(cuesFile, 'utf8')) : undefined;
const spoken = cues?.narration ?? [];
const power = [];   // 每帧声音的能量，量节奏时才用
const fine = [];    // 每 20 毫秒声音的能量，量旁白时才用
const [RATE, HOP, FINE] = [24000, Math.round(24000 / fps), 480];
let [energy, got, spare, sip, sipped] = [0, 0, Buffer.alloc(0), 0, 0];
const [RATIO, THREADS] = [`scale=${wide}:${tall}:flags=area`, ['-threads', String(Math.min(4, availableParallelism()))]];
const [hear, hearOld, old] = [ear(RATE, HOP), ear(RATE, HOP), []];
const shown = [], grid = sheet && plot(video, Number(video.duration) || 60);
const listen = part => {
  const all = Buffer.concat([spare, part]), bytes = all.length - (all.length % 4);
  for (let i = 0; i < bytes; i += 4) {
    const loud = all.readFloatLE(i) ** 2;
    energy += loud;
    sip += loud;
    if ((sipped += 1) === FINE) { fine.push(sip / FINE); [sip, sipped] = [0, 0]; }
    if ((got += 1) === HOP) { power.push(energy / HOP); [energy, got] = [0, 0]; }
  }
  spare = all.subarray(bytes);
};
const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgb24'], sound = (from, take) => run('ffmpeg', ['-nostdin', '-v', 'error', '-i', from, '-map', '0:a:0?', '-f', 'f32le', '-ac', '1', '-ar', String(RATE), '-'], take);
const [seen, heard] = await Promise.all([
  run('ffmpeg', ['-nostdin', '-v', 'error', ...THREADS, '-i', file, '-filter_complex', `[0:v:0]split=${grid ? 2 : 1}[a]${grid ? '[b]' : ''};[a]${RATIO},setpts=N/${fps}/TB[small]${grid
    ? `;[b]select='gte(n,ceil(selected_n*${grid.every * fps}))',scale=${grid.w}:${grid.h}:flags=area,setpts=N/${fps}/TB[row]` : ''}`,
  '-map', '[small]', ...raw, 'pipe:1', ...(grid ? ['-map', '[row]', ...raw, 'pipe:3'] : [])], framed(wide * tall * 3, now => { kept[count % kept.length].set(now); see(); }), grid ? {also: framed(grid.size, one => shown.push(one.slice()))} : {}),
  audio && run('ffmpeg', ['-nostdin', '-hide_banner', '-i', file, '-map', '0:a:0', '-af', 'silencedetect=noise=-60dB:d=0.3,ebur128=framelog=verbose', '-f', 'null', '-']),
  audio && (pace || sheet || before || spoken.length) && sound(file, part => { listen(part); if (before) hear.take(part); }),
  before && run('ffmpeg', ['-nostdin', '-v', 'error', ...THREADS, '-i', before, '-map', '0:v:0', '-vf', `fps=${fps},${RATIO}`, ...raw, '-'], framed(wide * tall * 3, now => old.push(halve(now, wide, tall)))),
  before && sound(before, hearOld.take),
]);
if (!count) stop(`画面读不出来。${lastLine(seen.log)}`);

// ---------------------------------------------------------------- 找
const whole = change[1].map(mean);
const many = (t, over) => change[1][t].filter(x => x > over).length;

// 突变：这一帧的变化远大于前后几帧。前后最大的那个不算，挨着的两下才都认得出来
const jumps = [];
for (let t = 1; t < count; t += 1) {
  const near = [...whole.slice(Math.max(1, t - 4), t), ...whole.slice(t + 1, t + 5)].sort((a, b) => b - a);
  if (whole[t] > 8 && whole[t] > 3 * (near[1] ?? 0)) jumps.push(t);
}
// 轮廓全变了是换镜头；轮廓还在，是同一个镜头里爆闪、闪电、东西忽然冒出来
const isCut = t => alike[t] < 0.25 && many(t, 8) > cells * 0.7;

/** 往外扩 reach 格。写了 yes 就一直扩下去，把挨着的、符合条件的都连上 */
const around = (from, reach, yes) => {
  const group = new Set(from);
  for (const at of yes ? group : [...group]) for (let y = -reach; y <= reach; y += 1) for (let x = -reach; x <= reach; x += 1) {
    const [c, r] = [(at % cols) + x, Math.floor(at / cols) + y];
    if (c >= 0 && c < cols && r >= 0 && r < rows && (!yes || yes(r * cols + c))) group.add(r * cols + c);
  }
  return group;
};
/** 某几帧里每格动得最厉害的一次，当作这里平时的动静 */
const usual = times => Array.from({length: cells}, (_, i) => Math.max(0, ...times.map(t => change[1][t]?.[i] ?? 0)));
/** 把合格的格子连成片，周围平时就在大动的不要：那是飞过去的东西 */
const patches = (hit, jump, calm) => {
  const [done, out] = [new Set(), []];
  for (let i = 0; i < cells; i += 1) {
    if (done.has(i) || !hit(i)) continue;
    const group = around([i], 1, hit);
    for (const x of group) done.add(x);
    const size = mean([...group].map(x => jump[x]));
    const near = [...around(group, 2)].map(x => calm[x]).sort((x, y) => x - y);
    if (group.size > 1 && size > 20 && near[Math.floor(near.length * 0.9)] < 0.6 * size) out.push({group, size});
  }
  return out;
};
const rough = (t, group) => mean([...group].map(i => detail[t][i]));

// 一闪：变过去又变回来，前后两头对得上
const flashes = [];
for (let long = 1; long <= MOST; long += 1) for (let t = long + 2; t + long * 2 + 1 < count; t += 1) {
  const [enter, leave, across] = [change[1][t], change[1][t + long], change[long + 1][t + long]];
  const [before, after] = [change[long + 1][t - 1], change[long + 1][t + long * 2 + 1]];   // 镜头在推的时候，隔这么几帧本来就会差一些
  const calm = usual([t - 2, t - 1, t + long + 1, t + long + 2]);
  const jump = Array.from(enter, (x, i) => Math.min(x, leave[i]));
  const hit = i => jump[i] > 8 && jump[i] > 2.5 * calm[i] && (across[i] < 0.35 * jump[i] || across[i] < Math.min(0.7 * jump[i], 1.3 * before[i], 1.3 * after[i]));
  for (const {group, size} of patches(hit, jump, calm)) {
    // 甩镜头：别处也忽然变了，而且变不回来
    const others = jump.filter((_, i) => !hit(i) && Math.max(enter[i], leave[i]) > Math.max(size / 2, 2.5 * calm[i]) && across[i] > 0.5 * Math.max(enter[i], leave[i])).length;
    // 冒出来又没了的小东西，雨点、枪火、飞过的船都是这样，不报；本来有的东西没了几帧，才像出错
    const came = rough(t + (long >> 1), group) > 1.3 * Math.min(rough(t - 1, group), rough(t + long, group));
    if (others < group.size * 0.6 && (!came || group.size > cells / 3)) flashes.push({from: t, to: t + long - 1, group});
  }
}
// 忽明忽暗：整幅一帧就跳亮（或跳暗），两帧内又回来一大半，十帧内再来，至少三下。爆炸、闪电是突然亮、慢慢暗，不算
const flickers = [];
for (let t = 1; t + 2 < count; t += 1) {
  const jump = glow[t] - glow[t - 1];
  const back = Math.max(...[1, 2].map(k => (glow[t] - glow[t + k]) * Math.sign(jump)));
  if (Math.abs(jump) < 6 || back < Math.max(6, Math.abs(jump) / 2)) continue;
  const last = flickers.at(-1);
  if (last && t - last.to <= 10) { last.to = t; last.times += 1; } else flickers.push({from: t, to: t, times: 1});
  t += 1;   // 跳回来的那一帧不另算一下
}
// 换镜头的前后几帧里，有一块先没了，或者晚到了
const edges = new Map();
for (const cut of jumps.filter(isCut)) for (let gap = 1; gap <= MOST; gap += 1) for (const t of [cut - gap, cut + gap]) {
  if (t < 4 || t + 4 >= count || jumps.includes(t)) continue;
  const calm = usual([1, 2, 3, 4].map(x => (t < cut ? t - x : t + x)).concat(Array.from({length: gap - 1}, (_, x) => Math.min(t, cut) + 1 + x)));
  for (const {group, size} of patches(i => change[1][t][i] > Math.max(12, 3 * calm[i]), change[1][t], calm)) {
    // 只有一两行高的是字幕在换；整幅都在动的是镜头在甩
    const others = change[1][t].filter((x, i) => !group.has(i) && x > Math.max(8, size / 3)).length;
    const high = new Set([...group].map(i => Math.floor(i / cols))).size;
    if (high > 2 && others < group.size * 0.6) edges.set(cut, [...(edges.get(cut) ?? []), {from: Math.min(t, cut), to: Math.max(t, cut) - 1, group, early: t < cut}]);
  }
}

// ---------------------------------------------------------------- 说
const at = t => (t / fps).toFixed(1);
const when = ({from, to}) => (from === to ? `${at(from)} 秒（第 ${from} 帧）` : `${at(from)}–${at(to + 1)} 秒（第 ${from}–${to} 帧）`);
const place = group => {
  if (group.size > cells * 0.6) return '整个画面';
  const [x, y] = [mean([...group].map(i => (i % cols) + 0.5)) / cols, mean([...group].map(i => Math.floor(i / cols) + 0.5)) / rows].map(z => Math.min(2, Math.floor(z * 3)));
  return ['左上角', '上边', '右上角', '左边', '正中', '右边', '左下角', '下边', '右下角'][y * 3 + x];
};
/** 连着的帧并成一段 */
const spans = (yes, apart = 1) => {
  const out = [];
  for (let t = 0; t < count; t += 1) if (yes(t)) { if (out.length && t - out.at(-1).to <= apart) out.at(-1).to = t; else out.push({from: t, to: t}); }
  return out;
};
const lines = [];
/** 最多列十二处，多的只说还有几处 */
const list = (title, items) => {
  if (items.length) lines.push([`${title}：`, ...items.slice(0, 12), ...(items.length > 12 ? [`另有 ${items.length - 12} 处`] : [])].join('\n  '));
};

const odd = [];
const taken = new Set();
for (const {from, to, times} of flickers.filter(one => one.times > 2)) {
  odd.push({from, to, say: `整个画面忽明忽暗，跳了 ${times} 次`});
  for (let t = from - 1; t <= to + 2; t += 1) taken.add(t);
}
// 黑一下、白一下：短的要突然来突然走才算，慢慢暗下去的不算
const empty = ['全黑', '全白', '几乎没内容'].flatMap(kind => spans(t => blank[t] === kind).map(one => ({...one, kind, long: one.to - one.from + 1})));
for (const {from, to, kind, long} of empty) {
  if (long > MOST || taken.has(from) || kind === '几乎没内容' || !from || to === count - 1 || Math.min(whole[from], whole[to + 1]) < 8) continue;
  odd.push({from, to, say: `${kind}，只有 ${long} 帧${jumps.includes(from) && alike[from] < 0.25 ? '' : '，前后都正常'}`});
  for (let t = from; t <= to + 1; t += 1) taken.add(t);
}
// 两次突变挨着，中间那几帧和前后都不一样：多半在换镜头的地方早了或晚了几帧
jumps.forEach((t, i) => {
  const next = jumps[i + 1];
  if (next === undefined || next - t > MOST || taken.has(t) || !(isCut(t) || isCut(next))) return;
  odd.push({from: t, to: next - 1, say: `这 ${next - t} 帧和前后都不一样，挨着硬切`});
  for (let x = t; x <= next; x += 1) taken.add(x);
});
const merged = [];
for (const found of edges.values()) {
  const {from, to, group, early} = found.sort((a, b) => b.group.size - a.group.size)[0];
  if (!taken.has(from)) odd.push({from, to, say: early ? `离换镜头还有 ${to - from + 1} 帧，${place(group)}先变了一块` : `换过来的头 ${to - from + 1} 帧，${place(group)}有一块和后面不一样`});
}
for (const one of flashes.filter(({from}) => !taken.has(from)).sort((a, b) => a.from - b.from)) {
  const last = merged.at(-1);
  if (last && one.from <= last.to + 1) { if (one.group.size > last.group.size) last.group = one.group; } else if (last && one.from - last.to < second) { last.times += 1; last.to = one.to; } else merged.push({...one, times: 1});
}
for (const {from, to, group, times} of merged) odd.push({from, to, say: times > 1 ? `${place(group)}这样闪了 ${times} 次` : `${place(group)}变了 ${to - from + 1} 帧又变回来`});
odd.sort((a, b) => a.from - b.from);
list('一闪而过', odd.map(one => `${when(one)}${one.say}`));
list('空画面', empty.filter(({from, kind, long}) => long >= fps * (kind === '几乎没内容' ? 0.5 : 0.3) || !from).sort((a, b) => a.from - b.from).map(one => `${when(one)}${one.kind}`));
list('几乎不动', spans(t => still[t]).map(({from, to}) => ({from: from - second, to})).filter(({from, to}) => to - from + 1 > 3 * fps).map(one => `${when(one)}${((one.to - one.from + 1) / fps).toFixed(1)} 秒没怎么动`));
if (!lines.length) lines.push('没有一闪、空画面和不动的段落。');

const rest = jumps.filter(t => !taken.has(t) && !merged.some(({from, to}) => t >= from && t <= to + 1));
for (const [title, found] of [['硬切', rest.filter(isCut)], ['没换镜头，画面忽然变了一大块（爆闪、东西冒出来或没了、接缝）', rest.filter(t => !isCut(t))]]) {
  if (found.length) lines.push(`${title}，${found.length} 处：第 ${found.slice(0, 40).join('、')} 帧${found.length > 40 ? '……' : ''}`);
}

const total = count / fps;
if (heard) {
  const loud = Number(heard.log.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0] ?? -70);
  const starts = [...heard.log.matchAll(/silence_start: (-?[\d.]+)/g)].map(one => Math.max(0, Number(one[1])));
  const ends = [...heard.log.matchAll(/silence_end: ([\d.]+)/g)].map(one => Number(one[1]));
  const ending = Math.min(total, Number(audio.duration) || total);
  const quiet = starts.map((from, i) => ({from, to: ends[i] ?? ending}));
  if (total - ending > 0.3) { const last = quiet.at(-1); if (last && ending - last.to < 0.1) last.to = total; else quiet.push({from: ending, to: total}); }   // 声音比画面先完
  const most = quiet.sort((a, b) => b.to - b.from - a.to + a.from)[0];
  lines.push(loud <= -69 ? '声音：整片没有声音' : `声音：整片响度 ${loud} LUFS，${most ? `最长一段完全没声音 ${(most.to - most.from).toFixed(1)} 秒（${most.from.toFixed(1)}–${most.to.toFixed(1)} 秒）` : '没有断声'}`);
} else lines.push('声音：没有声音轨');
if (seen.code || Number(video.duration) * fps - count > 2) lines.push(`只读到第 ${count - 1} 帧，后面读不出来，文件可能没下完：${lastLine(seen.log)}`);

// 旁白比底声高多少：念字的时候有多响，减去这一句字与字之间停顿时有多响。停顿里只剩音乐和环境声，而且正被旁白压着。
// 句子前后的声音不算：念完落下来的一声钟不碍着听清这一句
if (audio && spoken.length && Math.abs(cues.seconds - total) > 0.5) lines.push(`旁白没量：dist/cues.json 是 ${cues.seconds.toFixed(1)} 秒，和这份片子不一样长。重跑 plan.mjs 再出草稿就能量。`);
else if (audio && spoken.length) {
  const between = (from, to) => fine.slice(Math.max(0, Math.ceil(from * 50)), Math.max(0, Math.floor(to * 50)));
  const db = x => 10 * Math.log10(x + 1e-9);
  const rows = spoken.map(({start, seconds, words = [], text: line = ''}, i) => {
    const text = line.length > 16 ? `${line.slice(0, 15)}…` : line;
    // 录音多半只给每个字从哪一刻念起。没给念完的时刻，就当一个字最长念 0.3 秒，后面空出来的才是停顿
    const until = ([word, from, to]) => to ?? from + 0.3 * word.replace(/[\s\p{P}]/gu, '').length;
    const end = start + seconds, gaps = words.slice(1).map(([, from], k) => [until(words[k]), from]).filter(([a, b]) => b - a > 0.16).map(([a, b]) => [start + a, start + b]);
    // 一口气念完、没有停顿的，取这一句里最轻的一成。字和字挨着，那里还带着一点人声，真正的差只会更大
    const inside = between(start, end).sort((a, b) => a - b), under = gaps.length ? gaps.flatMap(([a, b]) => between(a + 0.06, b - 0.02)) : inside.slice(0, Math.ceil(inside.length / 10)), voice = words.length ? words.flatMap(([, a, b]) => between(start + a, start + (b ?? a + 0.15))) : between(start, end);
    const name = `${String(i + 1).padStart(4)}  ${start.toFixed(1).padStart(5)} 秒`;
    if (!under.length || !voice.length) return `${name}  太短，量不出  ${text}`;
    const [said, rest] = [mean(voice), under.sort((a, b) => a - b)[under.length >> 1]], over = db(Math.max(1e-9, said - rest)) - db(rest);
    return `${name}  ${rest < 1e-7 ? '底下没有声音' : over < -6 ? '被底声盖住了' : `${over < -0.5 ? '低' : '高'} ${Math.abs(over).toFixed(0).padStart(2)} 分贝`}${gaps.length ? '' : '（没有停顿，取最轻处，实际更高）'}  ${text}`;
  });
  lines.push([`旁白比底声高多少，${rows.length} 句：`, ...rows].join('\n  '));
}

if (before) {
  if (!old.length) stop(`打不开 ${before}，或者里面没有画面。`);
  const [w, h] = [wide >> 1, tall >> 1], cell = CELL >> 1, squares = {cells, cols, rows, each: cell * cell, of: Array.from({length: w * h}, (_, p) => Math.floor(Math.floor(p / w) / cell) * cols + Math.floor((p % w) / cell))};
  const {lines: found, picks} = versus({frames: small, sound: hear.rows}, {frames: old, sound: hearOld.rows}, squares, fps, place);
  console.log(found.join('\n'));
  if (picks.length) console.log(`对着看的图：${await pairs(run, picks, {file, before, video, grid: squares, fps, name: `${file.replace(/\.[^.]*$/, '')}-对比.jpg`})}`);
  console.log('');
}
console.log(`${total.toFixed(1)} 秒，${count} 帧，${video.width}×${video.height}，每秒 ${Number(fps.toFixed(2))} 帧\n${lines.join('\n')}`);

if (pace) {
  const decibel = list => (list.length ? (10 * Math.log10(mean(list) + 1e-12)).toFixed(0) : '无');
  const cuts = [0, ...jumps.filter(isCut), count];
  console.log(`\n每个镜头几秒：${cuts.slice(1).map((to, i) => ((to - cuts[i]) / fps).toFixed(1)).join(' ')}`);
  const every = Math.max(2, Math.ceil(total / 40));   // 片子长就放宽一些，最多四十行
  console.log(`每 ${every} 秒：多亮（0 到 255）、动多少（平常／最大，0 到 255）、声音（dB）`);
  for (let from = 0; from < count; from += every * second) {
    const to = Math.min(count, from + every * second), moves = whole.slice(Math.max(1, from), to).sort((a, b) => a - b);
    console.log(`  ${at(from).padStart(5)}  亮 ${mean(glow.slice(from, to)).toFixed(0).padStart(3)}  动 ${(moves[moves.length >> 1] ?? 0).toFixed(1).padStart(4)}／${(moves.at(-1) ?? 0).toFixed(0).padStart(3)}  声 ${decibel(power.slice(from, to))}`);
  }
  const sharpest = (t, rise) => {
    let best = Math.max(1, t - 12);
    for (let k = best; k <= Math.min(count - 1, t + 12); k += 1) if (rise(k) > rise(best)) best = k;
    return `${best < t ? '早' : best > t ? '晚' : '正好'}${best === t ? '' : ` ${Math.abs(best - t)} 帧`}`;
  };
  for (const time of pace) {
    const t = Math.min(count - 1, Math.max(1, Math.round(time * fps))), loud = k => 10 * Math.log10((power[k] ?? 0) + 1e-9);
    console.log(`${time} 秒前后：画面最大的一跳${sharpest(t, k => whole[k] + Math.abs(glow[k] - glow[k - 1]))}${power.length ? `，声音最陡的一下${sharpest(t, k => loud(k) - loud(k - 1))}` : ''}`);
  }
}
if (phone?.length) {
  const frames = [...new Set(phone.map(x => Math.min(count - 1, Math.max(0, Math.round(x * fps)))))].sort((a, b) => a - b), across = Math.min(3, frames.length);
  const sheet = `${file.replace(/\.[^.]*$/, '')}-手机大小.jpg`;
  const made = await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', file, '-vf', `select='${frames.map(t => `eq(n\\,${t})`).join('+')}',scale=390:-2:flags=area,tile=${across}x${Math.ceil(frames.length / across)}:padding=8`, '-frames:v', '1', '-q:v', '2', sheet]);
  console.log(made.code ? `手机大小的图没拼成：${lastLine(made.log)}` : `手机大小的图：${sheet}，从左到右是第 ${frames.join('、')} 帧，一格宽 390，按原尺寸看`);
}
if (sheet) {
  const said = cues && Math.abs(cues.seconds - total) <= 0.5 ? spoken : [];
  const files = await review(run, {frames: shown, power, cuts: jumps.filter(isCut), spoken: said, total, fps, name: `${file.replace(/\.[^.]*$/, '')}-审片图.jpg`}, grid);
  console.log(`审片图：${files.join('、')}`);
}
