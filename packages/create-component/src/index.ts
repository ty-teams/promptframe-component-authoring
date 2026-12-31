#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {canonicalizePromptFramePolicy, spatialComponentEntrySchema} from '@promptframe/contracts';

const spatialTemplates = {
  scene_object: {name: 'spatial-object', layer: 'element', category: 'shape', componentType: 'contained_widget', hint: 'spatial object with anchors'},
  frame_effect: {name: 'spatial-effect', layer: 'motion', category: 'effect', componentType: 'overlay', hint: 'split-view effect'},
  motion: {name: 'spatial-motion', layer: 'motion', category: 'motion', componentType: 'contained_widget', hint: 'object motion with a contact event'},
  world: {name: 'spatial-world', layer: 'element', category: 'shape', componentType: 'contained_widget', hint: 'whole film with its own camera, look and sound'},
  audio: {name: 'audio', layer: 'element', category: 'shape', componentType: 'contained_widget', hint: 'deterministic offline sound'},
};

const targetArg = process.argv[2];
if (!targetArg || targetArg === '--help' || targetArg === '-h') {
  console.log('Usage: npm create promptframe-component <component-dir> -- [--name sales-funnel] [--display-name "Sales Funnel"] [--force]');
  console.log('       npm create promptframe-component <workspace-dir> -- --workspace --component image-particle-remotion [--component-path components/image-particle-remotion] [--id @marketplace/image-particle-remotion]');
  console.log('       Add --spatial-entry world|scene_object|frame_effect|motion|audio to select a starter.');
  console.log('       Use --spatial-entry world for a whole film: a lit 3D starting point, building blocks and an illustrated guide to the samples.');
  console.log('       Use --spatial-entry motion --motion-target camera for an orbit track.');
  console.log('       Use --spatial-entry audio --audio-mode one_shot|track for offline sound.');
  process.exit(targetArg ? 0 : 1);
}

const argv = process.argv.slice(3);
const spatialEntry = valueAfter(argv, '--spatial-entry');
const spatialTemplate = spatialEntry && Object.hasOwn(spatialTemplates, spatialEntry)
  ? spatialTemplates[spatialEntry as keyof typeof spatialTemplates] : undefined;
if (hasFlag(argv, '--spatial-entry') && !spatialTemplate) {
  console.error(`create.spatial_entry_invalid: expected ${Object.keys(spatialTemplates).join(', ')}`);
  process.exit(1);
}
const templateFlag = argv.find((arg) => arg === '--template' || arg.startsWith('--template='));
const templateName = templateFlag === '--template' ? valueAfter(argv, '--template') : templateFlag?.slice('--template='.length);
if (templateFlag && templateName !== 'react-remotion') {
  const entry = Object.entries(spatialTemplates).find(([key, template]) => key === templateName || template.name === templateName)?.[0];
  console.error(entry
    ? `create.template_invalid: ${templateName} is a spatial starter; use --spatial-entry ${entry}`
    : `create.template_invalid: the only template is react-remotion (the default); for a spatial starter use --spatial-entry ${Object.keys(spatialTemplates).join('|')}`);
  process.exit(1);
}
const motionTarget = valueAfter(argv, '--motion-target');
if (hasFlag(argv, '--motion-target') && (spatialEntry !== 'motion' || (motionTarget !== 'object' && motionTarget !== 'camera'))) {
  console.error('create.motion_target_invalid: choose object or camera with --spatial-entry motion');
  process.exit(1);
}
const audioMode = valueAfter(argv, '--audio-mode');
if (hasFlag(argv, '--audio-mode') && (spatialEntry !== 'audio' || (audioMode !== 'one_shot' && audioMode !== 'track'))) {
  console.error('create.audio_mode_invalid: choose one_shot or track with --spatial-entry audio');
  process.exit(1);
}
const targetDir = resolve(targetArg);
const isWorkspaceMode = hasFlag(argv, '--workspace');
if (!isWorkspaceMode && existsSync(targetDir) && readdirSync(targetDir).length > 0 && !hasFlag(argv, '--force')) {
  console.error(`create.target_not_empty: ${targetDir} is not empty`);
  process.exit(1);
}

const componentName = toKebabName(valueAfter(argv, '--name') ?? targetArg.split(/[\\/]/).filter(Boolean).at(-1) ?? 'promptframe-component');
const displayName = valueAfter(argv, '--display-name') ?? toTitle(componentName);
const description = valueAfter(argv, '--description') ?? `${displayName} PromptFrame component`;
const packageRoot = dirname(fileURLToPath(import.meta.url));
const templateDir = resolve(packageRoot, '../templates/react-remotion');
const overlayDir = spatialTemplate && resolve(packageRoot, '../templates', spatialTemplate.name);
const createPackageJson = readJsonObject(resolve(packageRoot, '../package.json'));
const createPackageVersion = typeof createPackageJson?.version === 'string' ? createPackageJson.version : '0.0.0';

if (isWorkspaceMode) {
  createWorkspace(targetDir, argv);
} else {
  scaffoldComponent(targetDir, {
    __COMPONENT_NAME__: componentName,
    __DISPLAY_NAME__: displayName,
    __DESCRIPTION__: description,
  });
  console.log(`Created PromptFrame component at ${targetDir}`);
  console.log(spatialEntry === 'world' ? 'Next: read README.md, then run node --import ./tools/ts.mjs tools/plan.mjs' : 'Next steps: npm install && npm run validate');
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (spatialEntry === 'world' && (major < 22 || (major === 22 && minor < 18))) {
    console.log(`Note: this is Node ${process.versions.node}, so run npm install before tools/plan.mjs. Node 22.18 or newer runs it without installing.`);
  }
}

function createWorkspace(root: string, argv: string[]): void {
  const workspaceRootName = toKebabName(valueAfter(argv, '--workspace-name') ?? basename(root));
  const workspaceComponentName = toKebabName(valueAfter(argv, '--component') ?? valueAfter(argv, '--name') ?? 'promptframe-component');
  const workspaceDisplayName = valueAfter(argv, '--display-name') ?? toTitle(workspaceComponentName);
  const workspaceDescription = valueAfter(argv, '--description') ?? `${workspaceDisplayName} PromptFrame component`;
  const componentId = valueAfter(argv, '--id') ?? `@marketplace/${workspaceComponentName}`;
  const componentPath = normalizeWorkspaceRelativePath(valueAfter(argv, '--component-path') ?? `components/${workspaceComponentName}`);
  const componentDir = join(root, componentPath);
  const force = hasFlag(argv, '--force');

  assertWorkspaceAppendAllowed(root, {
    componentId,
    componentPath,
    componentDir,
    force,
  });
  scaffoldComponent(componentDir, {
    __COMPONENT_NAME__: workspaceComponentName,
    __DISPLAY_NAME__: workspaceDisplayName,
    __DESCRIPTION__: workspaceDescription,
  }, {skipEntries: new Set(['.github'])});
  writeWorkspaceRootFiles(root, {
    workspaceRootName,
    componentId,
    componentPath,
  });
  writeComponentManifestId(componentDir, componentId);

  console.log(`Created PromptFrame component workspace at ${root}`);
  console.log(`Component: ${componentId} -> ${componentPath}`);
  console.log('Next steps: pnpm install && pnpm run check');
}

function scaffoldComponent(componentDir: string, replacements: Record<string, string>, options?: {skipEntries?: Set<string>}) {
  copyTemplate(templateDir, componentDir, replacements, options);
  if (overlayDir && spatialTemplate) {
    const entryFile = motionTarget === 'camera' ? 'camera-entry.json' : 'spatial-entry.json';
    const entry = spatialComponentEntrySchema.parse({
      ...readJsonObject(join(overlayDir, entryFile)),
      ...(spatialEntry === 'audio' && audioMode === 'track' ? {mode: 'track', maxDurationSeconds: 30} : {}),
    });
    copyTemplate(overlayDir, componentDir, {
      ...replacements,
      __AUDIO_IMPLEMENTATION__: audioMode === 'track' ? 'createNoiseTrack' : 'createSnap',
    }, {skipEntries: new Set(['spatial-entry.json', 'camera-entry.json'])});
    const manifestPath = join(componentDir, 'manifest.json');
    const manifest = readJsonObject(manifestPath)!;
    manifest.layer = spatialTemplate.layer;
    manifest.category = spatialTemplate.category;
    manifest.componentType = spatialTemplate.componentType;
    manifest.capabilityHints = [motionTarget === 'camera' ? 'camera orbit around a named target' : spatialTemplate.hint];
    manifest.spatialEntry = entry;
    if (spatialEntry === 'world') {
      manifest.designedDurationRange = {min: 60, max: 1800};
      (manifest.layout as Record<string, unknown>).supportedAspectRatios = ['16:9'];
    }
    if (entry.kind === 'audio' && entry.mode === 'track') {
      const previewPath = join(componentDir, 'src/preview-props.json');
      const preview = readJsonObject(previewPath)!;
      preview.events = [
        {eventId: 'fold-start', kind: 'contact', timeSeconds: 0.35},
        {eventId: 'fold-end', kind: 'contact', timeSeconds: 1.25},
      ];
      writeFileSync(previewPath, `${JSON.stringify(preview, null, 2)}\n`, 'utf8');
    }
    if (entry.kind === 'scene_object') {
      const packageJsonPath = join(componentDir, 'package.json');
      const packageJson = readJsonObject(packageJsonPath)!;
      const threeVersion = '0.184.0';
      packageJson.dependencies = {...packageJson.dependencies as object, three: threeVersion};
      packageJson.devDependencies = {...packageJson.devDependencies as object, '@types/three': '0.184.1'};
      manifest.dependencies = {three: threeVersion};
      // The starter's own tools keep the timetable, the soundtrack and the spec in dist/, so a build only replaces what it makes itself.
      if (spatialEntry === 'world') (packageJson.scripts as Record<string, string>).build += ' --emptyOutDir=false';
      writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, 'utf8');
    }
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }
  writeScaffoldMetadata(templateDir, componentDir, {
    createdByVersion: createPackageVersion,
    templateName: spatialTemplate?.name ?? 'react-remotion',
  }, overlayDir);
}

function writeWorkspaceRootFiles(root: string, options: {
  workspaceRootName: string;
  componentId: string;
  componentPath: string;
}): void {
  mkdirSync(root, { recursive: true });
  writeMergedRootPackage(root, options);
  writeMergedPnpmWorkspace(root, options.componentPath);
  writeMergedPromptFrameWorkspace(root, options);
}

function assertWorkspaceAppendAllowed(root: string, input: {
  componentId: string;
  componentPath: string;
  componentDir: string;
  force: boolean;
}): void {
  if (existsSync(input.componentDir) && readdirSync(input.componentDir).length > 0 && !input.force) {
    console.error(`create.workspace_component_target_not_empty: ${input.componentDir} is not empty`);
    process.exit(1);
  }

  const workspacePath = join(root, 'promptframe-workspace.json');
  const workspace = readJsonObject(workspacePath);
  const components = readWorkspaceComponents(workspace);
  const duplicateId = components.find((component) => component.id === input.componentId && component.path !== input.componentPath);
  if (duplicateId) {
    console.error(`create.workspace_component_duplicate_id: ${input.componentId} is already registered at ${duplicateId.path}`);
    process.exit(1);
  }
  const duplicatePath = components.find((component) => component.path === input.componentPath && component.id !== input.componentId);
  if (duplicatePath) {
    console.error(`create.workspace_component_duplicate_path: ${input.componentPath} is already registered as ${duplicatePath.id}`);
    process.exit(1);
  }
}

function writeMergedRootPackage(root: string, options: {
  workspaceRootName: string;
  componentId: string;
}): void {
  const packagePath = join(root, 'package.json');
  const existing = readJsonObject(packagePath);
  const existingScripts = isObjectRecord(existing?.scripts) ? existing.scripts : {};
  const existingDevDependencies = isObjectRecord(existing?.devDependencies) ? existing.devDependencies : {};
  const rootPackage = {
    ...existing,
    name: typeof existing?.name === 'string' ? existing.name : options.workspaceRootName,
    version: typeof existing?.version === 'string' ? existing.version : '0.0.0',
    private: typeof existing?.private === 'boolean' ? existing.private : true,
    type: typeof existing?.type === 'string' ? existing.type : 'module',
    packageManager: typeof existing?.packageManager === 'string' ? existing.packageManager : 'pnpm@10.0.0',
    scripts: {
      check: `promptframe workspace validate . && promptframe check . --workspace-component ${options.componentId}`,
      upload: `promptframe upload . --workspace-component ${options.componentId}`,
      'setup-ci': 'promptframe setup-ci . --provider github --workspace',
      ...existingScripts,
    },
    devDependencies: {
      '@promptframe/cli': '^0.1.92',
      ...existingDevDependencies,
    },
  };
  writeFileSync(packagePath, `${JSON.stringify(rootPackage, null, 2)}\n`, 'utf8');
}

function writeMergedPnpmWorkspace(root: string, componentPath: string): void {
  const workspacePath = join(root, 'pnpm-workspace.yaml');
  const requiredGlobs = [workspaceGlobForPath(componentPath), 'packages/*'];
  if (!existsSync(workspacePath)) {
    writeFileSync(workspacePath, [
      'packages:',
      ...requiredGlobs.map((glob) => `  - ${JSON.stringify(glob)}`),
      '',
    ].join('\n'), 'utf8');
    return;
  }

  let text = readFileSync(workspacePath, 'utf8');
  for (const glob of requiredGlobs) {
    if (pnpmWorkspaceContainsGlob(text, glob)) continue;
    text = `${text.replace(/\s*$/, '\n')}  - ${JSON.stringify(glob)}\n`;
  }
  writeFileSync(workspacePath, text, 'utf8');
}

function writeMergedPromptFrameWorkspace(root: string, options: {
  componentId: string;
  componentPath: string;
}): void {
  const workspacePath = join(root, 'promptframe-workspace.json');
  const current = readJsonObject(workspacePath) ?? {};
  const components = readWorkspaceComponents(current);
  const hasSameComponent = components.some((component) => component.id === options.componentId && component.path === options.componentPath);
  const nextComponents = hasSameComponent
    ? components
    : [...components, { id: options.componentId, path: options.componentPath }];
  writeFileSync(workspacePath, `${JSON.stringify({
    ...current,
    schemaVersion: typeof current.schemaVersion === 'string' ? current.schemaVersion : 'promptframe-workspace.v0.1.0',
    components: nextComponents,
  }, null, 2)}\n`, 'utf8');
}

function readWorkspaceComponents(input: Record<string, unknown> | null): Array<{ id: string; path: string }> {
  if (!Array.isArray(input?.components)) return [];
  return input.components.flatMap((component) => {
    if (!isObjectRecord(component)) return [];
    return typeof component.id === 'string' && typeof component.path === 'string'
      ? [{ id: component.id, path: component.path }]
      : [];
  });
}

function pnpmWorkspaceContainsGlob(text: string, glob: string): boolean {
  return text.split(/\r?\n/).some((line) => {
    const match = line.match(/^\s*-\s*["']?([^"']+)["']?\s*$/);
    return match?.[1] === glob;
  });
}

function readJsonObject(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return null;
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    return isObjectRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function writeComponentManifestId(componentDir: string, componentId: string): void {
  const manifestPath = join(componentDir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  manifest.id = componentId;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

function writeScaffoldMetadata(templateDir: string, componentDir: string, input: {
  createdByVersion: string;
  templateName: string;
}, overlayDir?: string): void {
  const metadataDir = join(componentDir, '.promptframe');
  mkdirSync(metadataDir, { recursive: true });
  writeFileSync(join(metadataDir, 'scaffold.json'), `${JSON.stringify({
    schemaVersion: 'promptframe.scaffold.v0.1.0',
    createdByPackage: 'create-promptframe-component',
    createdByVersion: input.createdByVersion,
    templateName: input.templateName,
    templateDigest: hashTemplateDirectory(templateDir, overlayDir),
    createdAt: new Date().toISOString(),
  }, null, 2)}\n`, 'utf8');
}

function hashTemplateDirectory(root: string, overlayDir?: string): string {
  const roots = new Map(listTemplateFiles(root).map(relativePath => [relativePath, root]));
  if (overlayDir) {
    for (const relativePath of listTemplateFiles(overlayDir)) roots.set(relativePath, overlayDir);
  }
  const entries = [...roots].map(([relativePath, sourceRoot]) => ({
    path: relativePath,
    sha256: createHash('sha256').update(readFileSync(join(sourceRoot, relativePath))).digest('hex'),
  }));
  entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  return `sha256:${createHash('sha256').update(canonicalizePromptFramePolicy(entries)).digest('hex')}`;
}

function listTemplateFiles(root: string, prefix = ''): string[] {
  const output: string[] = [];
  for (const entry of readdirSync(join(root, prefix)).sort((a, b) => a.localeCompare(b))) {
    const relativePath = prefix ? `${prefix}/${entry}` : entry;
    const stat = statSync(join(root, relativePath));
    if (stat.isDirectory()) {
      output.push(...listTemplateFiles(root, relativePath));
      continue;
    }
    if (stat.isFile()) output.push(relativePath);
  }
  return output;
}

function workspaceGlobForPath(componentPath: string): string {
  const parts = componentPath.split('/');
  return parts.length === 2 ? `${parts[0]}/*` : componentPath;
}

function normalizeWorkspaceRelativePath(value: string): string {
  const normalized = value
    .replaceAll('\\', '/')
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '');
  if (
    !normalized
    || normalized.startsWith('/')
    || /^[A-Za-z]:\//.test(normalized)
    || normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    console.error(`create.workspace_component_path_invalid: ${value}`);
    process.exit(1);
  }
  return normalized;
}

function copyTemplate(
  from: string,
  to: string,
  replacements: Record<string, string>,
  options: { skipEntries?: Set<string> } = {},
): void {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    if (options.skipEntries?.has(entry)) continue;
    const src = join(from, entry);
    const dest = join(to, entry);
    const stat = statSync(src);
    if (stat.isDirectory()) {
      copyTemplate(src, dest, replacements, options);
      continue;
    }
    if (isTextFile(src)) {
      let text = readFileSync(src, 'utf8');
      for (const [key, value] of Object.entries(replacements)) text = text.replaceAll(key, value);
      writeFileSync(dest, text);
    } else {
      copyFileSync(src, dest);
    }
  }
}

function isTextFile(path: string): boolean {
  return /\.(json|md|js|ts|tsx|yml|yaml|css|html)$/.test(path);
}

function valueAfter(argv: string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  return argv[index + 1];
}

function hasFlag(argv: string[], flag: string): boolean {
  return argv.includes(flag);
}

function toKebabName(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63) || 'promptframe-component';
}

function toTitle(value: string): string {
  return value.split('-').filter(Boolean).map((part) => part[0]?.toUpperCase() + part.slice(1)).join(' ');
}
