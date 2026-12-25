import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import {
  componentManifestSchema,
  evaluatePromptFrameDependencyPolicy,
  PROMPTFRAME_COMPONENT_RUNTIME_GENERATION,
  SPATIAL_COMPONENT_ENTRY_VERSION,
} from '../../contracts/dist/index.js';
// The independently versioned scaffold uses its own current template, while a
// reused CLI keeps the release metadata it was actually published with.
const PROMPTFRAME_AUTHORING_STANDARD_RELEASE = JSON.parse(await readFile(new URL('../../../authoring-release.json', import.meta.url), 'utf8'));

const execFileAsync = promisify(execFile);
const packageRoot = path.resolve(import.meta.dirname, '..');
const cliPath = path.join(packageRoot, 'dist/index.js');

test('created component keeps the local Player out of its runtime dependency policy', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-runtime-'));
  const target = path.join(dir, 'component');
  try {
    await execFileAsync('node', [cliPath, target, '--name', 'runtime-boundary']);
    const packageJson = JSON.parse(await readFile(path.join(target, 'package.json'), 'utf8'));
    // Upload admission evaluates runtime dependencies; local authoring tools
    // remain installed for the workspace's development Player and build.
    const { devDependencies, ...runtimePackage } = packageJson;
    const policy = evaluatePromptFrameDependencyPolicy({ packageJson: runtimePackage, lockfilePresent: true });
    assert.equal(policy.status, 'allow', JSON.stringify(policy.diagnostics));
    assert.equal(policy.lane, 'platform_core');
    assert.equal(packageJson.dependencies['@remotion/player'], undefined);
    assert.equal(devDependencies['@remotion/player'], PROMPTFRAME_COMPONENT_RUNTIME_GENERATION.remotion);
    assert.match(await readFile(path.join(target, 'src/PreviewRoot.tsx'), 'utf8'), /PromptFramePreviewApp/);
    assert.doesNotMatch(await readFile(path.join(target, 'src/Component.tsx'), 'utf8'), /@remotion\/player/);
    const unknown = evaluatePromptFrameDependencyPolicy({
      packageJson: { ...runtimePackage, dependencies: { ...runtimePackage.dependencies, 'unreviewed-runtime': '1.0.0' } },
      lockfilePresent: true,
    });
    assert.equal(unknown.status, 'manual_review');
    assert.equal(unknown.quarantine, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('create CLI honors explicit component name independently of target directory', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-name-'));
  const target = path.join(dir, 'workspace-output');
  try {
    await execFileAsync('node', [
      cliPath,
      target,
      '--name',
      'sales-funnel-pulse',
      '--display-name',
      'Sales Funnel Pulse',
      '--description',
      'Sales funnel component',
    ]);

    const manifest = JSON.parse(await readFile(path.join(target, 'manifest.json'), 'utf8'));
    const packageJson = JSON.parse(await readFile(path.join(target, 'package.json'), 'utf8'));
    const scaffold = JSON.parse(await readFile(path.join(target, '.promptframe/scaffold.json'), 'utf8'));
    const createPackage = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
    const previewRoot = await readFile(path.join(target, 'src/PreviewRoot.tsx'), 'utf8');
    assert.equal(manifest.name, 'sales-funnel-pulse');
    assert.equal(manifest.displayName, 'Sales Funnel Pulse');
    assert.equal(manifest.description, 'Sales funnel component');
    assert.equal(packageJson.name, 'sales-funnel-pulse');
    assert.match(previewRoot, /PromptFramePreviewApp/);
    assert.match(previewRoot, /renderStage/);
    assert.doesNotMatch(previewRoot, /function PreviewApp/);
    assert.doesNotMatch(previewRoot, /useState/);
    assert.doesNotMatch(previewRoot, /previewMessages/);
    assert.equal(scaffold.schemaVersion, 'promptframe.scaffold.v0.1.0');
    assert.equal(scaffold.createdByPackage, 'create-promptframe-component');
    assert.equal(scaffold.createdByVersion, createPackage.version);
    assert.equal(scaffold.templateName, 'react-remotion');
    assert.match(scaffold.templateDigest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(scaffold.templateDigest, PROMPTFRAME_AUTHORING_STANDARD_RELEASE.scaffoldTemplates.find(row => row.name === 'react-remotion').digest);
    assert.match(scaffold.createdAt, /^\d{4}-\d{2}-\d{2}T/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('spatial entries use role-specific templates in standalone and multi-entry projects', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-spatial-'));
  try {
    const invalid = path.join(dir, 'invalid');
    await assert.rejects(execFileAsync('node', [cliPath, invalid, '--spatial-entry', 'unavailable']));
    await assert.rejects(access(invalid));

    const standalone = path.join(dir, 'standalone');
    const workspace = path.join(dir, 'workspace');
    await execFileAsync('node', [cliPath, standalone, '--spatial-entry', 'scene_transition']);
    await execFileAsync('node', [cliPath, workspace, '--workspace', '--component', 'wipe', '--spatial-entry', 'scene_transition']);
    const workspaceComponent = path.join(workspace, 'components/wipe');
    const digests = [];
    for (const component of [standalone, workspaceComponent]) {
      const manifest = componentManifestSchema.parse(JSON.parse(await readFile(path.join(component, 'manifest.json'), 'utf8')));
      assert.deepEqual(manifest.spatialEntry, {
        contractVersion: SPATIAL_COMPONENT_ENTRY_VERSION, kind: 'scene_transition',
      });
      const preview = JSON.parse(await readFile(path.join(component, 'src/preview-props.json'), 'utf8'));
      assert.deepEqual(preview.props, {curve: 1});
      const metadata = JSON.parse(await readFile(path.join(component, '.promptframe/scaffold.json'), 'utf8'));
      assert.equal(metadata.templateName, 'spatial-transition');
      assert.match(metadata.templateDigest, /^sha256:[a-f0-9]{64}$/);
      digests.push(metadata.templateDigest);
    }
    assert.equal(digests[0], digests[1]);

    await execFileAsync('node', [cliPath, workspace, '--workspace', '--component', 'split', '--spatial-entry', 'frame_effect']);
    const split = path.join(workspace, 'components/split');
    const effectManifest = componentManifestSchema.parse(JSON.parse(await readFile(path.join(split, 'manifest.json'), 'utf8')));
    assert.deepEqual(effectManifest.spatialEntry, {
      contractVersion: SPATIAL_COMPONENT_ENTRY_VERSION, kind: 'frame_effect', views: ['left', 'right'],
    });
    const effectMetadata = JSON.parse(await readFile(path.join(split, '.promptframe/scaffold.json'), 'utf8'));
    assert.equal(effectMetadata.templateName, 'spatial-effect');
    assert.notEqual(effectMetadata.templateDigest, digests[0]);

    await execFileAsync('node', [cliPath, workspace, '--workspace', '--component', 'solid', '--spatial-entry', 'scene_object']);
    const object = path.join(workspace, 'components/solid');
    const objectManifest = componentManifestSchema.parse(JSON.parse(await readFile(path.join(object, 'manifest.json'), 'utf8')));
    assert.equal(objectManifest.spatialEntry.kind, 'scene_object');
    assert.equal(objectManifest.spatialEntry.contractVersion, 'promptframe-spatial-component-entry/v2');
    assert.equal(objectManifest.spatialEntry.exportName, 'createSpatial');
    assert.deepEqual(objectManifest.spatialEntry.anchors, ['base', 'face']);
    assert.equal(objectManifest.dependencies.three, '0.184.0');
    await assert.rejects(access(path.join(object, 'spatial-entry.json')));

    await execFileAsync('node', [cliPath, workspace, '--workspace', '--component', 'tip', '--spatial-entry', 'motion']);
    const motion = path.join(workspace, 'components/tip');
    const motionManifest = componentManifestSchema.parse(JSON.parse(await readFile(path.join(motion, 'manifest.json'), 'utf8')));
    assert.equal(motionManifest.spatialEntry.motion.target, 'object');
    assert.equal(motionManifest.spatialEntry.motion.events[0].id, 'contact');
    const workspaceManifest = JSON.parse(await readFile(path.join(workspace, 'promptframe-workspace.json'), 'utf8'));
    assert.equal(workspaceManifest.components.length, 4);

    const orbit = path.join(dir, 'orbit');
    await execFileAsync('node', [cliPath, orbit, '--spatial-entry', 'motion', '--motion-target', 'camera']);
    const cameraManifest = componentManifestSchema.parse(JSON.parse(await readFile(path.join(orbit, 'manifest.json'), 'utf8')));
    assert.equal(cameraManifest.spatialEntry.motion.target, 'camera');
    await assert.rejects(access(path.join(orbit, 'camera-entry.json')));

    const film = path.join(dir, 'film');
    await execFileAsync('node', [cliPath, film, '--spatial-entry', 'world']);
    const filmManifest = componentManifestSchema.parse(JSON.parse(await readFile(path.join(film, 'manifest.json'), 'utf8')));
    assert.equal(filmManifest.spatialEntry.scope, 'world');
    assert.equal(filmManifest.dependencies.three, '0.184.0');
    assert.equal(JSON.parse(await readFile(path.join(film, '.promptframe/scaffold.json'), 'utf8')).templateName, 'spatial-world');
    // Authors write from the README alone, so the parts and options it shows must exist in src/stage.
    const stage = await Promise.all((await readdir(path.join(film, 'src/stage'))).map(file => readFile(path.join(film, 'src/stage', file), 'utf8')));
    const readme = (await readFile(path.join(film, 'README.md'), 'utf8')).replace(/\/\/.*|\/\*.*?\*\//g, '');
    const calls = [...readme.matchAll(/\b(create[A-Z]\w+)\((?:(?:stage|three)[^{}()]*\{([^{}]*))?/g)];
    assert.ok(new Set(calls.map(([, name]) => name)).size >= 10);
    for (const [, name, options = ''] of calls) {
      const source = stage.find(text => text.includes(`export function ${name}(`));
      assert.ok(source, `README.md uses ${name}, which src/stage does not export`);
      for (const [, option] of options.matchAll(/(?:^|,)\s*([a-z]\w*)\s*(?=[:,]|$)/gi)) assert.match(source, new RegExp(`\\b${option}\\??:`), `README.md: ${name} has no ${option}`);
    }
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

test('audio scaffold installs the CLI that supports adoption without a visual preview', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-audio-'));
  const target = path.join(dir, 'audio-component');
  try {
    await execFileAsync('node', [cliPath, target, '--spatial-entry', 'audio']);
    const manifest = componentManifestSchema.parse(JSON.parse(await readFile(path.join(target, 'manifest.json'), 'utf8')));
    const packageJson = JSON.parse(await readFile(path.join(target, 'package.json'), 'utf8'));
    const scaffold = JSON.parse(await readFile(path.join(target, '.promptframe/scaffold.json'), 'utf8'));
    assert.equal(manifest.spatialEntry.kind, 'audio');
    assert.equal(packageJson.devDependencies['@promptframe/cli'], '0.1.125');
    assert.equal(scaffold.templateName, 'audio');
    assert.equal(scaffold.templateDigest, PROMPTFRAME_AUTHORING_STANDARD_RELEASE.scaffoldTemplates.find(row => row.name === 'audio').digest);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('create CLI rejects unknown --template values instead of using the default', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-template-'));
  const target = path.join(dir, 'component');
  try {
    await assert.rejects(execFileAsync('node', [cliPath, target, '--template', 'spatial-world']), /use --spatial-entry world/);
    await assert.rejects(execFileAsync('node', [cliPath, target, '--template=nonsense']), /the only template is react-remotion/);
    await assert.rejects(access(target));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('create CLI force overwrites template files in a non-empty target', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-force-'));
  const target = path.join(dir, 'component-output');
  try {
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, 'README.md'), 'stale readme\n');

    await execFileAsync('node', [
      cliPath,
      target,
      '--name',
      'forced-component',
      '--force',
    ]);

    const manifest = JSON.parse(await readFile(path.join(target, 'manifest.json'), 'utf8'));
    const readme = await readFile(path.join(target, 'README.md'), 'utf8');
    assert.equal(manifest.name, 'forced-component');
    assert.doesNotMatch(readme, /stale readme/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('create CLI scaffolds an advanced workspace with one component', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-workspace-'));
  const target = path.join(dir, 'component-workspace');
  try {
    const { stdout } = await execFileAsync('node', [
      cliPath,
      target,
      '--workspace',
      '--component',
      'image-particle-remotion',
      '--display-name',
      'Image Particle Remotion',
      '--description',
      'Image particle workspace fixture',
    ]);
    assert.match(stdout, /Next steps: pnpm install && pnpm run check/);

    const workspace = JSON.parse(await readFile(path.join(target, 'promptframe-workspace.json'), 'utf8'));
    assert.equal(workspace.schemaVersion, 'promptframe-workspace.v0.1.0');
    assert.deepEqual(workspace.components, [{
      id: '@marketplace/image-particle-remotion',
      path: 'components/image-particle-remotion',
    }]);

    const rootPackage = JSON.parse(await readFile(path.join(target, 'package.json'), 'utf8'));
    assert.equal(rootPackage.private, true);
    assert.equal(rootPackage.packageManager, 'pnpm@10.0.0');
    assert.equal(rootPackage.devDependencies?.['@promptframe/cli'], '^0.1.92');
    assert.equal(rootPackage.scripts.check, 'promptframe workspace validate . && promptframe check . --workspace-component @marketplace/image-particle-remotion');
    assert.equal(rootPackage.scripts.upload, 'promptframe upload . --workspace-component @marketplace/image-particle-remotion');
    assert.equal(rootPackage.scripts['setup-ci'], 'promptframe setup-ci . --provider github --workspace');

    const pnpmWorkspace = await readFile(path.join(target, 'pnpm-workspace.yaml'), 'utf8');
    assert.match(pnpmWorkspace, /components\/\*/);
    assert.match(pnpmWorkspace, /packages\/\*/);

    const manifest = JSON.parse(await readFile(path.join(target, 'components/image-particle-remotion/manifest.json'), 'utf8'));
    const scaffold = JSON.parse(await readFile(path.join(target, 'components/image-particle-remotion/.promptframe/scaffold.json'), 'utf8'));
    assert.equal(manifest.id, '@marketplace/image-particle-remotion');
    assert.equal(manifest.name, 'image-particle-remotion');
    assert.equal(manifest.displayName, 'Image Particle Remotion');
    assert.equal(manifest.description, 'Image particle workspace fixture');
    assert.equal(scaffold.createdByPackage, 'create-promptframe-component');
    assert.equal(scaffold.templateName, 'react-remotion');
    assert.match(scaffold.templateDigest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(scaffold.templateDigest, PROMPTFRAME_AUTHORING_STANDARD_RELEASE.scaffoldTemplates.find(row => row.name === 'react-remotion').digest);
    assert.equal(await fileExists(path.join(target, 'components/image-particle-remotion/.github/workflows/promptframe-component.yml')), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('create CLI registers deep and root-relative component paths in the pnpm workspace', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-nested-workspace-'));
  try {
    const entries = [
      ['title-card', 'works/film-a/components/title-card'],
      ['flow-card', 'components/diagram/flow-card'],
      ['metric-card', 'metric-card'],
    ];
    for (const [name, componentPath] of entries) {
      await execFileAsync('node', [cliPath, dir, '--workspace', '--component', name, '--component-path', componentPath]);
    }
    const workspace = JSON.parse(await readFile(path.join(dir, 'promptframe-workspace.json'), 'utf8'));
    assert.deepEqual(workspace.components.map(entry => entry.path), entries.map(([, componentPath]) => componentPath));
    const pnpmWorkspace = await readFile(path.join(dir, 'pnpm-workspace.yaml'), 'utf8');
    for (const [, componentPath] of entries) assert.ok(pnpmWorkspace.includes(`  - ${JSON.stringify(componentPath)}\n`));
    assert.doesNotMatch(pnpmWorkspace, /"works\/\*"/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('create CLI appends workspace components without overwriting root state', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-create-workspace-append-'));
  const target = path.join(dir, 'component-workspace');
  try {
    await execFileAsync('node', [
      cliPath,
      target,
      '--workspace',
      '--component',
      'text-reveal-motion',
      '--display-name',
      'Text Reveal Motion',
      '--description',
      'Text reveal fixture',
    ]);

    const packagePath = path.join(target, 'package.json');
    const rootPackage = JSON.parse(await readFile(packagePath, 'utf8'));
    rootPackage.scripts.custom = 'echo keep-me';
    rootPackage.devDependencies['left-alone'] = '1.0.0';
    await writeFile(packagePath, `${JSON.stringify(rootPackage, null, 2)}\n`, 'utf8');

    await execFileAsync('node', [
      cliPath,
      target,
      '--workspace',
      '--component',
      'media-rich-showcase',
      '--display-name',
      'Media Rich Showcase',
      '--description',
      'Media rich fixture',
    ]);

    const workspace = JSON.parse(await readFile(path.join(target, 'promptframe-workspace.json'), 'utf8'));
    assert.deepEqual(workspace.components, [
      {
        id: '@marketplace/text-reveal-motion',
        path: 'components/text-reveal-motion',
      },
      {
        id: '@marketplace/media-rich-showcase',
        path: 'components/media-rich-showcase',
      },
    ]);

    const nextPackage = JSON.parse(await readFile(packagePath, 'utf8'));
    assert.equal(nextPackage.scripts.check, 'promptframe workspace validate . && promptframe check . --workspace-component @marketplace/text-reveal-motion');
    assert.equal(nextPackage.scripts.upload, 'promptframe upload . --workspace-component @marketplace/text-reveal-motion');
    assert.equal(nextPackage.scripts.custom, 'echo keep-me');
    assert.equal(nextPackage.devDependencies['left-alone'], '1.0.0');
    assert.equal(nextPackage.devDependencies['@promptframe/cli'], '^0.1.92');

    assert.equal(await fileExists(path.join(target, 'components/text-reveal-motion/.github/workflows/promptframe-component.yml')), false);
    assert.equal(await fileExists(path.join(target, 'components/media-rich-showcase/.github/workflows/promptframe-component.yml')), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function fileExists(pathname) {
  try {
    await access(pathname);
    return true;
  } catch {
    return false;
  }
}
