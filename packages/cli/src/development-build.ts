import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PROMPTFRAME_PUBLIC_RESOURCE_LIMITS } from '@promptframe/contracts';
import { componentSourceLocalName, readComponentSourceLayout } from '@promptframe/contracts/source-layout';
import { DevelopmentContents } from './development-revisions.js';
import { DevelopmentProcessError, runDevelopmentProcess } from './development-process.js';
import {createDevelopmentTemporary} from './development-temporary.js';

/** Compiled code, and the largest output every version of the preview page accepts in one response. */
const singleResponseBytes = 8 * 1024 * 1024;
const outputLimits = Object.freeze({ maximumFiles: 512,
  maximumBytes: singleResponseBytes + PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxTotalBytes });
export interface DevelopmentBuildReceipt {
  readonly sourceRevision: string;
  readonly builder: string;
  readonly artifacts: DevelopmentContents;
  readonly entries: Readonly<{ component: string; schema: string; index: string }>;
  /** Only explicitly shared host runtimes are external, never arbitrary npm imports. */
  readonly runtimeImports: readonly string[];
  /** Files from public/ that the preview page reads one by one, because the output is too large for one response. */
  readonly separateFiles: readonly Readonly<{ path: string; sizeBytes: number; sha256: string }>[];
}

/** Compile the capture through a fixed Vite config and a closed virtual source
 * graph. No workspace files, child vite.config, scripts or node_modules are
 * resolved by the build. A build receipt alone does not assert a safety check. */
export async function buildDevelopmentContents(
  contents: DevelopmentContents,
  options: { temporaryParent?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<DevelopmentBuildReceipt> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new DevelopmentProcessError('development.build.invalid_timeout');
  }
  options.signal?.throwIfAborted();
  const files = contents.readFiles(), layout = readComponentSourceLayout(files);
  // Pictures, sound and models go from the capture straight into the output. The compiler is told their names, so
  // an import of one still gets its own message, but it never needs the bytes. JSON is the one type source can import.
  // Sound and pictures kept elsewhere, such as a mix in progress or reference stills, cannot be imported either and stay
  // out of the budget.
  const publicPath = (path: string) => /^public\/(.+)$/u.exec(componentSourceLocalName(layout, path) ?? '')?.[1];
  const compiled = new DevelopmentContents(files.map(file => (publicPath(file.path) && !file.path.endsWith('.json'))
    || /\.(?:wav|flac|mp3|ogg|m4a|aac|aiff?|png|jpe?g|webp|gif|avif|svg)$/iu.test(file.path)
    ? { path: file.path, bytes: new Uint8Array() } : file), { maximumFiles: 2048, maximumBytes: 16 * 1024 * 1024 });
  const input = JSON.stringify({ sourceRevision: contents.revision,
    files: compiled.readFiles().map(file => ({ path: file.path, base64: Buffer.from(file.bytes).toString('base64') })) });
  const temporary=await createDevelopmentTemporary('build',options.temporaryParent),directory=temporary.directory;
  let hadFailure = false;
  try {
    const raw = await runDevelopmentProcess({
      worker: fileURLToPath(new URL('./development-build-worker.js', import.meta.url)),
      cwd: directory, input, timeoutMs, maximumOutputBytes: 20 * 1024 * 1024, signal: options.signal,temporary,
    });
    const result = JSON.parse(raw) as {
      sourceRevision: string; builder: string; files: Array<{ path: string; base64: string }>;
      entries: { component: string; schema: string; index: string }; runtimeImports: string[];
    };
    if (result.sourceRevision !== contents.revision || result.builder !== 'vite/8.0.10/captured-v1'
      || !Array.isArray(result.files) || !Array.isArray(result.runtimeImports)
      || !result.runtimeImports.every(id => typeof id === 'string') || !result.entries) {
      throw new DevelopmentProcessError('development.build.invalid_receipt');
    }
    const paths = new Set(result.files.map(file => file.path));
    if (!['component', 'schema', 'index'].every(key => paths.has(result.entries[key as keyof typeof result.entries]))) {
      throw new DevelopmentProcessError('development.build.invalid_entries');
    }
    const resources = files.flatMap(file => {
      const name = publicPath(file.path);
      return name ? [{ path: 'resources/public/' + name, bytes: file.bytes }] : [];
    });
    const artifacts = new DevelopmentContents([...result.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.base64, 'base64'),
    })), ...resources], outputLimits);
    const separateFiles = artifacts.byteLength <= singleResponseBytes ? [] : resources.map(({ path, bytes }) =>
      Object.freeze({ path, sizeBytes: bytes.byteLength, sha256: 'sha256:' + createHash('sha256').update(bytes).digest('hex') }));
    return Object.freeze({ sourceRevision: contents.revision, builder: result.builder, artifacts,
      entries: Object.freeze({ ...result.entries }), runtimeImports: Object.freeze([...result.runtimeImports]),
      separateFiles: Object.freeze(separateFiles) });
  } catch (error) {
    hadFailure = true; throw error;
  } finally {
    // The worker has actually closed before returning/throwing above. A cleanup
    // failure must not replace the original abort/compiler cause.
    try { temporary.release(); }
    catch (error) {
      if (!hadFailure) throw error;
      // Keep the first failure and make any retained private directory
      // actionable to its local owner; never print source/error bodies.
      process.stderr.write(JSON.stringify({ code: 'development.build.cleanup_failed', directory }) + '\n');
    }
  }
}
