import { readFileSync, writeFileSync } from 'node:fs';
import { chatPicture, type ChatDelivery, type ChatPicture } from './chat-picture.js';

/** Started by `promptframe shot`, which has already answered and does not wait. One attempt, and silence when it fails. */
let received = '';
for await (const part of process.stdin.setEncoding('utf8')) received += part;
const { url, headers, look, files, hintFile } = JSON.parse(received) as ChatDelivery;
try {
  const shot = look ?? (files && await together(files));
  if (shot) {
    const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000),
      headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(shot) });
    const { reason } = await response.json() as { reason?: string };
    if (hintFile && reason === 'work_unknown') writeFileSync(hintFile, 'due');
  }
} catch { /* the picture is simply not shown */ }

/** The frames of a work are separate large files. Laying them out takes a second or more, so it happens here. */
async function together(files: Array<{ frame: number; path: string }>): Promise<ChatPicture | undefined> {
  const pictures = files.map(file => readFileSync(file.path)), count = files.length;
  // Where every PNG file states its size.
  const tile = { width: pictures[0]!.readUInt32BE(16), height: pictures[0]!.readUInt32BE(20) };
  const { openLocalBrowser } = await import('./shot.js');
  const { browser } = await openLocalBrowser('a small copy needs no graphics card');
  try {
    return await chatPicture(await browser.newPage(), { frames: files.map(file => file.frame), tile,
      columns: tile.width < tile.height ? (count > 5 ? 8 : 5) : count > 9 ? 4 : count > 2 ? 3 : 2,
      cells: pictures.map(picture => `data:image/png;base64,${picture.toString('base64')}`) });
  } finally { await browser.close(); }
}
