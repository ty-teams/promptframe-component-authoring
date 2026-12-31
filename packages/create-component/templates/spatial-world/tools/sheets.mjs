/**
 * checkup.mjs 用的两张图：审片图（密帧、响度、旁白同一条时间轴），和改前改后对着看的图。不用单独运行。
 */
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const median = list => [...list].sort((a, b) => a - b)[list.length >> 1];

/** 把源源不断的字节切成一帧一帧，每帧给的是同一块内存，要留就复制 */
export const framed = (size, each) => {
  const frame = new Uint8Array(size);
  let filled = 0;
  return part => {
    for (let at = 0; at < part.length;) {
      const many = Math.min(part.length - at, size - filled);
      frame.set(part.subarray(at, at + many), filled);
      at += many;
      filled += many;
      if (filled === size) { filled = 0; each(frame); }
    }
  };
};
/** 长宽各缩一半，整部片子留在内存里也不大 */
export const halve = (now, wide, tall) => {
  const [w, h] = [wide >> 1, tall >> 1], out = new Uint8Array(w * h * 3), row = wide * 3;
  for (let y = 0, o = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) for (let c = 0, i = y * 2 * row + x * 6; c < 3; c += 1, i += 1, o += 1) out[o] = (now[i] + now[i + 3] + now[i + row] + now[i + row + 3] + 2) >> 2;
  return out;
};
/** 听一条单声道的声音，每帧记下低、中低、中高、高四段各有多少能量 */
export const ear = (rate, hop) => {
  const rows = [], pass = [200, 1000, 4000].map(hz => 1 - Math.exp((-2 * Math.PI * hz) / rate)), low = [0, 0, 0];
  let [sum, got, spare] = [[0, 0, 0, 0], 0, Buffer.alloc(0)];
  return {rows, take: part => {
    const all = Buffer.concat([spare, part]), bytes = all.length - (all.length % 4);
    for (let i = 0; i < bytes; i += 4) {
      const x = all.readFloatLE(i);
      for (let k = 0; k < 3; k += 1) low[k] += (x - low[k]) * pass[k];
      sum[0] += low[0] ** 2; sum[1] += (low[1] - low[0]) ** 2; sum[2] += (low[2] - low[1]) ** 2; sum[3] += (x - low[2]) ** 2;
      if ((got += 1) === hop) { rows.push(sum.map(one => one / hop)); [sum, got] = [[0, 0, 0, 0], 0]; }
    }
    spare = all.subarray(bytes);
  }};
};

/**
 * 两版怎么对上：新片一段段对着旧片的哪里。中间插了、删了、换了一段，后面整体错开，也找得回来。
 * 交回每一帧错开多少：旧片第几帧减新片第几帧，没有对应是 undefined。
 */
const align = (now, old, grid, fps) => {
  const [N, M, C] = [now.length, old.length, grid.cells];
  // 每帧只看每格平均多亮，够认出是不是同一刻
  const light = frames => {
    const out = new Uint8Array(frames.length * C);
    frames.forEach((frame, t) => {
      const sum = new Uint32Array(C);
      for (let i = 0, p = 0; i < frame.length; i += 3, p += 1) sum[grid.of[p]] += frame[i] + frame[i + 1] * 2 + frame[i + 2];
      for (let c = 0; c < C; c += 1) out[t * C + c] = sum[c] / (grid.each * 4);
    });
    return out;
  };
  const [a, b] = [light(now), light(old)];
  const gap = (t, j) => {
    let sum = 0;
    for (let c = 0, p = t * C, q = j * C; c < C; c += 1, p += 1, q += 1) sum += Math.abs(a[p] - b[q]);
    return sum / C;
  };
  // 两个不相干的时刻平常差多少，这部片暗，差得就小
  const none = Math.max(3, 0.35 * median(Array.from({length: 401}, (_, i) => gap(Math.floor((i / 401) * N), Math.floor(((i * 0.618) % 1) * M)))));
  const turn = none * fps * 0.6;   // 换一次对法要付的代价：少说能多对上半秒多才值得
  const step = Math.max(1, Math.ceil((N * M * C) / 6e8)), S = N + M - 1, rows = Math.ceil(N / step);
  let [best, next] = [new Float32Array(S).fill(turn), new Float32Array(S)];
  best[N - 1] = 0;   // 旧帧减新帧，加 N-1；一开始当作对齐
  let lost = turn / 2;
  const [came, ahead, stay] = [new Uint8Array(rows * S), new Int32Array(rows), new Uint8Array(rows)];
  for (let i = 0; i < rows; i += 1) {
    const t = i * step;
    let top = 0;
    for (let s = 1; s < S; s += 1) if (best[s] < best[top]) top = s;
    ahead[i] = top;
    const [jump, back] = [best[top] + turn, lost + turn / 2];
    next.fill(Infinity);
    for (let j = 0; j < M; j += 1) {
      const s = j - t + N - 1, from = Math.min(best[s], jump, back);
      came[i * S + s] = from === best[s] ? 0 : from === jump ? 1 : 2;
      next[s] = from + gap(t, j) * step;
    }
    stay[i] = lost <= best[top] + turn / 2 ? 1 : 0;
    lost = Math.min(lost, best[top] + turn / 2) + none * step;
    [best, next] = [next, best];
  }
  // 从最后往回认：每次抽查的那一帧错开多少，没有对应是 undefined
  const shifts = [];
  let s = best.reduce((m, x, i) => (x < best[m] ? i : m), 0);
  if (lost < best[s]) s = -1;
  for (let i = rows - 1; i >= 0; i -= 1) {
    shifts[i] = s < 0 ? undefined : s - N + 1;
    const how = s < 0 ? (stay[i] ? 0 : 1) : came[i * S + s];
    if (how) s = how === 1 ? ahead[i] : -1;
  }
  const shift = [];
  shifts.forEach((one, i) => {
    const [t, then] = [i * step, i + 1 < rows ? shifts[i + 1] : one], room = Math.min(step, N - t);
    const cost = (k, x) => (k === undefined ? none : x + k >= 0 && x + k < M ? gap(x, x + k) : 999);
    // 两次抽查之间哪一帧换的对法，取最省的那一处
    let [cut, least] = [room, Infinity];
    if (one !== then) for (let c = 1; c <= room; c += 1) {
      let sum = 0;
      for (let x = 1; x < room; x += 1) sum += cost(x < c ? one : then, t + x);
      if (sum < least) [cut, least] = [c, sum];
    }
    // 抽查的最后一格可能跨过旧片的结尾。超出去的帧没有对应，按新增片段算。
    for (let x = 0; x < room; x += 1) {
      const offset = x < cut ? one : then;
      shift[t + x] = offset !== undefined && t + x + offset >= 0 && t + x + offset < M ? offset : undefined;
    }
  });
  // 一段没对上，前后错开的一样多：是原地重做，不是换了长短
  for (let t = 0; t < N;) {
    let to = t;
    while (to + 1 < N && shift[to + 1] === shift[t]) to += 1;
    const [left, right] = [t ? shift[t - 1] : 0, to + 1 < N ? shift[to + 1] : M - N];
    if (shift[t] === undefined && left === right) shift.fill(left, t, to + 1);
    t = to + 1;
  }
  return shift;
};

/** 连着的并成一段，隔不到 apart 帧的也算连着 */
const runs = (kinds, apart) => {
  const out = [];
  kinds.forEach((kind, t) => {
    const last = out.at(-1);
    if (kind && last?.kind === kind && t - last.to <= apart) last.to = t; else if (kind) out.push({kind, from: t, to: t});
  });
  return out;
};
/**
 * 新旧两版差在哪。now、old 各是 {frames, sound}，frames 是每帧的小图，sound 是每帧四段声音。
 * 画面看每格差多少；声音看每段频率响了还是轻了，所以重新压缩一遍不算变。
 */
export const differ = (now, old, grid, fps, place) => {
  const [N, M] = [now.frames.length, old.frames.length], shift = align(now.frames, old.frames, grid, fps);
  const seconds = t => (t / fps).toFixed(2).replace(/(\.\d)0$/, '$1'), span = (from, to) => `${seconds(from)}–${seconds(to)} 秒`;
  const cells = shift.map((k, t) => {
    const sum = new Float32Array(grid.cells), [a, b] = [now.frames[t], old.frames[t + k]];
    if (k !== undefined) for (let i = 0, p = 0; i < a.length; i += 3, p += 1) sum[grid.of[p]] += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    return sum.map(x => x / (grid.each * 3));
  });
  // 清晰度、压缩不同，没改过的地方也会差一点。先看这两版平常差多少，再定差多大算变
  const usually = cells.filter((_, t) => shift[t] !== undefined).map(all => Math.max(...all)).sort((a, b) => a - b), calm = usually[usually.length >> 2] ?? 0;
  const changed = cells.map(all => {
    const group = [...all.keys()].filter(i => all[i] > Math.max(4, Math.min(8, calm * 2.5)));
    return {group, size: group.reduce((sum, i) => sum + all[i], 0) / grid.cells};
  });
  const kinds = changed.map(({group}) => (group.length > grid.cells * 0.3 ? 2 : group.length ? 1 : 0));
  // 前后半秒里哪种多就算哪种，免得一段变化碎成十几段。只有一两帧、但变了一大片的照样留着
  const reach = Math.round(fps / 4), smooth = kinds.map((_, t) => median(kinds.slice(Math.max(0, t - reach), t + reach + 1)) || (kinds[t] === 2 ? 2 : 0));

  // 对不上的地方：新片 from 到 to 占了旧片 was 到 end 的位置
  const seams = [];
  for (let t = 0, [mine, his] = [0, 0]; t <= N; t += 1) {   // mine、his：上一段对上的，各到哪一帧为止
    if (t < N && shift[t] === undefined) continue;
    if (t !== mine || (t < N ? t + shift[t] : M) !== his) {
      let [from, to] = [mine, t];
      // 挨着它、不到五秒的一段也变了，是同一处改动，算在一起
      const [head, tail] = [from, to];
      while (from > 0 && smooth[from - 1] === 2 && shift[from - 1] !== undefined) from -= 1;
      while (to < N && smooth[to] === 2 && shift[to] !== undefined) to += 1;
      if (head - from > fps * 5) from = head;
      if (to - tail > fps * 5) to = tail;
      const last = seams.at(-1);
      if (last && from - last.to < fps) last.to = Math.max(last.to, to); else seams.push({from, to});
    }
    [mine, his] = [t + 1, t + (shift[t] ?? 0) + 1];
  }
  for (const one of seams) {
    one.was = one.from ? one.from + shift[one.from - 1] : 0;
    one.end = one.to < N ? one.to + shift[one.to] : M;
    if (one.end < one.was) { one.to = Math.min(N, one.to + one.was - one.end); one.end = one.was; }   // 旧片里的一段又放了一遍
  }
  const at = shift.map((k, t) => (k === undefined || seams.some(({from, to}) => t >= from && t < to) ? -1 : t + k));
  smooth.forEach((_, t) => { if (at[t] < 0) smooth[t] = 0; });
  const pictures = runs(smooth, fps * 0.5).map(({from, to}) => {
    let peak = from;
    for (let t = from; t <= to; t += 1) if (changed[t].size > changed[peak].size) peak = t;
    return {from, to, peak, group: changed[peak].group, size: changed[peak].size};
  }).filter(({from, to, peak}) => to - from + 1 >= fps * 0.3 || (kinds[peak] === 2 && at[from - 1] !== -1 && at[to + 1] !== -1));   // 接缝边上的零头不算
  const loud = row => row[0] + row[1] + row[2] + row[3], db = x => 10 * Math.log10(x);
  const near = (rows, t) => [0, 1, 2, 3].map(k => mean([-4, -2, 0, 2, 4].map(x => rows[t + x]?.[k] ?? 0)));
  const sounds = [];
  let gain = 0;
  if (now.sound.length && old.sound.length) {
    // 声音前后挪了两三帧听不出来，旧片那边前后各试一下，取最像的
    // 一条声音比画面短时，尾巴的静音也要拿来比。
    const pairs = at.map((j, t) => (j < 0 ? undefined : [near(now.sound, t), ...[0, -1, 1, -3, 3].map(x => near(old.sound, j + x))]));
    const more = pairs.map(one => one && (loud(one[0]) + loud(one[1]) > 2e-6 ? db((loud(one[0]) + 1e-7) / (loud(one[1]) + 1e-7)) : 0));
    // 比整段轻 25 分贝以上的那一段频率听不见，差多少都不算
    const off = level => pairs.map(one => {
      if (!one) return 0;
      const [mine, ...his] = one, floor = Math.max(1e-6, 0.003 * (loud(mine) + loud(his[0]))), by = 10 ** (-level / 10);
      return Math.min(...his.map(row => Math.max(...mine.map((x, k) => Math.abs(db((x * by + floor) / (row[k] + floor))))))) > 3 ? 1 : 0;
    });
    const usual = median(more.filter(x => x !== undefined && x !== 0).concat(0)), leveled = Math.abs(usual) >= 1 ? off(usual) : undefined;
    if (leveled && mean(leveled) < 0.4) gain = usual;   // 整片一起大了、小了，先说一句，再看别处
    for (const {from, to} of runs(gain ? leveled : off(0), fps * 0.6)) if (to - from + 1 >= fps * 0.3) sounds.push({from, to, more: median(more.slice(from, to + 1).map(x => (x ?? 0) - gain))});
  }
  const lines = [`旧 ${seconds(M)} 秒，新 ${seconds(N)} 秒。`];
  if (seams.length) lines[0] += seams[0].from ? `从 ${seconds(seams[0].from)} 秒开始错开：` : '一开头就错开：';
  for (const {from, to, was, end} of seams.slice(0, 8)) {
    const later = to < N ? to - end : 0;
    lines.push(`  ${from === to ? `旧片 ${span(was, end)}没了` : was === end ? `新片 ${span(from, to)}是多出来的` : `旧片 ${span(was, end)}换成了新片 ${span(from, to)}`}`
      + (to < N ? later ? `，往后新片比旧片${later > 0 ? '晚' : '早'} ${seconds(Math.abs(later))} 秒` : '，往后又对齐了' : ''));
  }
  if (seams.length > 8) lines.push(`  另有 ${seams.length - 8} 处`);
  /** 只说最要紧的六段，照时间排 */
  const some = (items, weigh, say) => [...items].sort((a, b) => weigh(b) - weigh(a)).slice(0, 6).sort((a, b) => a.from - b.from).map(say).join('；') + (items.length > 6 ? `；另有 ${items.length - 6} 段` : '');
  const matched = at.filter(j => j >= 0).length, share = list => list.reduce((sum, {from, to}) => sum + to - from + 1, 0) / Math.max(1, matched);
  if (!matched) {
    lines.push('两版找不到能对齐的片段，无法逐帧比较画面和声音。');
    return {lines, picks: []};
  }
  const aligned = seams.length ? '对得上的地方，' : '';
  lines.push(pictures.length ? `${aligned}画面变了：${some(pictures, one => one.size, ({from, to, peak, group}) => `${span(from, to + 1)}${group.length > grid.cells * 0.6 ? '整个画面' : group.length > grid.cells * 0.3 ? '大约半个画面' : `${place(group)}一小块`}${to - from > fps * 2 ? `，${seconds(peak)} 秒最明显` : ''}`)}` : `${aligned}画面没变`);
  if (calm > 2) lines.push('没列出来的地方也都差一点点：整片重新压缩过、换过清晰度，或者轻轻调过色');
  const level = gain ? `整条${gain > 0 ? '响' : '轻'}了 ${Math.abs(gain).toFixed(0)} 分贝${sounds.length ? '，另外' : ''}` : '';
  if (!now.sound.length || !old.sound.length) lines.push(now.sound.length === old.sound.length ? '两版都没有声音' : `声音：${now.sound.length ? '旧' : '新'}片没有声音轨`);
  else lines.push(!sounds.length && !gain ? `${aligned}声音没变` : `${aligned}声音变了：${level}${share(sounds) > 0.85 ? '几乎整条都不一样' : some(sounds, one => one.to - one.from + Math.abs(one.more) * 5, ({from, to, more}) => `${span(from, to + 1)}${Math.abs(more) < 1.5 ? '响度差不多，声音不一样' : `${more > 0 ? '响' : '轻'}了 ${Math.abs(more).toFixed(0)} 分贝`}`)}`);
  // 挑最值得看的几处：每段先出最明显的一刻，再在长的段落里补
  const picks = [];
  const room = Math.max(fps, matched / 40);
  for (const {peak} of [...pictures].sort((a, b) => b.size - a.size)) picks.push(peak);
  if (pictures.length) for (const t of changed.map((_, t) => t).filter(t => pictures.some(({from, to}) => t >= from && t <= to)).sort((a, b) => changed[b].size - changed[a].size)) if (picks.length < 6 && picks.every(x => Math.abs(x - t) > room)) picks.push(t);
  return {lines, picks: picks.slice(0, 6).sort((a, b) => a - b).map(t => ({t, was: at[t], group: changed[t].group}))};
};

const font = fileURLToPath(new URL('../public/title.woff2', import.meta.url)).replaceAll('\\', '/').replace(':', '\\\\:');
const BACK = 24;
/** 一张大图：贴帧、画方块、写字，最后存成 jpg。写字靠 ffmpeg 的 drawtext，用工程自带的字体 */
const canvas = (width, height) => {
  const pixels = Buffer.alloc(width * height * 3, BACK), words = [];
  return {
    box(x, y, w, h, color) {
      const [x0, x1, y0, y1] = [Math.max(0, Math.round(x)), Math.min(width, Math.round(x + w)), Math.max(0, Math.round(y)), Math.min(height, Math.round(y + h))];
      for (let r = y0; r < y1; r += 1) for (let c = x0; c < x1; c += 1) pixels.set(color, (r * width + c) * 3);
    },
    paste(frame, x, y, w, h) { for (let r = 0; r < h; r += 1) pixels.set(frame.subarray(r * w * 3, (r + 1) * w * 3), ((y + r) * width + x) * 3); },
    // 逗号、冒号这些在滤镜里另有意思，换成全角的
    write(text, x, y, size, more = '') { if (text) words.push(`drawtext=${existsSync(new URL('../public/title.woff2', import.meta.url)) ? `fontfile=${font}:` : ''}expansion=none:text=${text.replace(/[\\':,;[\]%=]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0))}:x=${Math.round(x)}:y=${Math.round(y)}:fontsize=${size}:fontcolor=white${more}`); },
    async save(run, file) {
      const save = filter => run('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-i', 'pipe:0', ...(filter ? ['-vf', filter] : []), '-frames:v', '1', '-q:v', '3', file], undefined, {input: pixels});
      const made = await save(words.join(','));
      if (!made.code) return file;
      return (await save('')).code ? `没画成：${made.log.trim().split('\n').at(-1)}` : `${file}（这台机器的 ffmpeg 不会写字，图上没有字）`;
    },
  };
};
const label = ':box=1:boxcolor=black@0.55:boxborderw=4';

/** 改前改后对着看：每处上旧下新，标着各自的秒数，黄框是变了的地方 */
export const pairs = async (run, picks, {file, before, video, grid, fps, name}) => {
  const across = video.width > video.height ? 3 : 6, w = 1800 / across - 6, h = Math.round((w * video.height) / video.width / 2) * 2, head = 34;
  const rows = Math.ceil(picks.length / across), sheet = canvas(Math.min(across, picks.length) * (w + 6), rows * (h * 2 + head + 12));
  const grab = async (from, t) => {
    const parts = [];
    await run('ffmpeg', ['-nostdin', '-v', 'error', '-ss', String(Math.max(0, (t - 0.5) / fps)), '-i', from, '-map', '0:v:0', '-vf', `scale=${w}:${h}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], part => parts.push(part));
    return Buffer.concat(parts);
  };
  for (const [i, {t, was, group}] of picks.entries()) {
    const [x, y] = [(i % across) * (w + 6), Math.floor(i / across) * (h * 2 + head + 12)];
    const [old, now] = await Promise.all([grab(before, was), grab(file, t)]);
    sheet.paste(old, x, y + head, w, h);
    sheet.paste(now, x, y + head + h + 4, w, h);
    if (group.length < grid.cells * 0.4) {
      const [cs, rs] = [group.map(c => c % grid.cols), group.map(c => Math.floor(c / grid.cols))];
      const [l, r, u, d] = [Math.min(...cs), Math.max(...cs) + 1, Math.min(...rs), Math.max(...rs) + 1].map((v, k) => (v / (k < 2 ? grid.cols : grid.rows)) * (k < 2 ? w : h));
      for (const top of [y + head, y + head + h + 4]) for (const [a, b, c, e] of [[l, u, r - l, 2], [l, d - 2, r - l, 2], [l, u, 2, d - u], [r - 2, u, 2, d - u]]) sheet.box(x + a, top + b, c, e, [255, 210, 60]);
    }
    const at = f => (f / fps).toFixed(1);
    sheet.write(was === t ? `${at(t)} 秒  上旧下新` : `上旧 ${at(was)} 秒  下新 ${at(t)} 秒`, x + 6, y + 6, 22);
  }
  return sheet.save(run, name);
};

/** 审片图每行多长、放几帧、每帧多大。横轴一格就是一帧，声音和旁白跟着同一条轴 */
export const plot = (video, total) => {
  const flat = video.width > video.height, each = flat ? 10 : 20, w = 1800 / each, h = Math.round((w * video.height) / video.width / 2) * 2;
  const long = 10 * Math.ceil(total / 240);
  return {each, w, h, long, every: long / each, size: w * h * 3};
};
export const review = async (run, {frames, power, cuts, spoken, total, fps, name}, {each, w, h, long, every}) => {
  const [LOUD, SAY] = [48, spoken.length ? 58 : 0], tall = h + LOUD + SAY + 14, rows = Math.ceil(total / long), page = Math.max(1, Math.floor(1420 / tall)), wide = each * w, px = wide / long, out = [];
  for (let first = 0; first < rows; first += page) {
    const many = Math.min(page, rows - first), sheet = canvas(wide, many * tall + 34);
    sheet.write(`一行 ${long} 秒　上 每 ${every} 秒一帧 黄线是硬切　中 响度 细线是 －20 分贝${spoken.length ? '　下 旁白' : ''}`, 6, 6, 20);
    for (let r = 0; r < many; r += 1) {
      const [begin, y] = [(first + r) * long, 34 + r * tall], x = time => (time - begin) * px;
      const base = y + h + LOUD, level = db => (Math.max(0, Math.min(1, (db + 50) / 45)) * (LOUD - 4));
      sheet.box(0, y + h, Math.min(wide, x(total)), LOUD, [38, 42, 48]);
      for (let c = 0; c < wide; c += 2) {
        const [a, b] = [begin + c / px, begin + (c + 2) / px].map(time => Math.floor(time * fps)), part = power.slice(a, Math.max(a + 1, b));
        if (part.length) { const high = level(10 * Math.log10(mean(part) + 1e-9)); sheet.box(c, base - high, 2, high, [112, 176, 152]); }
      }
      if (power.length) sheet.box(0, base - level(-20), Math.min(wide, x(total)), 1, [200, 200, 200]);
      for (let i = 0; i < each; i += 1) {
        const frame = frames[(first + r) * each + i];
        if (!frame) continue;
        sheet.paste(frame, i * w, y, w, h);
        if (Number.isInteger(begin + i * every)) sheet.write(String(begin + i * every), i * w + 6, y + 6, 18, label);
      }
      for (const cut of cuts) if (cut / fps >= begin && cut / fps < begin + long) sheet.box(x(cut / fps) - 1, y, 3, h + LOUD, [255, 210, 60]);
      for (const {start, seconds, text = '', words} of spoken) {
        const [a, b] = [Math.max(start, begin), Math.min(start + seconds, begin + long)];
        if (b <= a) continue;
        sheet.box(x(a), base + 3, x(b) - x(a) - 2, SAY - 4, [44, 62, 104]);
        // 一句跨了两行，字按念到哪里分开
        const spots = words?.length ? words.map(([word, from]) => [word, start + from]) : [...text].map((c, i) => [c, start + (seconds * i) / text.length]);
        const say = [...(a === start && b === start + seconds && text ? text : spots.filter(([, time]) => time >= a && time < b).map(([c]) => c).join(''))];
        const fit = Math.max(4, Math.floor((x(b) - x(a) - 10) / 22));
        sheet.write(say.slice(0, fit).join(''), x(a) + 6, base + 7, 22);
        sheet.write(say.length > fit * 2 ? `${say.slice(fit, fit * 2 - 1).join('')}…` : say.slice(fit).join(''), x(a) + 6, base + 32, 22);
      }
    }
    out.push(await sheet.save(run, rows > page ? name.replace(/\.jpg$/, `-${first / page + 1}.jpg`) : name));
  }
  return out;
};
