/**
 * 照现在这部片（src/world.ts 指向哪部就是哪部）算出三样东西，不用装依赖：
 *   dist/spec.json  能直接交给 set_spec 的作品
 *   dist/cues.json  给声音脚本的时间表
 *   屏幕上的清单     每段的帧数、旁白余量、机位有没有意外的突跳、每帧是不是只由时间决定、看图该取哪几帧
 * 顺手把 src/preview-props.json 的预览时长（最长 30 秒）和画幅、manifest.json 声明的画幅和素材名改成跟片子一致。
 *
 *   node --import ./tools/ts.mjs tools/plan.mjs     # 720p，先看图
 *   node --import ./tools/ts.mjs tools/plan.mjs --component ref.json --audio asset-proxy://asset_xxx
 *   node --import ./tools/ts.mjs tools/plan.mjs --component ref.json --audio asset-proxy://asset_xxx --final   # 直接按 1080p 写
 *
 * 配好旁白以后，把 read_voiceover_words 的返回存成 .promptframe/voice.json，它会写进 src/film/voice.ts，各句的长度和每个字的时间都照录音走。
 * 在工程目录里运行。Node 22.18 以上不用装依赖，旧一些的先 npm install。
 * --component 是构建成功后返回的 componentRef，原样存成文件或直接写成 JSON。
 */
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {frameOf} from '../src/stage/frame';
import {slotOf, slotsOf} from '../src/stage/slots';
import {createTimeline} from '../src/stage/timeline';
import {unsteady} from './steady.mjs';
import {readVoice} from './voice.mjs';

const flag = name => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));

const FPS = 30;
const recorded = readVoice(root);
const {world} = await import('../src/world');   // 等 voice.ts 写好了再读片子
const {story} = world;
const timeline = createTimeline(story);
const path = world.createPath(timeline);
const total = Math.round(timeline.total * FPS);
const frame = seconds => Math.round(seconds * FPS);
const problems = [];
const wobble = unsteady(); // 另开线程，和下面的一起算

// ---------------------------------------------------------------- 场景：每句旁白开口的那一帧切一刀，录音都从场景第 0 帧放起；没有旁白的地方自成一个场景。画面是同一个世界连着演，分在哪里都看不出来
const GAP = 2 / FPS; // 只防取整差一两帧。录音自己带一点句尾静音，不用另外留空
const MOST = 10; // 平台允许的最长留白，秒
const {lines} = timeline;
if (recorded.length && !story.voice) problems.push('录音的时间写在 src/film/voice.ts 里了，幕表还没用上：src/film/index.ts 开头加 import {voice} from \'./voice\'，createFilm 里加一项 voice。');
else if (recorded.length) for (const [i, line] of lines.entries()) if (!line.words) problems.push(`第 ${i + 1} 句「${line.text}」没有对上录音，时间还是估的。narration 里的文字要和配音的稿子一样。`);
const starts = [0];
lines.forEach((line, i) => {
  const next = lines[i + 1];
  const spoken = line.start + line.seconds;
  if (!next && spoken + GAP > timeline.total) problems.push('最后一句旁白的录音超出片尾，绑定会被拒。早一点说，或把最后一段加长。');
  if (next && spoken + GAP > next.start) problems.push(`「${line.text}」的录音还没放完，下一句就开始了，绑定旁白会被拒。改 offset，或给那一段加时间。`);
  starts.push(line.start);
  if ((next?.start ?? timeline.total) - spoken > MOST) starts.push(spoken + 1); // 后面空得太久，另起一个没有旁白的场景
});
const cuts = [...new Set(starts.map(frame))].sort((a, b) => a - b);
const beatAt = seconds => story.beats.findLast(beat => timeline.when(beat.id) <= seconds + 1e-6) ?? story.beats[0];
const scenes = cuts.map((start, i) => {
  const frames = (cuts[i + 1] ?? total) - start;
  const line = lines.find(one => frame(one.start) === start);
  // 照这个留白绑定，场景长度一帧不变。向下取到毫秒，换回帧数才不会多出一帧
  const tail = line && Math.max(0, Math.floor(((frames - Math.ceil(line.seconds * FPS)) / FPS) * 1000) / 1000);
  return {id: `s${i + 1}`, start, frames, label: beatAt(start / FPS + 0.6).label, narration: line && {text: line.text, tailPaddingSeconds: tail}};
});

// ---------------------------------------------------------------- 作品
const given = flag('component');
const parsed = given ? JSON.parse(given.trim().startsWith('{') ? given : readFileSync(given, 'utf8')) : undefined;
const componentRef = parsed?.componentRef ?? parsed ?? '换成构建成功后返回的 componentRef';
const audio = flag('audio');
const final = process.argv.includes('--final');
const node = manifest.name;
const {width, height, ratio} = frameOf(story);
const scale = final ? 1.5 : 1;

// ---------------------------------------------------------------- 素材：文件名去掉扩展名就是槽名。图片随组件上传，平台直接用；视频要传成素材，用 --clip 名字=素材地址 绑到作品上。
// --picture 和 --model 同样可用，只在某个作品要换一张图、一个模型时才需要
const media = {picture: [world.pictures ?? [], ['jpg', 'jpeg', 'png', 'webp']], clip: [world.clips ?? [], ['mp4', 'webm', 'mov']], model: [world.models ?? [], ['glb']], font: [world.fonts ?? [], ['woff2', 'ttf', 'otf']]};
const shipped = existsSync(new URL('public/', root)) ? readdirSync(new URL('public/', root)) : [];
const slots = [];
const bound = {};
const waiting = [];
for (const [kind, [files, types]] of Object.entries(media)) {
  const addresses = Object.fromEntries(process.argv.flatMap((word, i) => word === `--${kind}` ? [String(process.argv[i + 1]).split(/=(.*)/s)] : []));
  for (const name of Object.keys(addresses)) if (!Object.hasOwn(slotsOf(files), name)) problems.push(`--${kind} ${name}：world.${kind}s 里没有这个名字。`);
  for (const file of files) {
    const name = slotOf(file);
    if (!new RegExp(`^[a-z][a-z0-9_-]{0,63}\\.(${types.join('|')})$`).test(file)) problems.push(`world.${kind}s 里的 ${file} 要改名：小写字母开头，只用小写字母、数字、_ 和 -，扩展名用 ${types.join('、')}。`);
    if (slots.includes(name)) problems.push(`有两个素材都叫 ${name}，改掉一个。`);
    slots.push(name);
    if (addresses[name]) bound[name] = addresses[name];
    else if (kind === 'clip') waiting.push(`  --clip ${name}=<素材地址>    （public/${file}）`);
    if (!shipped.includes(file)) {
      const near = shipped.find(other => slotOf(other).toLowerCase() === name.toLowerCase());
      problems.push(near
        ? `public/ 里是 ${near}，world.${kind}s 里写的是 ${file}：把文件改名为 ${file}，或照实际文件名写。`
        : `public/${file} 不在，本地${kind === 'model' ? '整部片都打不开' : '看到的是灰块'}${bound[name] ? '' : '，作品里会打不开'}。`);
    }
    const twin = shipped.find(other => other !== file && slotOf(other) === name);
    if (twin && shipped.includes(file)) problems.push(`public/ 里 ${file} 和 ${twin} 同名，平台可能取错，把 ${twin} 改名或删掉。`);
  }
}
// 字体这类手写进 manifest 的槽，public/ 里有同名文件就留着
const byHand = (manifest.spatialEntry.assets ?? []).filter(name => !slots.includes(name) && shipped.some(file => slotOf(file) === name));

// ---------------------------------------------------------------- 声音表里的时刻换成第几秒；现成的录音不进 sound.wav，直接排进作品
const second = moment => Number(timeline.when(...moment).toFixed(4));
const {recordings = [], ...made} = story.sound;
const [hits, beds] = [[], []];
for (const [i, {asset, gain, at, onset = 0, from, to, skip = 0, fade = 0.5, loop = true, duck = 0.35}] of recordings.entries()) {
  const one = {id: `recording-${i + 1}`, audioUrl: asset, volume: Math.min(1, gain)};
  if (at) {
    const start = frame(second(at) - onset);
    if (start < 0) beds.push({...one, startFrame: 0, trimBefore: -start, loop: false});   // 片头放不下起势，就从录音中间放起，那一下还落在原处
    else hits.push({...one, startFrame: start, loop: false});
    continue;
  }
  const [first, last] = [frame(second(from)), Math.min(total, frame(second(to)))], long = Math.max(1, last - first), soft = Math.min(frame(fade), Math.floor(long / 2));
  beds.push({
    ...one, startFrame: first, durationInFrames: long, loop, ...(skip ? {trimBefore: frame(skip)} : {}),
    ...(soft ? {gainKeyframes: [{frame: 0, gain: 0}, {frame: soft, gain: 1}, ...(long - soft > soft ? [{frame: long - soft, gain: 1}] : []), {frame: long, gain: 0}]} : {}),
    ...(duck < 1 && lines.length ? {narrationDucking: {gain: duck, attackFrames: 8, releaseFrames: 22}} : {}),
  });
}

const spec = {
  meta: {title: story.title, description: story.description, fps: FPS, width: width * scale, height: height * scale, totalDurationInFrames: total},
  theme: {},
  rootId: 'stage',
  nodes: {
    stage: {type: 'Container'},
    [node]: {type: node.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join(''), componentRef, props: {beats: {}, words: {}, seed: 20261223}},
    ...Object.fromEntries(scenes.map(scene => [`root-${scene.id}`, {type: 'Container'}])),
  },
  // 场景之间不写 transition，就是接着演
  scenes: scenes.map(scene => ({
    id: scene.id, label: scene.label, rootNodeId: `root-${scene.id}`, durationInFrames: scene.frames,
    spatial: {kind: 'world_view', worldId: 'world', viewId: 'main', worldStartFrame: scene.start},
  })),
  spatialWorlds: {
    world: {
      members: [{nodeId: node, startFrame: 0, durationFrames: total, ...(Object.keys(bound).length ? {assetSlots: bound} : {})}],
      beats: story.beats.map((beat, i) => {
        const next = story.beats[i + 1];
        return {id: beat.id, durFrames: (next ? frame(timeline.when(next.id)) : total) - frame(timeline.when(beat.id)), holdFrames: 0};
      }),
      // 镜头由组件自己给（driverNodeId），keys 只是占位；成像也由组件做（authoredPassNodeId）
      views: {main: {keys: [{at: {frame: 0}, eye: [0, 0, 10], target: [0, 0, 0], verticalFovDegrees: 40}], path: 'linear', timing: {kind: 'keys'}, driverNodeId: node}},
      look: {preset: 'authored', environment: null, authoredPassNodeId: node},
    },
  },
  audio: {
    ttsSegments: [], sfxSegments: hits,
    ambientTracks: [...audio ? [{id: 'world-sound', startFrame: 0, durationInFrames: total, volume: 1, audioUrl: audio}] : [], ...beds],
  },
};

// ---------------------------------------------------------------- 声音用的时间表：风声跟着镜头的真实速度走，硬切的那一下不算速度
const within = t => Math.min(timeline.total, Math.max(0, t));
const poseAt = (t, seenFrom) => path.cameraAt(within(t), within(seenFrom)); // 世界自己在缩放时，两刻的机位要换成同一套坐标才能比
const speed = Array.from({length: total + 1}, (_, f) => {
  const before = poseAt(f / FPS - 1 / 60, f / FPS);
  const after = poseAt(f / FPS + 1 / 60, f / FPS);
  if (before.shot !== after.shot) return 0;
  const [a, b] = [before.eye, after.eye], {look} = after;
  const far = path.road ? Math.hypot(look[0] - b[0], look[1] - b[1], look[2] - b[2]) || 1 : 1; // 一条路上各处大小不一样，按看着的东西多远来算快慢
  return Number(((Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * FPS) / far).toFixed(4));
});
// 走过一扇门、镜头表里写了接法的地方：at 是换的那一刻，from、to 是动作从哪里起、到哪里停。只是告诉你时刻，要不要配声音自己定
const poses = Array.from({length: total + 1}, (_, f) => path.cameraAt(f / FPS));
const moving = pose => Boolean(pose?.join) || pose?.whip > 0.01;
const joins = poses.flatMap((pose, f) => {
  if (!f || !pose.enter || pose.shot === poses[f - 1].shot) return [];
  let [from, to] = [f, f];
  while (moving(poses[from - 1]) && poses[from - 1].shot === poses[f - 1].shot) from -= 1;
  while (moving(poses[to]) && poses[to].shot === pose.shot) to += 1;
  return [{by: pose.enter, at: f / FPS, from: from / FPS, to: to / FPS}].map(one => Object.fromEntries(Object.entries(one).map(([k, v]) => [k, typeof v === 'number' ? Number(v.toFixed(3)) : v])));
});
const passed = [...(path.road?.crossings ?? []).map(at => ({by: 'door', at})), ...(path.changes ?? [])].map(({by, at}) => ({by, at: Number(at.toFixed(3))})).sort((a, b) => a.at - b.at);
const cues = {
  fps: FPS, seconds: timeline.total, speed, joins: [...joins, ...passed].sort((a, b) => a.at - b.at),
  sound: Object.fromEntries(Object.entries(made).map(([kind, rows]) => [kind, rows.map(function timed(row) { return {...row, ...Object.fromEntries(['at', 'from', 'to'].filter(name => typeof row[name]?.[0] === 'number' || row[name]?.length > 2).map(name => [name, second(row[name])])), ...(row.along ? {along: row.along.map(timed)} : {}), ...(row.pitch ? {pitch: row.pitch.map(([moment, times]) => [timed({at: moment}).at, times])} : {})}; })])),
  beats: story.beats.map(beat => ({id: beat.id, start: timeline.when(beat.id), seconds: timeline.seconds[beat.id]})),
  narration: lines.map(({start, seconds, text, words}) => ({start, seconds, text, words: words && (recorded[story.voice.findIndex(one => one.words === words)]?.words ?? words)})),
};
mkdirSync(new URL('dist/', root), {recursive: true});
writeFileSync(new URL('dist/spec.json', root), `${JSON.stringify(spec, null, 2)}\n`);
writeFileSync(new URL('dist/cues.json', root), `${JSON.stringify(cues)}\n`);
const previewFile = new URL('src/preview-props.json', root);
const preview = JSON.parse(readFileSync(previewFile, 'utf8'));
const shown = Math.min(total, 900); // 预览最长 30 秒，作品不受这个限制
const rewrite = (file, before, after) => {
  if (JSON.stringify(before) === JSON.stringify(after)) return false;
  writeFileSync(file, `${JSON.stringify(after, null, 2)}\n`);
  return true;
};
rewrite(previewFile, preview, {...preview, durationFrames: shown, width, height});
// 组件声明的画幅和素材名跟着片子走，改过就要重新构建
const redeclared = rewrite(new URL('manifest.json', root), manifest, {
  ...manifest,
  spatialEntry: {...manifest.spatialEntry, assets: [...slots, ...byHand]},
  layout: {...manifest.layout, supportedAspectRatios: [ratio]},
});

// ---------------------------------------------------------------- 清单
console.log(`《${story.title}》 ${timeline.total.toFixed(1)} 秒，${total} 帧，${spec.meta.width}x${spec.meta.height}\n`);
for (const beat of story.beats) console.log(`  第 ${String(frame(timeline.when(beat.id))).padStart(4)} 帧起  ${timeline.seconds[beat.id].toFixed(1)} 秒  ${beat.id}  ${beat.label}`);
if (lines.length) console.log('\n旁白，每句都从场景第 0 帧放起。用 bind_timed_voiceover 时照抄 tailPaddingSeconds，场景长度才不变');
for (const scene of scenes) if (scene.narration) console.log(`  ${scene.id}  tailPaddingSeconds ${scene.narration.tailPaddingSeconds}  ${scene.narration.text}`);

// 突跳：同一个镜头里，加速度比前后一小段的平均大很多，而且本身不小
const bend = poses.map((pose, f) => {
  const a = poses[f - 1] && poseAt((f - 1) / FPS, f / FPS);
  const b = poses[f + 1] && poseAt((f + 1) / FPS, f / FPS);
  if (!a || !b || a.shot !== b.shot) return 0; // 换了镜头就是有意的硬切
  const long = ({eye, look}) => Math.hypot(...eye.map((v, k) => v - look[k])) || 1, facing = one => one.eye.map((v, k) => (one.look[k] - v) / long(one));   // 看的点放远放近，画面不变，只比朝哪
  const far = Math.max(path.changes ? 1e-3 : 0.5, long(pose)), [before, now, after] = [a, pose, b].map(facing);
  return Math.hypot(...pose.eye.map((v, k) => (a.eye[k] + b.eye[k] - 2 * v) / far), ...now.map((v, k) => before[k] + after[k] - 2 * v));
});
const jumps = bend.map((value, f) => {
  const around = bend.slice(Math.max(0, f - 8), f + 9);
  return {f, value, ratio: value / (around.reduce((sum, one) => sum + one, 0) / around.length + 1e-6)};
}).filter(one => one.value > 0.03 && one.ratio > 4 && !(poses[one.f].whip > 0.2) && !poses[one.f].join); // 写了 whip 是有意甩、有意撞，join 是正在换画面
for (const jump of jumps.slice(0, 5)) problems.push(`第 ${jump.f} 帧机位突跳。不是有意的，就检查这一刻前后两个机位；有意的硬切，让 cameraAt 返回的 shot 换一个数。`);

const wobbled = await wobble;
if (wobbled) problems.push(wobbled);

const picks = story.beats.map(beat => frame(timeline.when(beat.id, 0.6)));
console.log(`\n看图先取每段一帧：[${picks.join(', ')}]`);
const changes = poses.flatMap((pose, f) => f && pose.shot !== poses[f - 1].shot && !pose.enter ? [f] : []);
if (passed.length) console.log(`接着走过去 ${passed.length} 处：${passed.map(({at, by}) => `${at.toFixed(1)} 秒 ${by}`).join('、')}。每处看前一秒、前一帧、后一帧、后一秒，像不像同一个人走过去：\n  npx promptframe shot . --frames ${passed.flatMap(({at}) => { const f = Math.ceil(at * FPS - 1e-3); return [f - 30, f - 1, f, f + 30]; }).filter(f => f >= 0 && f < total).join(',')}`);
if (joins.length) console.log(`接着换 ${joins.length} 处：${joins.map(({at, by}) => `${at.toFixed(1)} 秒 ${by}`).join('、')}。时刻在 dist/cues.json 的 joins 里`);
console.log(changes.length ? `直接切 ${changes.length} 处：${changes.map(f => `${(f / FPS).toFixed(1)} 秒`).join('、')}。每处切前一帧、切后一帧并排看，接得上接不上：\n  npx promptframe shot . --frames ${changes.flatMap(f => [f - 1, f]).join(',')}` : '整片没有直接切。');
const soft = story.beats.slice(1).filter(beat => !changes.some(f => Math.abs(f - frame(timeline.when(beat.id))) <= 1));
if (soft.length) console.log('不是直接切的交接，看前、中、后：');
for (const beat of soft) {
  const at = frame(timeline.when(beat.id));
  console.log(`  进入 ${beat.id}：[${[at - 12, at - 6, at, at + 6, at + 12].join(', ')}]`);
}
if (waiting.length) console.log(`\n视频要传成素材再绑。传上去后加上对应参数再跑一次，不然作品里这部片会打不开：\n${waiting.join('\n')}`);
if (redeclared) console.log('\nmanifest.json 的画幅或素材名改过了，要重新构建组件。');
if (timeline.doubts.size) console.log(`\n同样的字不止一处，看看取得对不对：\n${[...timeline.doubts].map(one => `  - ${one}`).join('\n')}`);
console.log(problems.length ? `\n要处理：\n${problems.map(one => `  - ${one}`).join('\n')}` : '\n时间、旁白和机位都没有问题，每帧换个顺序画也一样。');
console.log(`\n已写好 dist/spec.json 和 dist/cues.json。${given ? '' : 'spec 里的 componentRef 还是占位，构建成功后加 --component 再跑一次。'}`);
