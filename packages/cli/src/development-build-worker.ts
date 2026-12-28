import { createRequire } from 'node:module';
import nodePath, { posix } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import ts from 'typescript';
import { build, version, type Plugin } from 'vite';
import { DevelopmentContents, DevelopmentContentsError } from './development-revisions.js';
import { compileDevelopmentCssModule } from './development-css.js';
import {componentSourceEntryPath,componentSourceLocalName} from '@promptframe/contracts/source-layout';
import {componentSourceRequestCandidates,validateComponentSourceLayoutFiles} from '@promptframe/contracts/source-layout-evaluator';
import {evaluatePromptFrameSchemaSource} from '@promptframe/contracts/schema-evaluator';
import {programEntryV2} from '@promptframe/contracts';

const prefix = '\0promptframe-captured:';
const entryPrefix = '\0promptframe-entry:';
const cssPrefix = '\0promptframe-css:';
const externals = new Set(['react', 'react/jsx-runtime', 'react/jsx-dev-runtime',
  'react-dom', 'react-dom/client', 'remotion', 'zod', '@promptframe/component-kit', '@promptframe/contracts',
  '@promptframe/component-kit/layout',
  '@promptframe/component-kit/standard',
  '@promptframe/component-kit/style', '@promptframe/component-kit/timing',
  '@promptframe/component-kit/preview', '@promptframe/component-kit/model-react',
  '@remotion/noise', '@remotion/shapes', 'three',
  'three/addons/loaders/GLTFLoader.js', 'three/addons/loaders/HDRLoader.js', 'three/addons/environments/RoomEnvironment.js']);
/* The preview page shares only the add-ons listed in `externals`. Every other three add-on is bundled into the
 * component from the same three version the platform uses, as the platform's own build does; three itself stays
 * the shared copy. */
const threeAddon = /^three\/(?:addons|examples\/jsm)\//u;
const requireHere = createRequire(import.meta.url);
const addonRoot = nodePath.resolve(requireHere.resolve('three/addons/loaders/GLTFLoader.js'), '../..') + nodePath.sep;
let diagnosticCode = 'development.build.failed';
let diagnosticDependency: string | undefined, diagnosticDetail: string | undefined;
function fail(code: string, detail?: string): never { diagnosticCode = code; diagnosticDetail = detail; throw new Error(code); }
/** The compiler's first message as "file:line:column: reason", without the source drawing around it, our own module
 * ids or a path on this computer. */
function compilerMessage(error: unknown): string | undefined {
  const first = (error as { errors?: { message?: string; loc?: { file?: string; line: number; column: number } }[] } | null)?.errors?.[0];
  if (!first?.message) return undefined;
  const plain = (text: string) => stripVTControlCharacters(text).replaceAll(/(?:\\0|\0)promptframe-(?:captured|css|entry):/gu, '')
    .replaceAll(addonRoot, 'three/addons/').replaceAll(process.cwd() + nodePath.sep, '');
  const place = first.loc?.file ? `${plain(first.loc.file)}:${first.loc.line}:${first.loc.column + 1}: ` : '';
  return place + plain(first.message).split('\n', 1)[0]!.replace(/^\[\w+\] Error:\s*/u, '');
}
function unsupported(id: string): never {
  // Only a package-like name is repeated back; never a local path or an address.
  if (/^(?![./])[\w@./-]{1,200}$/u.test(id)) diagnosticDependency = id;
  return fail('development.build.unsupported_dependency');
}

async function main() {
  let total = 0;
  const input: Buffer[] = [];
  for await (const chunk of process.stdin) {
    total += chunk.length;
    if (total > 24 * 1024 * 1024) fail('development.build.input_limit');
    input.push(chunk);
  }
  const request = JSON.parse(Buffer.concat(input).toString('utf8')) as {
    sourceRevision: string; files: Array<{ path: string; base64: string }>;
  };
  if (version !== '8.0.10') fail('development.build.input_mismatch');
  const { sourceRevision } = request;
  const captured = request.files.map(file => ({ path: file.path, bytes: Buffer.from(file.base64, 'base64') }));
  const files = new Map(captured.map(file => [file.path, file.bytes]));
  const layout=validateComponentSourceLayoutFiles(captured);
  const manifestBytes = files.get(componentSourceEntryPath(layout,'manifest.json'));
  if (!manifestBytes) fail('development.build.manifest_missing');
  const manifest = JSON.parse(Buffer.from(manifestBytes).toString('utf8')) as {
    entry: { sourcePath: string; componentExport?: string; propsSchemaPath: string };
    spatialEntry?: unknown;
  };
  const entries = { component: componentSourceEntryPath(layout,manifest.entry.sourcePath),
    schema: componentSourceEntryPath(layout,manifest.entry.propsSchemaPath), index: componentSourceEntryPath(layout,'src/index.ts') };
  const cssPlaceholder = `__PROMPTFRAME_CAPTURED_CSS_${sourceRevision}__`;
  const styles = new Map<string, string>();
  // Normalize the manifest's real component export and both supported schema
  // spellings to the Player's existing three-entry identity contract. Original
  // index exports remain available; no second manifest authority is created.
  const generated = new Map([
    ['component', `import * as Source from ${JSON.stringify(prefix + entries.component)};
      import { Fragment, createElement } from 'react';
      const Component = Source[${JSON.stringify(manifest.entry.componentExport ?? 'default')}];
      export default function CapturedComponent(props) {
        return createElement(Fragment, null, createElement('style', null, ${JSON.stringify(cssPlaceholder)}), createElement(Component, props));
      }`],
    ['schema', `import * as Source from ${JSON.stringify(prefix + entries.schema)};
      export * from ${JSON.stringify(prefix + entries.schema)};
      export const PropsSchema = Source.PropsSchema ?? Source.propsSchema;`],
    ['index', `export * from ${JSON.stringify(prefix + entries.index)};
      export { default } from ${JSON.stringify(entryPrefix + 'component')};
      export { PropsSchema } from ${JSON.stringify(entryPrefix + 'schema')};`],
  ]);
  const spatial = programEntryV2.safeParse(manifest.spatialEntry);
  const spatialExports = spatial.success ? [spatial.data.exportName,
    ...(spatial.data.lookPass ? [spatial.data.lookPass.exportName] : [])] : [];
  if (spatialExports.length) {
    // Use the same declared source and exports as the admitted server build.
    generated.set('spatial', `export {${spatialExports.join(', ')}} from ${JSON.stringify(prefix + entries.component)};`);
  }
  const importedRuntimes = new Set<string>();
  const source = (path: string) => {
    const bytes = files.get(path);
    if (!bytes) fail('development.build.uncaptured_import');
    if (!/\.(?:[cm]?[jt]sx?|json)$/u.test(path) && !path.endsWith('.module.css')) fail('development.build.unsupported_source_type',
      `${path} cannot be imported. Source can import code, JSON and .module.css; keep pictures, sound and models in public/ and read them with staticFile().`);
    const text = Buffer.from(bytes).toString('utf8');
    if (!path.endsWith('.json') && !path.endsWith('.module.css')) {
      const parsed = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node): void => {
        // These Vite features would discover files outside the closed import
        // graph. They need an explicit captured-resource contract first.
        if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
          fail('development.build.import_meta_unsupported', `${path} uses import.meta, which the local preview does not support.`);
        }
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
          && (node.arguments.length !== 1 || !(ts.isStringLiteral(node.arguments[0]!) || ts.isNoSubstitutionTemplateLiteral(node.arguments[0]!)))) {
          fail('development.build.dynamic_import_unsupported', `${path} computes the address of an import(). Write it as a plain string.`);
        }
        ts.forEachChild(node, visit);
      };
      visit(parsed);
    }
    return text;
  };
  const plugin: Plugin = {
    name: 'promptframe-captured-sources', enforce: 'pre',
    resolveId(id, importer) {
      if (id.startsWith(entryPrefix)) {
        if (importer && !importer.startsWith(entryPrefix)) return fail('development.build.uncaptured_import');
        if (!generated.has(id.slice(entryPrefix.length))) return fail('development.build.uncaptured_import');
        return id;
      }
      if (id.startsWith(prefix)) {
        if (!importer?.startsWith(entryPrefix)) return fail('development.build.uncaptured_import');
        source(id.slice(prefix.length)); return id;
      }
      const fromAddon = Boolean(importer?.startsWith(addonRoot));
      if (!fromAddon && !importer?.startsWith(prefix) && !importer?.startsWith(entryPrefix)) return fail('development.build.uncaptured_import');
      if (threeAddon.test(id) && (fromAddon || importer!.startsWith(prefix))) {
        const name = id.replace('three/examples/jsm/', 'three/addons/');
        if (externals.has(name)) { importedRuntimes.add(name); return { id: name, external: true }; }
        let file: string;
        try { file = requireHere.resolve(name); } catch { return unsupported(id); }
        return file.startsWith(addonRoot) ? file : unsupported(id);
      }
      if (fromAddon) {
        if (id === 'three') { importedRuntimes.add(id); return { id, external: true }; }
        if (!id.startsWith('.')) return unsupported(id);
        const file = nodePath.resolve(importer!, '..', id);
        return file.startsWith(addonRoot) ? file : fail('development.build.uncaptured_import');
      }
      if (externals.has(id)) { importedRuntimes.add(id); return { id, external: true }; }
      if (!importer?.startsWith(prefix)) return fail('development.build.uncaptured_import');
      if (!id.startsWith('.') || /[\\?#\0]/u.test(id)) return unsupported(id);
      const path = posix.normalize(posix.join(posix.dirname(importer.slice(prefix.length)), id));
      const missing = `${importer.slice(prefix.length)} imports "${id}", and the component has no such file.`;
      if (path === '..' || path.startsWith('../') || posix.isAbsolute(path)) return fail('development.build.uncaptured_import', missing);
      const resolved = componentSourceRequestCandidates(importer.slice(prefix.length),id)
        .find(candidate => files.has(candidate));
      if (!resolved) return fail('development.build.uncaptured_import', missing);
      source(resolved);
      // This loader already compiled the CSS Module to JS. A JS virtual ID
      // keeps Vite's later CSS plugin from parsing that mapping as a stylesheet.
      return resolved.endsWith('.module.css') ? cssPrefix + resolved + '.mjs' : prefix + resolved;
    },
    async load(id) {
      if (id.startsWith(entryPrefix)) return generated.get(id.slice(entryPrefix.length))!;
      if (id.startsWith(addonRoot)) return null;
      if (!id.startsWith(prefix) && !id.startsWith(cssPrefix)) return fail('development.build.uncaptured_import');
      const path = id.startsWith(cssPrefix) ? id.slice(cssPrefix.length, -4) : id.slice(prefix.length), text = source(path);
      if (path.endsWith('.module.css')) {
        let compiled;
        try { compiled = await compileDevelopmentCssModule({ path, text, sourceRevision }); }
        catch { return fail('development.build.unsupported_css', `${path} has a style the local preview does not support. `
          + 'Use plain class selectors, without url(), @keyframes, animation or transition.'); }
        styles.set(path, compiled.css);
        return `export default ${JSON.stringify(compiled.classes)};`;
      }
      return text;
    },
  };
  const compile = async (names: string[], standalone = false) => {
    const entry = Object.fromEntries(names.map(key => [key, entryPrefix + key]));
    const result = await build({ root: process.cwd(), configFile: false, envFile: false,
      mode: 'development', publicDir: false, logLevel: 'silent', plugins: [plugin],
      css: { postcss: { plugins: [] } }, resolve: { tsconfigPaths: false },
      oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
      build: { write: false, target: 'es2022', minify: false, sourcemap: false, modulePreload: false,
        lib: { entry, formats: ['es'] },
        rolldownOptions: { input: entry, output: { entryFileNames: '[name].mjs', chunkFileNames: 'chunks/[name]-[hash].mjs',
          assetFileNames: 'assets/[name]-[hash][extname]', ...(standalone && {codeSplitting: false}) } },
      },
    });
    const built = Array.isArray(result) && result.length === 1 ? result[0] : result;
    if (!built || !('output' in built)) fail('development.build.invalid_output');
    return built.output;
  };
  const built = await compile(Object.keys(entries));
  const css = [...styles].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([, text]) => text).join('\n');
  let replacements = 0;
  const output = built.map(file => {
    if (file.type !== 'chunk') return { path: file.fileName, bytes: Buffer.from(file.source) };
    const code = file.code.replaceAll(JSON.stringify(cssPlaceholder), () => { replacements++; return JSON.stringify(css); });
    return { path: file.fileName, bytes: Buffer.from(code) };
  });
  if (replacements !== 1) fail('development.build.invalid_output');
  if (spatial.success) {
    // The isolated spatial worker owns its own module graph and Blob URLs.
    const [program, ...other] = await compile(['spatial'], true);
    if (program?.type !== 'chunk' || program.fileName !== 'spatial.mjs' || other.length
      || !spatialExports.every(name => program.exports.includes(name))) fail('development.build.spatial_output_invalid');
    output.push({path: program.fileName, bytes: Buffer.from(program.code)});
  }
  output.push({ path: 'manifest.json', bytes: Buffer.from(manifestBytes) });
  const schemaFacts=evaluatePromptFrameSchemaSource(source(entries.schema));
  const slots=schemaFacts.status==='resolved'?Object.entries(schemaFacts.properties)
    .filter(([,value])=>value.promptFrameResource?.kinds.includes('model'))
    .map(([propKey,value])=>({propKey,slot:value.promptFrameResource})):[];
  output.push({path:'preview-resource-slots.json',bytes:Buffer.from(JSON.stringify({contractVersion:'promptframe-local-model-slots/v1',slots}))});
  for (const [path, bytes] of files) {
    const local=componentSourceLocalName(layout,path);
    if (local === 'src/preview-props.json') output.push({ path: 'preview.json', bytes: Buffer.from(bytes) });
  }
  const artifacts = new DevelopmentContents(output, { maximumFiles: 512, maximumBytes: 8 * 1024 * 1024 });
  process.stdout.write(JSON.stringify({ sourceRevision, builder: `vite/${version}/captured-v1`,
    entries: Object.fromEntries(Object.keys(entries).map(key => [key, `${key}.mjs`])),
    runtimeImports: [...importedRuntimes].sort(),
    files: artifacts.readFiles().map(file => ({ path: file.path, base64: Buffer.from(file.bytes).toString('base64') })),
  }));
}

try { await main(); }
catch (error) {
  if (error instanceof DevelopmentContentsError) { diagnosticCode = error.message; diagnosticDetail = error.detail; }
  // A line of its own: the bundler may already have printed notices here.
  process.stderr.write('\n' + JSON.stringify({ code: diagnosticCode, dependency: diagnosticDependency,
    detail: diagnosticDetail ?? compilerMessage(error) }));
  process.exitCode = 1;
}
