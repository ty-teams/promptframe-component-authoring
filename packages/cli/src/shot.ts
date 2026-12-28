import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { PromptFrameCliError } from './cli-error.js';
import { buildDevelopmentContents } from './development-build.js';
import { validateDevelopmentContents } from './development-validation.js';
import { captureDevelopmentModule } from './development-workspace.js';

export interface ShotTarget { root: string; module: { id: string; path: string } }
interface Work { width: number; height: number; frames: number; version: number; components: string[] }
/** The three calls the platform's /work-preview page offers to this command. */
interface PreviewShot {
  read(): Promise<Work>;
  show(bundles: unknown[]): Promise<void>;
  capture(frame: number): Promise<{ x: number; y: number; width: number; height: number }>;
}
declare const window: { promptframeShot?: PreviewShot; card?: WebGL2RenderingContext | null };

const CONTROLS_HEIGHT = 140;
const FRAME_HINT = 'The reason names what was still missing. If an error follows it, the component threw: '
  + 'fix that first. Otherwise try a neighbouring frame.';
const NEW_LINK = 'Get a new address with studio_preview, action shot_link, and run the command again.';
/** A headless browser on Linux draws in software unless it is sent to the graphics driver, and WSL reaches its card
 * through this one driver only. On macOS and Windows the browser chooses for itself and is started as always. */
const CARD_ARGS = ['--ignore-gpu-blocklist', '--use-angle=gl-egl'];
const CARD_ENV = existsSync('/dev/dxg') ? { GALLIUM_DRIVER: 'd3d12' } : {};
/** The first picture is the slow one, while the driver prepares every material: up to 17 s for a heavy film. */
const CARD_STEP_LIMIT = 30_000;
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render/iu;

interface ShotOptions { url: string; frames: number[]; targets: ShotTarget[]; out: string }

/** Saves the requested frames of the work at the short-lived preview address. The graphics card is tried first. When
 * anything goes wrong with it, nothing it drew is kept and everything is done again from the start without it. */
export async function takeShots(options: ShotOptions) {
  const url = previewUrl(options.url);
  const launch = browserLauncher();
  let why = process.env.PROMPTFRAME_SHOT_SOFTWARE ? 'PROMPTFRAME_SHOT_SOFTWARE is set' : NO_CARD;
  if (mayUseCard()) {
    try { return await capture(await launch(true), url, options, true, ''); }
    catch (error) {
      // These are about the request, not about the picture: a second round would only say the same later.
      if (error instanceof PromptFrameCliError && /^shot\.(?:component_|frame_outside)/u.test(error.code)) throw error;
      why = givenUp(error);
    }
  }
  return capture(await launch(false), url, options, false, why);
}

const NO_CARD = 'the browser found no graphics card it could use';
const mayUseCard = () => !process.env.PROMPTFRAME_SHOT_SOFTWARE && process.platform === 'linux' && (existsSync('/dev/dxg') || existsSync('/dev/dri'));
const givenUp = (error: unknown) => `the graphics card was tried and given up, ${(error as Error).message.split('\n')[0]!.slice(0, 300).replace(/\.+$/u, '')}`;

/** The browser that draws a film from its source. `software` says why the card is not used, and is empty when it is.
 * Passing a reason leaves the card alone from the start. */
export async function openLocalBrowser(software = ''): Promise<{ browser: Browser; name: string; software: string }> {
  const launch = browserLauncher();
  let why = software || (process.env.PROMPTFRAME_SHOT_SOFTWARE ? 'PROMPTFRAME_SHOT_SOFTWARE is set' : NO_CARD);
  if (!software && mayUseCard()) {
    const browser = await launch(true);
    try {
      const { name, page } = await Promise.race([openCard(browser), tooSlow()]);
      await page.close();
      return { browser, name, software: '' };
    } catch (error) { await browser.close(); why = givenUp(error); }
  }
  const browser = await launch(false), page = await browser.newPage(), name = await whoDraws(page);
  await page.close();
  return { browser, name, software: !name || SOFTWARE.test(name) ? why : '' };
}

async function capture(browser: Browser, url: string, options: ShotOptions, onCard: boolean, why: string) {
  try {
    const card = onCard ? await Promise.race([openCard(browser), tooSlow()]) : undefined;
    const inTime = <T>(work: Promise<T>) => card ? Promise.race([work, tooSlow()]) : work;
    const pictures: Buffer[] = [];
    const failures: string[] = [];
    const newPage = async () => {
      const opened = await browser.newPage();
      opened.on('pageerror', error => failures.push(error.message));
      opened.on('console', message => { if (message.type() === 'error') failures.push(message.text().slice(0, 400)); });
      return opened;
    };
    let page = await newPage();
    const work = await openWork(page, url, failures);
    const outside = options.frames.find(frame => frame >= work.frames);
    if (outside !== undefined) throw new PromptFrameCliError(
      `Frame ${outside} is outside this work, which has frames 0 to ${work.frames - 1}.`, 'shot.frame_outside_work', 2);
    const bundles = await compile(options.targets, work.components);
    const draw = async () => {
      const seen = failures.length;
      // Room for the player controls below the picture, so one picture pixel is one output pixel.
      await page.setViewportSize({ width: work.width, height: work.height + CONTROLS_HEIGHT });
      await inPage(inTime(drawn(page, bundles)), { slice: () => failures.slice(seen, seen + 3) },
        'shot.work_not_drawn', 'The work could not be drawn',
        'Check the named component or asset. If you just changed a component, run its own preview to see the error.');
    };
    await draw();
    mkdirSync(options.out, { recursive: true });
    const shots: Array<{ frame: number; path: string }> = [];
    const failedFrames: Array<{ frame: number; reason: string }> = [];
    let firstError: unknown;
    // A component that throws at one frame leaves the player stopped, and every later frame would wait out its
    // time for nothing. So the work is opened again after a frame that could not be captured.
    let stopped = false;
    for (const frame of options.frames) {
      const path = join(options.out, `frame-${frame}.png`);
      try {
        if (stopped) {
          await page.close();
          page = await newPage();
          const again = await openWork(page, url, failures);
          if (again.version !== work.version) throw new PromptFrameCliError(
            'The work was changed while its frames were being captured. Run the command again.', 'shot.work_changed');
          await draw();
          stopped = false;
        }
        const seen = failures.length;
        await inPage(inTime((async () => {
          const clip = await page.evaluate(value => window.promptframeShot!.capture(value), frame);
          if (card) pictures.push(await page.screenshot({ clip }));
          else await page.screenshot({ path, clip });
        })()), { slice: () => failures.slice(seen, seen + 3) }, 'shot.frame_not_drawn', `Frame ${frame} could not be captured`, FRAME_HINT);
        shots.push({ frame, path });
      } catch (error) {
        if (card) throw error;
        firstError ??= error;
        stopped = true;
        failedFrames.push({ frame, reason: plainReason((error as Error).message) });
      }
    }
    // Nothing was saved: report it as the failure it is. Otherwise keep what was captured and name the rest.
    if (!shots.length && firstError) throw firstError;
    await card?.vouchFor(pictures);
    pictures.forEach((picture, index) => writeFileSync(shots[index]!.path, picture));
    const drawnBy = card?.name ?? await browser.newPage().then(whoDraws).catch(() => '');
    return { workVersion: work.version, localComponents: bundles.map(bundle => bundle.moduleId), shots,
      drawing: drawnBy && !SOFTWARE.test(drawnBy) ? `Drawn by the graphics card: ${drawnBy}.` : `Drawn in software: ${why}.`,
      ...(failedFrames.length ? { failedFrames, hint: FRAME_HINT } : {}) };
  } finally {
    await browser.close();
  }
}

function tooSlow(): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(Error(`not done within ${CARD_STEP_LIMIT / 1000} seconds`)), CARD_STEP_LIMIT).unref();
  });
}

/** Paints the page white with WebGL and names what painted it. */
function whoDraws(page: Page): Promise<string> {
  return page.evaluate(() => {
    document.body.style.cssText = 'margin:0;background:#000';
    const gl = document.body.appendChild(document.createElement('canvas')).getContext('webgl2', { preserveDrawingBuffer: true });
    window.card = gl;
    gl?.clearColor(1, 1, 1, 1);
    gl?.clear(gl.COLOR_BUFFER_BIT);
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  });
}

/** A driver can start and still show nothing, so what it painted white has to come back white in a picture. The page
 * stays open: when the card stops halfway, this canvas is lost together with those of the work. */
async function openCard(browser: Browser) {
  const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
  const name = await whoDraws(page);
  if (!name || SOFTWARE.test(name)) throw Error('the browser does not draw with it');
  const brightest = (picture: Buffer) => page.evaluate(async data => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
      .getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0, 64, 64);
    return Math.max(...context.getImageData(0, 0, 64, 64).data.filter((_, index) => index % 4 < 3));
  }, picture.toString('base64'));
  if (await brightest(await page.screenshot()) < 250) throw Error('it shows nothing');
  return {
    name,
    page,
    async vouchFor(pictures: Buffer[]): Promise<void> {
      if (await page.evaluate(() => window.card!.isContextLost())) throw Error('it stopped halfway');
      for (const picture of pictures) if (await brightest(picture) > 8) return;
      throw Error('every frame came out black');
    },
  };
}

function previewUrl(value: string): string {
  if (URL.canParse(value)) {
    const url = new URL(value);
    if (/^https?:$/u.test(url.protocol) && url.pathname === '/work-preview' && url.hash.length > 1) return url.href;
  }
  throw new PromptFrameCliError('--url is not a preview address, or the part after # was cut off. Keep it in single quotes.',
    'shot.url_invalid', 2, NEW_LINK);
}

/** The installer that came with this command, so the browser it downloads is the one `{}` below looks for. */
function browserInstaller(): string {
  return join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'cli.js');
}

/** Everything temporary goes into one directory that is removed when this process ends, also after an error or
 * Ctrl-C: Playwright leaves empty directories behind when a browser is missing. The user's own browser is never touched. */
function browserLauncher(): (onCard: boolean) => Promise<Browser> {
  const env = { ...process.env } as Record<string, string>;
  const temporary = mkdtempSync(join(tmpdir(), 'promptframe-shot-'));
  process.once('exit', () => rmSync(temporary, { recursive: true, force: true, maxRetries: 3 }));
  process.env.TMPDIR = process.env.TEMP = process.env.TMP = temporary;
  const executablePath = env.PROMPTFRAME_CHROMIUM_EXECUTABLE;
  return async onCard => {
    const drawing = onCard ? { args: CARD_ARGS, env: { ...CARD_ENV, ...env } } : { env };
    let reason = '';
    for (const choice of executablePath ? [{ executablePath }] : [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
      try { return await chromium.launch({ ...choice, ...drawing, headless: true, chromiumSandbox: true, timeout: 20_000 }); }
      catch (error) {
        const text = String(error);
        if (!/is not found at|executable doesn't exist|ENOENT/iu.test(text))
          reason ||= text.split('\n').filter(line => line.trim() && !/<launching>|logs?:$/iu.test(line)).slice(0, 8).join('\n');
      }
    }
    if (reason) throw new PromptFrameCliError(`The browser was found but did not start: ${reason}`, 'shot.browser_failed');
    throw new PromptFrameCliError(executablePath ? 'PROMPTFRAME_CHROMIUM_EXECUTABLE points at a file that does not exist.'
      : 'No Chrome or Edge was found on this computer.', 'shot.browser_missing', 1,
      `Run this once, it needs no administrator rights, then try again: node "${browserInstaller()}" install --only-shell chromium`);
  };
}

async function openWork(page: Page, url: string, failures: string[]): Promise<Work> {
  await inPage((async () => {
    await page.goto(url);
    await page.waitForFunction(() => window.promptframeShot, undefined, { timeout: 30_000 });
  })(), failures, 'shot.page_unavailable', 'The preview page did not open', 'Check the network, then try again.');
  return inPage(page.evaluate(() => window.promptframeShot!.read()), failures,
    'shot.link_refused', 'The platform refused this preview address', NEW_LINK);
}

async function compile(targets: ShotTarget[], used: string[]) {
  const bundles = [];
  for (const { root, module } of targets) {
    const moduleId = String(JSON.parse(readFileSync(resolve(root, module.path, 'manifest.json'), 'utf8')).id);
    if (!used.includes(moduleId)) continue;
    try {
      const source = captureDevelopmentModule(root, module);
      await validateDevelopmentContents(source);
      const { artifacts, entries, runtimeImports } = await buildDevelopmentContents(source);
      bundles.push({ connectionId: randomBytes(16).toString('hex'), moduleId, sourceRevision: source.revision,
        artifactRevision: artifacts.revision, entries, runtimeImports,
        files: artifacts.readFiles().map(file => ({ path: file.path, base64: Buffer.from(file.bytes).toString('base64') })) });
    } catch (error) {
      const { diagnosticCode, code, message, dependency, detail } = error as
        { diagnosticCode?: string; code?: string; message?: string; dependency?: string; detail?: string };
      throw new PromptFrameCliError(`Component ${moduleId} did not compile: ${diagnosticCode ?? code ?? message}`
        + (dependency ? ` (${dependency})` : ''), 'shot.component_not_compiled', 1,
        detail ?? 'Run promptframe check and the type check in that directory to see the line.');
    }
  }
  if (targets.length && !bundles.length) throw new PromptFrameCliError(
    `This work does not use the component in that directory. It uses: ${used.join(', ') || 'none'}.`,
    'shot.component_not_used', 1, 'Build it once with promptframe upload and put the returned componentRef on a node.');
  return bundles;
}

/** The page takes its three calls away when it crashes, so a crash is reported at once instead of after the timeout. */
async function drawn(page: Page, bundles: unknown[]): Promise<void> {
  const crashed = page.waitForFunction(() => !window.promptframeShot, undefined, { timeout: 90_000 })
    .then(() => { throw Error('the preview page crashed'); });
  await Promise.race([page.evaluate(value => window.promptframeShot!.show(value), bundles), crashed]);
}

function plainReason(message: string): string {
  const reason = message.replace(/^Frame \d+ could not be captured: /u, '');
  return reason.includes('inspect_studio_media_read_failed')
    ? `the preview page could not read a picture, video or sound used at this frame (${reason})` : reason;
}

/** Browser errors quote addresses, and the preview address is a credential: never repeat any of them. */
async function inPage<T>(work: Promise<T>, failures: Pick<string[], 'slice'>, code: string, message: string, hint: string): Promise<T> {
  try { return await work; }
  catch (error) {
    const reason = [error instanceof Error ? error.message : String(error), ...failures.slice(0, 3)].join('\n')
      .replace(/https?:\/\/[^\s"')]+/gu, '<address>').replace(/^page\.\w+: (?:Error: )?/u, '').replace(/^\s+at .*$/gmu, '').replace(/\n\s*\n/gu, '\n').trim();
    throw new PromptFrameCliError(`${message}: ${reason.slice(0, 1500)}`, code, 1, hint);
  }
}
