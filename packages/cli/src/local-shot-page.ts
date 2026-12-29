/** The page that draws a whole-film project (the `world` starter) from its own source. It is served by the project's
 * Vite server, so what it shows is always the source on disk. Only files that the starter ships are imported. */
export const LOCAL_SHOT_PAGE = '/@promptframe-shot';
export const LOCAL_SHOT_HTML = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body{margin:0;background:#000}</style>
<script type="module" src="/@id/__x00__promptframe-shot"></script>`;

export interface LocalShotPage {
  frame: { width: number; height: number };
  /** Turns \`storm:0.1:0.9:4\`, \`all\`, \`12.5\`, \`f360\` into frames, each with the name of its beat. */
  pick(items: string[]): Array<{ frame: number; label: string }>;
  /** Draws the frames at this size and lays them out on one labelled picture. */
  draw(frames: Array<{ frame: number; label: string }>, width: number, height: number, columns: number):
    Promise<{ sheet: string; pictures: string[]; renderer: string; seconds: Record<string, number> }>;
}

export const LOCAL_SHOT_MODULE = `
import {createLocalHost} from '/src/localHost.ts';
import {defaultProps} from '/src/schema.ts';
import {frameOf} from '/src/stage/frame.ts';
import {pathFor} from '/src/stage/timeline.ts';
import {world} from '/src/world.ts';

const FPS = 30;
const {timeline} = pathFor(world, defaultProps.beats);
const last = Math.max(0, Math.round(timeline.total * FPS) - 1);
const beats = world.story.beats.map(beat => beat.id);
const label = frame => {
  const at = frame / FPS + 1e-6;
  return (beats.filter(id => timeline.start[id] <= at).pop() ?? beats[0]) + ' ' + (frame / FPS).toFixed(1) + 's f' + frame;
};
const spread = (from, to, count) => Array.from({length: count}, (_, i) => count > 1 ? from + (to - from) * i / (count - 1) : (from + to) / 2);
function secondsOf(item) {
  if (/^f\\d+$/.test(item)) return [Number(item.slice(1)) / FPS];
  if (/^\\d+(\\.\\d+)?$/.test(item)) return [Number(item)];
  const [name, from, to, count] = item.split(':');
  if (name === 'all') {
    const each = Math.max(1, Math.round(Number(from ?? 1)) || 1);
    return beats.flatMap(id => spread(0.5 / each, 1 - 0.5 / each, each).map(at => timeline.when(id, at)));
  }
  const id = /^\\d+$/.test(name) && !beats.includes(name) ? Number(name) : name;   // a number names a line of narration
  const at = part => timeline.when(id, part === undefined ? 0.5 : Number.isFinite(Number(part)) ? Number(part) : part);
  return to === undefined ? [at(from)] : spread(at(from), at(to), Math.max(1, Number(count ?? 3)));
}

// What the previous source left on this page: its world is taken down, its renderer and compiled materials stay in use.
const left = window.promptframeLocalShotLeft ??= {compiled: new Set()};
let host, size = '';
async function open(width, height) {
  if (size === width + 'x' + height) return;
  if (host?.resize) host.resize(width, height);
  else {
    const {host: old, renderer} = left;
    left.host = host = undefined;
    old?.dispose(true);
    if (!renderer) { left.canvas?.remove(); left.canvas = document.body.appendChild(document.createElement('canvas')); }
    [left.canvas.width, left.canvas.height] = [width, height];
    left.host = host = await createLocalHost(left.canvas, width, height, defaultProps, undefined, renderer);
    left.renderer = host.renderer;      // projects from before 0.1.115 keep theirs to themselves
  }
  size = width + 'x' + height;
}

window.promptframeLocalShot = {
  frame: frameOf(world.story),
  pick: items => [...new Set(items.flatMap(secondsOf).map(at => Math.min(last, Math.max(0, Math.round(at * FPS)))))].map(frame => ({frame, label: label(frame)})),
  async draw(frames, width, height, columns) {
    const seconds = {};
    let from = performance.now();
    const step = name => { const now = performance.now(); seconds[name] = Math.round((now - from) / 100) / 10; from = now; };
    await open(width, height);
    step('scene');
    const across = Math.min(columns, frames.length), sheet = new OffscreenCanvas(across * width, Math.ceil(frames.length / across) * height);
    const paper = sheet.getContext('2d'), one = new OffscreenCanvas(width, height), single = one.getContext('2d', {alpha: false});
    const text = Math.max(12, Math.round(Math.min(width, height) / 20));
    paper.font = '600 ' + text + 'px system-ui, sans-serif';
    paper.textBaseline = 'top';
    const pictures = [];
    for (const [index, {frame, label}] of frames.entries()) {
      await host.draw(frame, FPS, defaultProps);
      single.fillRect(0, 0, width, height);
      single.drawImage(left.canvas, 0, 0, width, height);
      pictures.push(await encode(one, 'image/png'));
      const [x, y] = [index % across * width, Math.floor(index / across) * height];
      paper.drawImage(one, x, y);
      paper.fillStyle = 'rgba(0,0,0,.6)';
      paper.fillRect(x, y, paper.measureText(label).width + text, text * 1.5);
      paper.fillStyle = '#ffeb78';
      paper.fillText(label, x + text / 2, y + text * 0.25);
    }
    step('frames');
    for (const doubt of timeline.doubts ?? []) console.warn(doubt);      // projects from before 0.1.120 do not keep them
    // Counted as used once more, a compiled material outlives the world it was made for: compiling is the slow part of a first frame.
    for (const program of left.renderer?.info.programs ?? []) if (!left.compiled.has(program)) { left.compiled.add(program); program.usedTimes += 1; }
    const gl = left.canvas.getContext('webgl2'), info = gl.getExtension('WEBGL_debug_renderer_info');
    if (gl.isContextLost()) throw new Error('graphics context lost');
    const result = {sheet: await encode(sheet, 'image/jpeg'), pictures, renderer: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '', seconds};
    step('sheet');
    return result;
  },
};
async function encode(from, type) {
  const bytes = new Uint8Array(await (await from.convertToBlob({type, quality: 0.88})).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
`;
