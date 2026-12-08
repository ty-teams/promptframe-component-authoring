import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createSeededAudioRandom, type AudioEntryV2, type ComponentManifest} from '@promptframe/contracts';
import {chromium} from 'playwright-core';
import {build} from 'vite';

export async function checkAudioComponent(dir: string, manifest: ComponentManifest, entry: AudioEntryV2) {
  const preview = JSON.parse(await readFile(path.join(dir, 'src/preview-props.json'), 'utf8')) as {
    props?: unknown; durationFrames: number; fps: number;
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
          import {createSeededAudioRandom} from '@promptframe/contracts';
          import {renderAuthoredAudio} from '@promptframe/component-kit/audio';
          export async function render(input) {
            const original = Math.random;
            Math.random = createSeededAudioRandom(input.seed);
            try {
              const props = (schema.PropsSchema ?? schema.propsSchema).parse(input.props ?? {});
              return await renderAuthoredAudio(createAudio, {...input, props}, Math.random);
            } finally { Math.random = original; }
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
    await context.addInitScript({content: `Math.random = (${createSeededAudioRandom.toString()})(1);`});
    const page = await context.newPage();
    await page.goto(documentUrl);
    const input = {durationSeconds, props: preview.props, seed: 1, channels: entry.channels, events: []};
    const evaluation = page.evaluate(async ({code, input}) => {
      const uri = URL.createObjectURL(new Blob([code], {type: 'text/javascript'}));
      try {
        const module = await import(uri);
        const first = await module.render(input);
        const second = await module.render(input);
        const sha256 = async (bytes: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
          byte => byte.toString(16).padStart(2, '0')).join('');
        const digest = await sha256(first.wav.buffer);
        const secondDigest = await sha256(second.wav.buffer);
        const difference = digest === secondDigest ? undefined : first.wav.findIndex((byte: number, i: number) => byte !== second.wav[i]);
        return {digest, secondDigest, frames: first.frames, difference};
      } finally {
        URL.revokeObjectURL(uri);
      }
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
