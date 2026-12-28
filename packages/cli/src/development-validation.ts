import { spawn } from 'node:child_process';
import { mkdir,writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DevelopmentContents } from './development-revisions.js';
import {createDevelopmentTemporary,type DevelopmentTemporaryRoot} from './development-temporary.js';

export interface DevelopmentValidationReceipt {
  readonly sourceRevision: string;
  readonly securityPolicyVersion: string;
  readonly securityPolicyDigest: string;
  readonly securityEvaluatorMode: 'ast';
  readonly checkedRuleIds: readonly string[];
}

export class DevelopmentValidationError extends Error {
  constructor(readonly code: string, readonly diagnosticCode?: string, readonly detail?: string) {
    super(code); this.name = 'DevelopmentValidationError';
  }
}

/** The ordinary CLI validates a private materialization of the capture. It
 * never reopens the live workspace, runs package scripts, or grants a platform
 * admission. The caller must still build these bytes, recapture and publish. */
export async function validateDevelopmentContents(
  contents: DevelopmentContents,
  options: { temporaryParent?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<DevelopmentValidationReceipt> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new DevelopmentValidationError('development.validation.invalid_timeout');
  }
  options.signal?.throwIfAborted();
  const files = contents.readFiles();
  for (const file of files) {
    if (file.path.split('/').some(part => ['node_modules', 'dist', '.git', '.component-packages', '.promptframe'].includes(part))) {
      throw new DevelopmentValidationError('development.validation.excluded_input');
    }
  }
  const temporary=await createDevelopmentTemporary('check',options.temporaryParent),directory=temporary.directory;
  let hadFailure = false;
  try {
    for (const file of files) {
      options.signal?.throwIfAborted();
      const path = join(directory, ...file.path.split('/'));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.bytes, { flag: 'wx', mode: 0o400 });
    }
    const result = await runCapturedValidation(directory, timeoutMs, options.signal,temporary);
    const output = JSON.parse(result) as Record<string, unknown>;
    if (output.command !== 'validate' || output.securityEvaluatorMode !== 'ast'
      || typeof output.securityPolicyVersion !== 'string' || typeof output.securityPolicyDigest !== 'string'
      || !Array.isArray(output.checkedRuleIds) || !output.checkedRuleIds.every(rule => typeof rule === 'string')) {
      throw new DevelopmentValidationError('development.validation.invalid_receipt');
    }
    return Object.freeze({ sourceRevision: contents.revision,
      securityPolicyVersion: output.securityPolicyVersion, securityPolicyDigest: output.securityPolicyDigest,
      securityEvaluatorMode: 'ast', checkedRuleIds: Object.freeze([...output.checkedRuleIds]) });
  } catch (error) {
    hadFailure = true; throw error;
  } finally {
    // runCapturedValidation waits for actual child close, also after abort or
    // timeout. Its reader cannot outlive this private input directory.
    try { temporary.release(); }
    catch (error) {
      if (!hadFailure) throw error;
      process.stderr.write(JSON.stringify({ code: 'development.validation.cleanup_failed', directory }) + '\n');
    }
  }
}

function runCapturedValidation(directory: string, timeoutMs: number, signal?: AbortSignal,temporary?:DevelopmentTemporaryRoot): Promise<string> {
  signal?.throwIfAborted();
  temporary?.beforeSpawn();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./index.js', import.meta.url)), 'validate', directory, '--json'], {
      cwd: directory, stdio: ['ignore', 'pipe', 'pipe'],
      detached:Boolean(temporary&&process.platform==='linux'),
      // Validation is local. Neither endpoint/auth configuration nor arbitrary
      // Node preload options from the host belong in this subprocess.
      env: { NO_COLOR: '1', ...(process.platform === 'win32' && process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
    });
    let firstError: unknown, failed = false, total = 0,spawnError=false;
    const stdout: Buffer[] = [], stderr: Buffer[] = [];
    const fail = (error: unknown) => {
      if (!failed) { failed = true; firstError = error; }
      child.kill('SIGKILL');
    };
    const receive = (target: Buffer[], chunk: Buffer) => {
      total += chunk.length;
      if (total > 512 * 1024) return fail(new DevelopmentValidationError('development.validation.output_limit'));
      target.push(chunk);
    };
    child.stdout.on('data', chunk => receive(stdout, chunk));
    child.stderr.on('data', chunk => receive(stderr, chunk));
    const abort = () => fail(signal!.reason);
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(() => fail(new DevelopmentValidationError('development.validation.timeout', undefined,
      `The component check did not finish in ${timeoutMs / 1000} seconds.`)), timeoutMs);
    child.once('error', error => {spawnError=true; if (!failed) { failed = true; firstError = error; } });
    child.once('close', (code, exitSignal) => {
      clearTimeout(timeout); signal?.removeEventListener('abort', abort);
      try{temporary?.joined({notStarted:spawnError&&child.pid===undefined});}catch(error){if(!failed){failed=true;firstError=error;}}
      if (failed) return reject(firstError);
      if (code === 0) return resolve(Buffer.concat(stdout).toString('utf8'));
      let diagnosticCode: string | undefined, detail: string | undefined;
      try {
        const output = JSON.parse(Buffer.concat(stderr).toString('utf8')) as { diagnostic?: { code?: unknown; message?: unknown; repairHint?: unknown } };
        const { code: candidate, message, repairHint } = output.diagnostic ?? {};
        if (typeof candidate === 'string' && /^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/u.test(candidate) && candidate.length <= 256) diagnosticCode = candidate;
        // The check ran on a private copy: name the component's own file, not where the copy was.
        detail = [message, repairHint].filter(text => typeof text === 'string').join(' ').replaceAll(directory + sep, '') || undefined;
      } catch {
        // Unstructured child output is not a diagnostic contract; how the check ended still is worth saying.
        detail = `The component check stopped without a report (${exitSignal ?? `exit code ${code}`}).`;
      }
      reject(new DevelopmentValidationError('development.validation.rejected', diagnosticCode, detail));
    });
    try{temporary?.spawned(child.pid);}catch(error){fail(error);}
    if (signal?.aborted) abort();
  });
}
