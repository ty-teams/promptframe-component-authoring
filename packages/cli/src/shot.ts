import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { PromptFrameCliError } from './cli-error.js';
import { buildDevelopmentContents } from './development-build.js';
import { unsupportedDependencyHint } from './development-process.js';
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
declare const window: { promptframeShot?: PreviewShot };

const CONTROLS_HEIGHT = 140;
const FRAME_HINT = 'The reason names what was still missing. If an error follows it, the component threw: '
  + 'fix that first. Otherwise try a neighbouring frame.';
const NEW_LINK = 'Get a new address with studio_preview, action shot_link, and run the command again.';

/** Opens the short-lived preview address in a private headless browser and saves the requested frames. */
export async function takeShots(options: { url: string; frames: number[]; targets: ShotTarget[]; out: string }) {
  const url = previewUrl(options.url);
  const browser = await openBrowser();
  try {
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
      await inPage(drawn(page, bundles), { slice: () => failures.slice(seen, seen + 3) },
        'shot.work_not_drawn', 'The work could not be drawn',
        'Check the named component or asset. If you just changed a component, run its own preview to see the error.');
    };
    await draw();
    mkdirSync(options.out, { recursive: true });
    const shots = [];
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
        await inPage((async () => {
          const clip = await page.evaluate(value => window.promptframeShot!.capture(value), frame);
          await page.screenshot({ path, clip });
        })(), { slice: () => failures.slice(seen, seen + 3) }, 'shot.frame_not_drawn', `Frame ${frame} could not be captured`, FRAME_HINT);
        shots.push({ frame, path });
      } catch (error) {
        firstError ??= error;
        stopped = true;
        failedFrames.push({ frame, reason: plainReason((error as Error).message) });
      }
    }
    // Nothing was saved: report it as the failure it is. Otherwise keep what was captured and name the rest.
    if (!shots.length && firstError) throw firstError;
    return { workVersion: work.version, localComponents: bundles.map(bundle => bundle.moduleId), shots,
      ...(failedFrames.length ? { failedFrames, hint: FRAME_HINT } : {}) };
  } finally {
    await browser.close();
  }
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
async function openBrowser(): Promise<Browser> {
  const env = { ...process.env } as Record<string, string>;
  const temporary = mkdtempSync(join(tmpdir(), 'promptframe-shot-'));
  process.once('exit', () => rmSync(temporary, { recursive: true, force: true, maxRetries: 3 }));
  process.env.TMPDIR = process.env.TEMP = process.env.TMP = temporary;
  const executablePath = env.PROMPTFRAME_CHROMIUM_EXECUTABLE;
  let reason = '';
  for (const choice of executablePath ? [{ executablePath }] : [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try { return await chromium.launch({ ...choice, env, headless: true, chromiumSandbox: true, timeout: 20_000 }); }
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
      const { diagnosticCode, code, message, dependency } = error as
        { diagnosticCode?: string; code?: string; message?: string; dependency?: string };
      throw new PromptFrameCliError(`Component ${moduleId} did not compile: ${diagnosticCode ?? code ?? message}`
        + (dependency ? ` (${dependency})` : ''), 'shot.component_not_compiled', 1,
        dependency ? unsupportedDependencyHint(dependency)
          : 'Run promptframe check and the type check in that directory to see the line.');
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
