import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, request } from 'node:http';
import { SourceMap, type SourceMapPayload } from 'node:module';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright-core';
import { createServer, normalizePath, type ModuleNode, type ViteDevServer } from 'vite';
import { chatPicture, type ChatPicture } from './chat-picture.js';
import { PromptFrameCliError } from './cli-error.js';
import { LOCAL_SHOT_HTML, LOCAL_SHOT_MODULE, LOCAL_SHOT_PAGE, type LocalShotPage, type Refused } from './local-shot-page.js';
import { openLocalBrowser } from './shot.js';

declare const window: { promptframeLocalShot?: LocalShotPage };

export interface LocalShotRequest { items: string[]; out: string; width?: number; columns?: number }
export interface LocalShotResult { sheet: string; folder: string; frames: number[]; drawing: string; seconds: Record<string, number>; notes?: string[]; chat?: ChatPicture }
interface Kept { port: number; token: string; key: string }

/** A sheet is looked at as one picture, and nothing wider than this survives being shown to a model. */
const SHEET_WIDTH = 1920;
const SHEET_HEIGHT = 8000;
/** Sources loaded one after another into the same page. Then it starts afresh, so nothing piles up. */
const SAME_PAGE = 30;
/** Long enough to edit and look again, short enough not to stay in anybody's way. */
const IDLE_MINUTES = 5;
const VIRTUAL = '\0promptframe-shot';

export const drawsItself = (root: string) => existsSync(join(root, 'src/localHost.ts')) && existsSync(join(root, 'src/world.ts'));

/** One line for every part, with the frames it is missing from. */
function tellRefused(refused: Refused[], reasons: string[]): string[] {
  const parts = new Map<string, string[]>();
  for (const { label, error, part } of refused) parts.set(`${error} from ${part}`, [...(parts.get(`${error} from ${part}`) ?? []), label]);
  const told = [...parts].map(([what, where]) => `Not drawn, the graphics card refused it: ${what}. In ${where.slice(0, 4).join('; ')}${where.length > 4 ? ` and ${where.length - 4} more` : ''}. The platform stops at such a frame.`);
  return told.length && reasons.length ? [...told.slice(0, 6), `The browser says: ${[...new Set(reasons)].slice(0, 3).join(' | ')}`] : told;
}

/** Changes whenever a file the picture is made from does. */
function fingerprint(root: string): string {
  const hash = createHash('sha256');
  const walk = (folder: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else { const { size, mtimeMs } = statSync(path); hash.update(`${path} ${size} ${mtimeMs}\n`); }
    }
  };
  for (const folder of ['src', 'public']) if (existsSync(join(root, folder))) walk(join(root, folder));
  return hash.digest('hex');
}

/** Vite lists `public/` once, when it starts, and answers 404 for whatever is put there later. Those files are asked for by their
 * place in the project instead, which it reads from the disk every time. */
function servesLaterFiles(root: string) {
  const folder = join(root, 'public'), started = new Set(existsSync(folder) ? readdirSync(folder, { recursive: true }).map(name => normalizePath(String(name))) : []);
  return (request: { url?: string }, _response: unknown, next: () => void) => {
    let name = (request.url ?? '').split('?')[0]!.slice(1);
    try { name = decodeURIComponent(name); } catch { /* not a name of ours */ }
    if (name && !started.has(name) && statSync(join(folder, name), { throwIfNoEntry: false })?.isFile()) request.url = `/public${request.url}`;
    next();
  };
}

/** What stays open between two looks: the project's modules, a browser, and the drawn world itself. */
export async function openLocalStudio(root: string) {
  const problems: string[] = [], notes: string[] = [], reasons: string[] = [];
  const say = (message: string) => { problems.push(message.replace(/\u001b\[[\d;]*m|\0/gu, '')); };
  let server: ViteDevServer | undefined, browser: Browser | undefined, page: Page | undefined;
  let drawn = '', software = '', name = '', loads = 0;
  const close = async () => { await browser?.close().catch(() => {}); await server?.close(); };

  const load = async () => {
    const vite = server ?? await createServer({
      root, configFile: false, appType: 'custom', cacheDir: join(root, 'node_modules/.vite-promptframe-shot'),
      server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
      optimizeDeps: { entries: ['src/localHost.ts', 'src/world.ts'], include: ['three'] },
      customLogger: { info() {}, warn() {}, warnOnce() {}, error: say, clearScreen() {}, hasErrorLogged: () => false, hasWarned: false },
      plugins: [{
        name: 'promptframe-shot',
        resolveId: id => id === VIRTUAL ? id : undefined,
        load: id => id === VIRTUAL ? LOCAL_SHOT_MODULE : undefined,
        configureServer(serving) {
          serving.middlewares.use(servesLaterFiles(root));
          serving.middlewares.use(LOCAL_SHOT_PAGE, (_request, response) => { response.setHeader('content-type', 'text/html'); response.end(LOCAL_SHOT_HTML); });
        },
      }],
    }).then<ViteDevServer>(one => one.listen());
    server = vite;
    if (!browser?.isConnected()) ({ browser, name, software } = await openLocalBrowser(software));
    // Loading the changed source into the page that is open keeps the materials it has compiled; a fresh page compiles them again.
    const stamp = Date.now(), seen = new Set<ModuleNode>();
    for (const module of vite.moduleGraph.idToModuleMap.values()) if (!module.file?.includes('/node_modules/')) vite.moduleGraph.invalidateModule(module, seen, stamp, true);
    if (page && !page.isClosed() && loads < SAME_PAGE) {
      loads += 1;
      await page.evaluate(address => import(address), `/@id/__x00__promptframe-shot?t=${stamp}`);
      return;
    }
    if (!page || page.isClosed()) {
      page = await browser.newPage();
      page.on('pageerror', error => say(error.stack ?? error.message));
      page.on('console', message => {
        const refusal = /GL_?INVALID_\w+.*|INVALID_(?:OPERATION|ENUM|VALUE|FRAMEBUFFER)\w*:.*/u.exec(message.text());
        if (refusal) reasons.push(refusal[0].slice(0, 200));
        else if (message.type() === 'error') say(message.text());
        else if (message.type() === 'warning' && !/GL Driver Message|WebGL: /u.test(message.text())) notes.push(message.text().slice(0, 300));
      });
    }
    loads = 1;
    await page.goto(`http://127.0.0.1:${(vite.httpServer!.address() as AddressInfo).port}${LOCAL_SHOT_PAGE}`);
    // A module that does not compile never sets this, and the server has already said why.
    while (!await page.evaluate(() => Boolean(window.promptframeLocalShot))) {
      if (problems.length) throw Error('the source did not load');
      await new Promise(wait => setTimeout(wait, 30));
    }
  };

  // The browser counts lines in what it was served; the author needs the line in the file.
  const inSource = (text: string) => text.replace(/\b(src\/[^\s()?:]+)(?:\?t=\d+)?:(\d+):(\d+)/gu, (_whole, file: string, line: string, column: string) => {
    const [module] = server?.moduleGraph.getModulesByFile(normalizePath(join(root, file))) ?? [];
    const map = module?.transformResult?.map as SourceMapPayload | null | undefined;
    const found: { originalLine?: number } = map?.mappings ? new SourceMap(map).findEntry(Number(line) - 1, Number(column) - 1) : {};
    return found.originalLine === undefined ? file : `${file}:${found.originalLine + 1}`;
  });

  const look = async ({ items, out, width, columns }: LocalShotRequest): Promise<LocalShotResult> => {
    const from = performance.now();
    let loading = 0;
    problems.length = notes.length = reasons.length = 0;
    const now = fingerprint(root);
    if (now !== drawn || !browser?.isConnected()) {
      drawn = '';
      await load();
      drawn = now;
      loading = Math.round((performance.now() - from) / 100) / 10;
    }
    const picked = await page!.evaluate(list => window.promptframeLocalShot!.pick(list), items);
    const native = await page!.evaluate(() => window.promptframeLocalShot!.frame);
    const wide = native.width >= native.height;
    const tall = native.height / native.width, rows = (count: number) => Math.ceil(picked.length / count);
    const fits = (count: number) => Math.min(native.width, width ?? native.width, SHEET_WIDTH / Math.min(count, picked.length));
    let across = Math.max(1, columns ?? (wide ? (picked.length > 9 ? 4 : picked.length > 2 ? 3 : 2) : picked.length > 5 ? 8 : 5));
    while (!columns && rows(across) * fits(across) * tall > SHEET_HEIGHT) across += 1;
    const cell = Math.round(Math.min(fits(across), SHEET_HEIGHT / rows(across) / tall));
    drawn = '';
    const { sheet, pictures, renderer, refused, seconds } = await page!.evaluate(([frames, w, h, count]) => window.promptframeLocalShot!.draw(frames, w, h, count),
      [picked, cell, Math.round(cell * tall), across] as const);
    drawn = now;
    mkdirSync(out, { recursive: true });
    const path = join(out, 'sheet.jpg');
    writeFileSync(path, Buffer.from(sheet, 'base64'));
    pictures.forEach((picture, index) => writeFileSync(join(out, `frame-${picked[index]!.frame}.png`), Buffer.from(picture, 'base64')));
    const frames = picked.map(one => one.frame), told = [...tellRefused(refused, reasons), ...new Set(notes)];
    const chat = await chatPicture(page!, { frames, columns: across, tile: { width: cell, height: Math.round(cell * tall) }, sheet: `data:image/jpeg;base64,${sheet}` });
    return { sheet: path, folder: out, frames, ...(chat && { chat }), seconds: { load: loading, ...seconds }, ...(told.length ? { notes: told.slice(0, 8) } : {}),
      drawing: software ? `Drawn in software: ${software}.` : `Drawn by the graphics card: ${renderer || name}.` };
  };

  return {
    close,
    async shoot(request: LocalShotRequest): Promise<LocalShotResult> {
      try { return await look(request); }
      catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        // The card gave up, the film did not: a fresh page first, then without the card.
        if (!software && /context lost|crashed|has been closed/iu.test(reason)) {
          if (loads > 1) { await page?.close().catch(() => {}); return await this.shoot(request); }
          await browser?.close().catch(() => {});
          software = 'the graphics card stopped halfway';
          return await this.shoot(request);
        }
        const told = [reason.replace(/^page\.\w+: (?:Error: )?/u, ''), ...problems].filter((one, index) => index || !problems.length || !one.includes('dynamically imported module'));
        const why = inSource([...new Set(told)].join('\n').replace(/https?:\/\/127\.0\.0\.1:\d+\/?/gu, '')).replace(/\0/gu, '')
          .replace(/^\s+at .*(?:node_modules|promptframe-shot|<anonymous>|UtilityScript).*$\n?/gmu, '');
        throw new PromptFrameCliError(`The film could not be drawn: ${why.slice(0, 2500)}`, 'shot.film_not_drawn');
      }
    },
  };
}

/** The version of this command and the packages it draws with. A kept studio with another key is out of date. */
function keyOf(root: string): string {
  const own = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
  const installed = ['node_modules/.package-lock.json', 'node_modules/.modules.yaml', 'package.json'].map(file => join(root, file)).filter(existsSync).map(file => statSync(file).mtimeMs);
  return createHash('sha256').update(`${own}${installed}${process.env.PROMPTFRAME_SHOT_SOFTWARE ?? ''}`).digest('hex');
}
const keptFile = (root: string) => join(root, '.promptframe/shots/.open.json');

/** Runs in the background process: answers looks one at a time and leaves after a few minutes without any. */
export async function keepLocalStudio(root: string): Promise<void> {
  const studio = await openLocalStudio(root);
  const kept: Kept = { port: 0, token: randomBytes(24).toString('hex'), key: keyOf(root) };
  let idle: NodeJS.Timeout, turn: Promise<unknown> = Promise.resolve();
  const leave = async () => {
    try { if ((JSON.parse(readFileSync(keptFile(root), 'utf8')) as Kept).token === kept.token) rmSync(keptFile(root)); } catch { /* already replaced */ }
    await studio.close();
    process.exit(0);
  };
  const wait = () => { clearTimeout(idle); idle = setTimeout(() => void leave(), IDLE_MINUTES * 60_000); };
  const server = createHttpServer((incoming, response) => {
    if (incoming.headers.authorization !== kept.token) { response.writeHead(403).end(); return; }
    if (incoming.headers['x-key'] !== kept.key) { response.writeHead(409).end(); void leave(); return; }
    let body = '';
    incoming.on('data', part => { body += part; });
    incoming.on('end', () => {
      clearTimeout(idle);
      turn = turn.then(async () => {
        try { response.end(JSON.stringify({ result: await studio.shoot(JSON.parse(body) as LocalShotRequest) })); }
        catch (error) { response.end(JSON.stringify({ failure: (error as Error).message })); }
        wait();
      });
    });
  });
  server.requestTimeout = 0;
  await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready));
  kept.port = (server.address() as AddressInfo).port;
  mkdirSync(join(root, '.promptframe/shots'), { recursive: true });
  writeFileSync(`${keptFile(root)}.new`, JSON.stringify(kept), { mode: 0o600 });
  renameSync(`${keptFile(root)}.new`, keptFile(root));
  wait();
}

/** undefined: nobody is there to answer. Drawing a heavy film in software takes minutes, so there is no time limit. */
function ask(root: string, key: string, wanted: LocalShotRequest): Promise<LocalShotResult | undefined> {
  let kept: Kept;
  try { kept = JSON.parse(readFileSync(keptFile(root), 'utf8')) as Kept; } catch { return Promise.resolve(undefined); }
  return new Promise((done, fail) => {
    const asked = request({ host: '127.0.0.1', port: kept.port, method: 'POST', headers: { authorization: kept.token, 'x-key': key } }, response => {
      let body = '';
      response.on('data', part => { body += part; });
      response.on('error', () => done(undefined));
      response.on('end', () => {
        if (response.statusCode !== 200) { done(undefined); return; }
        const { result, failure } = JSON.parse(body) as { result?: LocalShotResult; failure?: string };
        if (result) done(result); else fail(new PromptFrameCliError(failure!, 'shot.film_not_drawn'));
      });
    });
    asked.on('error', () => done(undefined));
    asked.end(JSON.stringify(wanted));
  });
}

/** Draws frames of a film project straight from its source, without a work, a build or an address. */
export async function takeLocalShots(root: string, wanted: LocalShotRequest): Promise<LocalShotResult & { kept: string }> {
  const key = keyOf(root), kept = `The browser stays open for ${IDLE_MINUTES} minutes, so the next look is faster.`;
  const known = await ask(root, key, wanted);
  if (known) return { ...known, kept };
  rmSync(keptFile(root), { force: true });
  const child = spawn(process.execPath, [fileURLToPath(new URL('./local-shot-keeper.js', import.meta.url)), root],
    { cwd: root, detached: true, stdio: 'ignore', windowsHide: true });
  let gone = false;
  child.on('error', () => { gone = true; });
  child.on('exit', () => { gone = true; });
  child.unref();
  while (!gone && !existsSync(keptFile(root))) await new Promise(wait => setTimeout(wait, 30));
  const first = gone ? undefined : await ask(root, key, wanted);
  if (first) return { ...first, kept };
  // No background process is allowed here, so draw in this one.
  const studio = await openLocalStudio(root);
  try { return { ...await studio.shoot(wanted), kept: 'The browser could not stay open here, so every look starts from the beginning.' }; }
  finally { await studio.close(); }
}
