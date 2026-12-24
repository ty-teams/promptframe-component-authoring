import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, relative } from 'node:path';
import { PROMPTFRAME_PUBLIC_STANDARD_POLICY } from '@promptframe/contracts';

export interface CliDiagnostic {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
}

export interface LocalPreviewReportSummary {
  path: string;
  source: string;
  caseCount: number;
  diagnostic: CliDiagnostic;
}

export type FailWithDiagnostic = (message: string, code: string, exitCode?: number) => never;

export function writeLocalPreviewReport({
  dir,
  component,
  canonicalPreview,
  fail,
}: {
  dir: string;
  component: Record<string, string | undefined>;
  canonicalPreview: Record<string, unknown>;
  fail: FailWithDiagnostic;
}): LocalPreviewReportSummary {
  const reportDir = join(dir, '.promptframe/local-previews');
  mkdirSync(reportDir, { recursive: true });
  const cases = collectLocalPreviewCases(dir, canonicalPreview, fail);
  const report = {
    reportVersion: 'promptframe-local-preview-report.v1',
    generatedAt: new Date().toISOString(),
    component,
    renderingSystem: 'remotion',
    cases,
    diagnostic: diagnostic(
      'preview.local_report.ready',
      'info',
      'Local preview report was generated from canonical and saved local preview cases.',
    ),
  };
  const reportPath = join(reportDir, 'preview-report.json');
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  return {
    path: reportPath,
    source: '.promptframe/local-previews/preview-report.json',
    caseCount: cases.length,
    diagnostic: diagnostic('preview.local_report.written', 'info', 'Local preview report written.'),
  };
}

/** Films play at 24, 30 or 60; a preview uses the nearest of them. */
export function nearestPreviewFps(fps: number): number {
  return PROMPTFRAME_PUBLIC_STANDARD_POLICY.previewLimits.allowedFps.reduce<number>(
    (best, value) => Math.abs(value - fps) < Math.abs(best - fps) ? value : best, 24);
}

/** Only values that cannot be drawn fail. A larger canvas, a longer clip or
 * another frame rate is brought down when the preview is made. Every problem is
 * named in one failure; the diagnostic code is that of the first one. */
export function assertPreviewEnvelope(
  preview: Record<string, unknown> | undefined,
  source: string,
  fail: FailWithDiagnostic,
): void {
  if (!preview) fail(`${source} must be a JSON object.`, 'component_standard.preview.object');
  const durationFrames = Number(preview.durationFrames);
  const width = Number(preview.width);
  const height = Number(preview.height);
  const fps = Number(preview.fps);
  const problems: Array<{ message: string; code: string }> = [];

  if (!Number.isInteger(durationFrames) || durationFrames <= 0) {
    problems.push({ message: 'durationFrames must be a positive integer.', code: 'component_standard.preview.duration_frames.positive' });
  }
  if (!Number.isInteger(width) || width <= 0) {
    problems.push({ message: 'width must be a positive integer.', code: 'component_standard.preview.width.positive' });
  }
  if (!Number.isInteger(height) || height <= 0) {
    problems.push({ message: 'height must be a positive integer.', code: 'component_standard.preview.height.positive' });
  }
  if (!Number.isFinite(fps) || fps <= 0) {
    problems.push({ message: 'fps must be a positive number; use 24, 30 or 60.', code: 'component_standard.preview.fps.allowed' });
  }
  if (!asRecord(preview.props)) {
    problems.push({ message: 'must include a props object.', code: 'component_standard.preview.props.object' });
  }
  const [first] = problems;
  if (first) fail(`${source} ${problems.map(({ message }) => message).join(' ')}`, first.code);
}

function collectLocalPreviewCases(
  dir: string,
  canonicalPreview: Record<string, unknown>,
  fail: FailWithDiagnostic,
): Array<Record<string, unknown>> {
  const cases = [
    summarizePreviewCase('canonical', 'Canonical preview', 'src/preview-props.json', canonicalPreview),
  ];
  const previewDir = join(dir, '.promptframe/local-previews');
  if (!existsSync(previewDir)) return cases;
  for (const fileName of readdirSync(previewDir).sort()) {
    if (!fileName.endsWith('.json') || fileName === 'preview-report.json') continue;
    const fullPath = join(previewDir, fileName);
    if (!statSync(fullPath).isFile()) continue;
    const source = normalizeRelativePath(relative(dir, fullPath));
    const previewCase = asRecord(JSON.parse(readFileSync(fullPath, 'utf8')));
    if (!previewCase) fail(`${source} must be a JSON object.`, 'preview.local_case.object');
    assertPreviewEnvelope(previewCase, source, fail);
    cases.push(summarizePreviewCase(
      basename(fileName, '.json'),
      stringValue(previewCase.name) ?? basename(fileName, '.json'),
      source,
      previewCase,
    ));
  }
  return cases;
}

function summarizePreviewCase(
  id: string,
  name: string,
  source: string,
  previewCase: Record<string, unknown>,
): Record<string, unknown> {
  return {
    id,
    name,
    source,
    width: Number(previewCase.width),
    height: Number(previewCase.height),
    fps: Number(previewCase.fps),
    durationFrames: Number(previewCase.durationFrames),
    propsHash: hashStableJson(asRecord(previewCase.props) ?? {}),
    envelopeHash: hashStableJson(previewCase),
  };
}

function diagnostic(
  code: string,
  severity: 'info' | 'warning' | 'error',
  message: string,
): CliDiagnostic {
  return { code, severity, message };
}

function normalizeRelativePath(path: string): string {
  return path.replaceAll('\\', '/');
}

function hashStableJson(value: unknown): string {
  return `sha256:${createHash('sha256').update(JSON.stringify(sortJson(value))).digest('hex')}`;
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sortJson(item));
  const record = asRecord(value);
  if (!record) return value;
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) output[key] = sortJson(record[key]);
  return output;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
