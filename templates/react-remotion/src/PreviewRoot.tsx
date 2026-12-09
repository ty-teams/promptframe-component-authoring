import { promptFrameLocalPreview } from 'virtual:promptframe-local-preview';
import { Player } from '@remotion/player';
import React from 'react';
import {
  PromptFramePreviewApp,
  resolvePromptFramePreviewLocale,
} from '@promptframe/component-kit/preview-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Component from './Component';
import previewEnvelope from './preview-props.json';
import manifest from '../manifest.json';
import { promptFrameDevPublicResources } from './promptframe-dev-public-resources.generated';
import { propsSchema, type ComponentProps } from './schema';

const runtimeEntries = promptFrameDevPublicResources.map(entry => ({ ...entry, url: entry.publicPath }));
const localPreview = await promptFrameLocalPreview;
const modelResources = 'modelResources' in localPreview && localPreview.modelResources && typeof localPreview.modelResources === 'object' ? localPreview.modelResources : undefined;
const hostResources = { ...modelResources, contractVersion: 'component-public-resources.v0.1.0' as const, entries: runtimeEntries };
const ModelBoundComponent = (props: ComponentProps) => {
  const runtimeProps = { ...props, promptFrameResources: hostResources };
  return React.createElement(Component, runtimeProps);
};

const preview = previewEnvelope as {
  durationFrames: number;
  fps: 30;
  width: number;
  height: number;
  props?: unknown;
};

async function mountPreview() {
const initialPropsParse = propsSchema.safeParse(localPreview.props ?? preview.props ?? {});
const initialProps: ComponentProps = initialPropsParse.success
  ? initialPropsParse.data
  : propsSchema.parse({});

const previewParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
const frameValue = previewParams.get('startFrame');
const durationValue = previewParams.get('totalFrames');
const startFrame = Number(frameValue);
const totalFrames = Number(durationValue);
const hasPlaybackWindow = frameValue !== null || durationValue !== null;
const playbackWindow = hasPlaybackWindow && frameValue && durationValue
  && Number.isSafeInteger(startFrame) && Number.isSafeInteger(totalFrames)
  && totalFrames >= Math.max(2, manifest.designedDurationRange.min)
  && totalFrames <= manifest.designedDurationRange.max
  && startFrame >= 0 && startFrame < totalFrames
  ? {
      initialFrame: startFrame,
      inFrame: Math.min(startFrame, totalFrames - 2),
      outFrame: Math.min(totalFrames - 1, startFrame + Math.max(2, preview.durationFrames) - 1),
    }
  : undefined;

const previewLocale = resolvePromptFramePreviewLocale({
  search: typeof window !== 'undefined' ? window.location.search : undefined,
});

const root = document.getElementById('root');

if (!root) {
  throw new Error('Missing preview root element');
}

createRoot(root).render(
  <StrictMode>
    {hasPlaybackWindow && !playbackWindow ? <p role="alert" style={{ padding: 12 }}>
      预览窗口无效。请给出设计时长范围内的 totalFrames 和从 0 开始的 startFrame。
    </p> : null}
    {localPreview.issues.length > 0 && <p role="alert" style={{ padding: 12 }}>
      本地预览素材不可用，当前显示包内示例。请核对所选文件、作品与 CLI 素材读取授权后刷新。
    </p>}
    <PromptFramePreviewApp<ComponentProps>
      previewEnvelope={{ ...preview, props: propsSchema.parse(preview.props ?? {}) }}
      designedDurationRange={manifest.designedDurationRange}
      initialProps={initialProps}
      propsSchema={propsSchema}
      publicResources={promptFrameDevPublicResources}
      locale={previewLocale}
      validateProps={(candidate) => {
        const parsed = propsSchema.safeParse(candidate);
        return parsed.success ? parsed.data : undefined;
      }}
      renderStage={({ props, width, height, fps, durationFrames }) => (
        <Player
          component={ModelBoundComponent}
          inputProps={props}
          durationInFrames={playbackWindow ? totalFrames : durationFrames}
          {...playbackWindow}
          compositionWidth={width}
          compositionHeight={height}
          fps={fps}
          controls
          loop
          acknowledgeRemotionLicense
          style={{
            width: '100%',
            height: '100%',
            background: '#000',
          }}
        />
      )}
    />
  </StrictMode>,
);

}
void mountPreview();
