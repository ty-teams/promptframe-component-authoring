import {renderAudioEntry} from '@promptframe/component-kit/audio';
import type {AudioEvent} from '@promptframe/component-kit';
import {audioEntryV2} from '@promptframe/contracts';
import {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import manifest from '../manifest.json';
import {createAudio} from './Component';
import {propsSchema} from './schema';
import preview from './preview-props.json';

type AudioResult = Awaited<ReturnType<typeof renderAudioEntry>>;

export function AudioPreview() {
  const [audio, setAudio] = useState<{result: AudioResult; url: string}>();
  const [error, setError] = useState<string>();
  const [running, setRunning] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const result = audio?.result;
  useEffect(() => {
    if (audio) return () => URL.revokeObjectURL(audio.url);
  }, [audio]);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!result || !context) return;
    const {width, height} = context.canvas;
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#2563eb';
    const step = width / result.waveform.length;
    result.waveform.forEach((peak, index) => {
      const half = peak * height / 2;
      context.fillRect(index * step, height / 2 - half, Math.max(1, step - 1), half * 2);
    });
  }, [result]);
  async function generate() {
    setRunning(true);
    setError(undefined);
    try {
      const entry = audioEntryV2.parse(manifest.spatialEntry);
      const {seed = 1, events = []} = preview as typeof preview & {seed?: number; events?: AudioEvent[]};
      const durationSeconds = Math.min(entry.maxDurationSeconds, preview.durationFrames / preview.fps);
      const result = await renderAudioEntry(createAudio, {
        channels: entry.channels, durationSeconds, seed, mode: entry.mode,
        props: propsSchema.parse(preview.props), events,
      });
      setAudio({result, url: URL.createObjectURL(new Blob([result.wav], {type: 'audio/wav'}))});
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '生成失败');
    } finally {
      setRunning(false);
    }
  }
  return <main style={{fontFamily: 'system-ui', maxWidth: 720, margin: '2rem auto', padding: '0 1rem'}}>
    <h1>__DISPLAY_NAME__</h1>
    <button type="button" disabled={running} onClick={() => void generate()}>{running ? '生成中' : '生成音效'}</button>
    {error && <p role="alert">{error}</p>}
    {result && <>
      <canvas ref={canvas} width={640} height={112} style={{width: '100%', display: 'block', marginBlock: '1rem'}}
        aria-label="音效波形" />
      <p>峰值 {result.peakDbfs.toFixed(2)} dBFS · RMS {result.rms.toFixed(4)} · 起音 {result.onsetMs.toFixed(2)} ms</p>
      <p><audio controls src={audio.url} aria-label="试听音效" /> <a href={audio.url} download="sound.wav">下载 WAV</a></p>
    </>}
  </main>;
}

const root = document.getElementById('root');
if (!root) throw Error('Missing preview root element');
createRoot(root).render(<AudioPreview />);
