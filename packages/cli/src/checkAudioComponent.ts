import {readFile} from 'node:fs/promises';
import path from 'node:path';
import type {AudioEntryV2, ComponentManifest} from '@promptframe/contracts';
import {chromium} from 'playwright-core';
import {build} from 'vite';

export async function checkAudioComponent(dir: string, manifest: ComponentManifest, entry: AudioEntryV2) {
  const preview = JSON.parse(await readFile(path.join(dir, 'src/preview-props.json'), 'utf8')) as {
    props?: unknown; durationFrames: number; fps: number;
    seed?: number; events?: Array<{eventId: string; kind: string; timeSeconds: number}>;
  };
  const durationSeconds = Math.min(entry.maxDurationSeconds, preview.durationFrames / preview.fps);
  const sourcePath = path.resolve(dir, manifest.entry.sourcePath);
  const schemaPath = path.resolve(dir, manifest.entry.propsSchemaPath);
  const virtualId = path.join(dir, '__promptframe_audio_check__.mjs');
  const output = await build({
    root: dir, configFile: false, envDir: false, publicDir: false, logLevel: 'silent',
    define: {'process.env.NODE_ENV': JSON.stringify('production')},
    plugins: [{
      name: 'promptframe-audio-check',
      resolveId: id => id === virtualId ? virtualId : undefined,
      load(id) {
        if (id !== virtualId) return;
        return `
          import {createAudio} from ${JSON.stringify(sourcePath)};
          import * as schema from ${JSON.stringify(schemaPath)};
          import {renderAudioEntry} from '@promptframe/component-kit/audio';
          export function render(input) {
            const props = (schema.PropsSchema ?? schema.propsSchema).parse(input.props ?? {});
            return renderAudioEntry(createAudio, {...input, props});
          }
        `;
      },
    }],
    build: {
      write: false, emptyOutDir: false,
      lib: {entry: virtualId, formats: ['es'], fileName: 'check-audio'},
      rolldownOptions: {output: {codeSplitting: false}},
    },
  });
  const built = Array.isArray(output) ? output[0] : output;
  if (!built || !('output' in built)) throw Error('audio.check.bundle_unavailable');
  const script = built.output.find(file => file.type === 'chunk' && file.isEntry);
  if (!script || script.type !== 'chunk') throw Error('audio.check.bundle_unavailable');

  const browser = await chromium.launch({
    headless: true, timeout: 10_000,
    ...(process.env.PROMPTFRAME_CHROMIUM_EXECUTABLE
      ? {executablePath: process.env.PROMPTFRAME_CHROMIUM_EXECUTABLE}
      : {channel: 'chrome'}),
  }).catch(() => {throw Error('audio.check.chromium_unavailable');});
  try {
    const context = await browser.newContext({serviceWorkers: 'block'});
    const documentUrl = 'http://127.0.0.1/promptframe-check-audio';
    await context.route('**/*', route => route.request().url() === documentUrl
      ? route.fulfill({
        contentType: 'text/html',
        headers: {'Content-Security-Policy': "default-src 'none'; script-src blob:"},
        body: '<!doctype html><title>PromptFrame audio check</title>',
      })
      : route.abort());
    const page = await context.newPage();
    await page.goto(documentUrl);
    const {seed = 1, events = []} = preview;
    const input = {durationSeconds, props: preview.props, seed, channels: entry.channels, events, mode: entry.mode};
    const evaluation = page.evaluate(async ({code, input}) => {
      async function sample() {
        const uri = URL.createObjectURL(new Blob([code], {type: 'text/javascript'}));
        const originalRandom = Math.random;
        try {
          Math.random = () => { throw Error('audio.module_random_unavailable'); };
          const module = await import(uri);
          Math.random = originalRandom;
          return await module.render(input);
        } finally {
          Math.random = originalRandom;
          URL.revokeObjectURL(uri);
        }
      }
      const first = await sample();
      const second = await sample();
      const sha256 = async (bytes: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        byte => byte.toString(16).padStart(2, '0')).join('');
      const digest = await sha256(first.wav.buffer);
      const secondDigest = await sha256(second.wav.buffer);
      const difference = digest === secondDigest ? undefined : first.wav.findIndex((byte: number, i: number) => byte !== second.wav[i]);
      return {digest, secondDigest, frames: first.frames, difference};
    }, {code: script.code, input});
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const receipt = await Promise.race([evaluation, new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(Error('audio.check.deadline')), entry.mode === 'one_shot' ? 10_000 : 30_000);
      })]);
      if (receipt.difference !== undefined) {
        const sample = Math.floor((receipt.difference - 44) / 3 / entry.channels);
        throw Error(`audio.check.nondeterministic: first different WAV byte ${receipt.difference}, sample frame ${sample}`);
      }
      return {sha256: receipt.digest, frames: receipt.frames, durationSeconds, browser: browser.version()};
    } finally {
      clearTimeout(timer);
    }
  } finally {
    await browser.close();
  }
}
