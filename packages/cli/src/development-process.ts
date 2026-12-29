import { spawn } from 'node:child_process';
import type {DevelopmentTemporaryRoot} from './development-temporary.js';

export class DevelopmentProcessError extends Error {
  constructor(readonly code: string, readonly diagnosticCode?: string, readonly dependency?: string, readonly detail?: string) {
    super(code); this.name = 'DevelopmentProcessError';
  }
}

function unsupportedDependencyHint(dependency: string): string {
  return `It imports "${dependency}", which the local preview cannot build. The local preview builds your own source, `
    + 'three (with three/addons/...) and the packages the platform shares. Copy the code you need into src/, '
    + 'or upload the component and look at the platform build.';
}

/** A bounded compiler/checker process, never a component execution sandbox. */
export function runDevelopmentProcess(options: {
  worker: string; cwd: string; input: string; timeoutMs: number;
  maximumOutputBytes: number; signal?: AbortSignal;temporary?:DevelopmentTemporaryRoot;
}): Promise<string> {
  options.signal?.throwIfAborted();
  options.temporary?.beforeSpawn();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [options.worker], {
      cwd: options.cwd, stdio: ['pipe', 'pipe', 'pipe'],
      detached:Boolean(options.temporary&&process.platform==='linux'),
      env: { NO_COLOR: '1', NODE_ENV: 'development',
        ...(process.platform === 'win32' && process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
    });
    let failed = false, firstError: unknown, total = 0,spawnError=false;
    const stdout: Buffer[] = [], stderr: Buffer[] = [];
    const fail = (error: unknown) => {
      if (!failed) { failed = true; firstError = error; }
      child.kill('SIGKILL');
    };
    const receive = (target: Buffer[], chunk: Buffer) => {
      total += chunk.length;
      if (total > options.maximumOutputBytes) return fail(new DevelopmentProcessError('development.build.output_limit'));
      target.push(chunk);
    };
    child.stdout.on('data', chunk => receive(stdout, chunk));
    child.stderr.on('data', chunk => receive(stderr, chunk));
    // A worker that stops before reading its input breaks this pipe. Its own exit says what happened.
    child.stdin.on('error', (error: NodeJS.ErrnoException) => { if (!failed && error.code !== 'EPIPE') fail(error); });
    child.once('error', error=>{spawnError=true;fail(error);});
    const abort = () => fail(options.signal!.reason);
    options.signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(() => fail(new DevelopmentProcessError('development.build.timeout', undefined, undefined,
      `The local preview build did not finish in ${options.timeoutMs / 1000} seconds.`)), options.timeoutMs);
    child.once('close', (code, exitSignal) => {
      clearTimeout(timeout); options.signal?.removeEventListener('abort', abort);
      try{options.temporary?.joined({notStarted:spawnError&&child.pid===undefined});}catch(error){if(!failed){failed=true;firstError=error;}}
      if (failed) return reject(firstError);
      if (code === 0) return resolve(Buffer.concat(stdout).toString('utf8'));
      let diagnosticCode: string | undefined, dependency: string | undefined, detail: string | undefined;
      try {
        // The worker's own report is the last line. The bundler may have printed notices before it.
        const parsed = JSON.parse(Buffer.concat(stderr).toString('utf8').trim().split('\n').at(-1)!) as
          { code?: unknown; dependency?: unknown; detail?: unknown };
        if (typeof parsed.dependency === 'string' && /^[\w@./-]{1,200}$/u.test(parsed.dependency)) dependency = parsed.dependency;
        if (typeof parsed.code === 'string' && /^development\.[a-z0-9_.]{1,180}$/u.test(parsed.code)) diagnosticCode = parsed.code;
        if (typeof parsed.detail === 'string') detail = parsed.detail;
      } catch {
        // Raw compiler paths/output are not public diagnostics.
        detail = `The local preview compiler stopped without a report (${exitSignal ?? `exit code ${code}`}).`;
      }
      reject(new DevelopmentProcessError('development.build.rejected', diagnosticCode, dependency,
        dependency ? unsupportedDependencyHint(dependency) : detail));
    });
    try{options.temporary?.spawned(child.pid);}catch(error){fail(error);}
    child.stdin.end(failed?undefined:options.input);
    if (options.signal?.aborted) abort();
  });
}
