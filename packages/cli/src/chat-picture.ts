import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';

/** One small copy of a look. The person who ordered the film sees it in the chat of the work, like the platform's own checks. */
export interface ChatPicture {
  image: string;
  frames: number[];
  grid: { columns: number; rows: number; width: number; height: number; tileWidth: number; tileHeight: number; labelHeight: number };
}
interface Look {
  frames: number[]; columns: number; tile: { width: number; height: number };
  /** The finished labelled sheet, or every frame by itself in the order of `frames`. As data addresses. */
  sheet?: string; cells?: string[];
}
export interface ChatDelivery {
  url: string; headers: Record<string, string>; hintFile?: string;
  /** Either the finished copy or the saved frames it is still to be made from. */
  look?: ChatPicture & { componentId?: string; sessionId?: string };
  files?: Array<{ frame: number; path: string }>;
}

/** Draws the copy in a page that is open anyway. A look is worth the same without it, so a failure only means there is none. */
export async function chatPicture(page: Page, { frames, columns, tile, sheet, cells }: Look): Promise<ChatPicture | undefined> {
  const across = Math.min(columns, frames.length), rows = Math.ceil(frames.length / across);
  const grid = { columns: across, rows, width: across * tile.width, height: rows * tile.height, tileWidth: tile.width, tileHeight: tile.height, labelHeight: 0 };
  try {
    const image = await page.evaluate(async ({ sources, whole, frames, grid }) => {
      const images = await Promise.all(sources.map(async source => {
        const image = new Image();
        image.src = source;
        await image.decode();
        return image;
      }));
      let text = '';
      // About 100 KB. A look with many frames goes down one step.
      for (const [wide, quality] of [[1024, 0.6], [768, 0.5]] as const) {
        const scale = Math.min(1, wide / grid.width), canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [Math.round(grid.width * scale), Math.round(grid.height * scale)];
        const paper = canvas.getContext('2d')!;
        paper.imageSmoothingQuality = 'high';
        const [w, h] = whole ? [canvas.width, canvas.height] : [grid.tileWidth * scale, grid.tileHeight * scale];
        images.forEach((image, index) => {
          const [x, y] = [index % grid.columns * w, Math.floor(index / grid.columns) * h];
          paper.drawImage(image, x, y, w, h);
          if (whole) return;
          const size = Math.max(11, Math.round(Math.min(w, h) / 14)), label = `f${frames[index]}`;
          paper.font = `600 ${size}px system-ui, sans-serif`;
          paper.textBaseline = 'top';
          paper.fillStyle = 'rgba(0,0,0,.6)';
          paper.fillRect(x, y, paper.measureText(label).width + size, size * 1.5);
          paper.fillStyle = '#ffeb78';
          paper.fillText(label, x + size / 2, y + size * 0.25);
        });
        text = canvas.toDataURL('image/jpeg', quality).split(',')[1]!;
        if (text.length < 140_000) break;
      }
      return text;
    }, { sources: sheet ? [sheet] : cells!, whole: Boolean(sheet), frames, grid });
    return { image, frames, grid };
  } catch { return undefined; }
}

/** Leaves the picture to a process of its own and goes on. Whatever becomes of it, the look and its exit code stay as they are. */
export function sendToChat(delivery: ChatDelivery): void {
  try {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./chat-picture-sender.js', import.meta.url))],
      { detached: true, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    child.on('error', () => {});
    child.stdin.on('error', () => {});
    // Through the pipe: the credential in it must not appear in the list of processes.
    child.stdin.end(JSON.stringify(delivery));
    child.unref();
  } catch { /* nobody waits for it */ }
}

const hintFile = (root: string) => join(root, '.promptframe/shots/.chat-hint');
/** The platform could not tell which work an earlier look belongs to. Worth one sentence, once per project. */
export function chatHintDue(root: string): boolean {
  try {
    if (readFileSync(hintFile(root), 'utf8') !== 'due') return false;
    writeFileSync(hintFile(root), 'said');
    return true;
  } catch { return false; }
}
export const chatHintFile = (root: string): string | undefined => existsSync(hintFile(root)) ? undefined : hintFile(root);
