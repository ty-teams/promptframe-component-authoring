/**
 * 把配好的旁白接进片子：每句多长、每个字第几秒念。plan.mjs 每次都会带着跑，不用单独运行。
 *
 * 用 read_voiceover_words 读整份旁白，把返回原样存成 .promptframe/voice.json。长稿子一次给不完，后面几次存成 voice-2.json、voice-3.json。
 * 只重配了一句，把那一句的返回再存成下一个文件，同一句话以后面的为准。
 */
import {existsSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';

/** voice.json 是第一份 */
const nth = name => Number(/\d+/.exec(name)?.[0] ?? 1);
/** 照存下的返回写好 src/film/voice.ts，把每句交回来。没存过就什么也不动 */
export function readVoice(root) {
  const folder = new URL('.promptframe/', root);
  const files = existsSync(folder) ? readdirSync(folder).filter(name => /^voice.*\.json$/.test(name)).sort((a, b) => nth(a) - nth(b)) : [];
  const found = new Map();
  const walk = node => {
    if (typeof node === 'string' && /"words"/.test(node)) {   // 有的客户端把返回再包成一段文字
      try { node = JSON.parse(node); } catch { return; }
    }
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.words) && node.durationSeconds > 0) {
      const text = node.text ?? node.originalTranscript ?? node.words.map(([word]) => word).join('');
      const known = found.get(node.audioAssetRef)?.words ?? [];   // 一段很长的录音，字也会分几次给
      const words = [...new Map([...known, ...node.words].map(word => [word[1], word])).values()].sort((a, b) => a[1] - b[1]);
      found.set(node.audioAssetRef, {text, seconds: node.durationSeconds, words});
    } else Object.values(node).forEach(walk);
  };
  for (const name of files) {
    try {
      walk(JSON.parse(readFileSync(new URL(name, folder), 'utf8')));
    } catch {
      throw new Error(`.promptframe/${name} 不是完整的 JSON，把 read_voiceover_words 的返回原样再存一次。`);
    }
  }
  const voice = [...found.values()];
  if (files.length && !voice.length) throw new Error('.promptframe/voice.json 里没有逐字时间。要存的是 read_voiceover_words 的返回，每段都带 words。');
  if (voice.length) {
    const file = new URL('src/film/voice.ts', root);
    const rows = voice.map(({text, seconds, words}) => `  ${JSON.stringify({text, seconds, words: words.map(([word, from]) => [word, from])})},\n`);
    const text = `/** 每句旁白的录音多长、每个字从第几秒念起。tools/plan.mjs 照 .promptframe/voice.json 写，不用手改 */\nimport type {Voice} from '../stage/types';\n\nexport const voice: Voice[] = [\n${rows.join('')}];\n`;
    if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text);
  }
  return voice;
}
