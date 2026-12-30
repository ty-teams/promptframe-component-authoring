#!/usr/bin/env node

import { createHash, randomUUID } from 'node:crypto';
import { PromptFrameCliError } from './cli-error.js';
import { terminalDiagnostic, terminalHeading, terminalOutput } from './terminal-language.js';
import {
  accountError, EXPECTED_IDENTITY_HEADER, identityResponseError, parseExpectedIdentity,
  readAccountIdentity, readBoundCredential, requireAccountBinding, type AccountIdentity,
} from './account-identity.js';
import { accountKey, accountsRoot, directoryError, forgetCliCredential, identityFromKey, listLocalAccounts, multipleLocalAccounts,
  readPrivateAccountFile, validEndpoint } from './account-directory.js';
import { recordObservation, resolveAccountRoute, sameIdentity, separateCredentialFile, type AccountRoute } from './account-routing.js';
import { CLIENT_OBSERVATION_HEADER, clientObservation, readDisplayIdentity } from './client-observation.js';
import {componentUploadWorkTarget,assertComponentUploadWorkConfirmed,COMPONENT_UPLOAD_WORK_HEADER,type ComponentUploadWork} from './component-upload-work.js';
import { normalizePublicResourcePath } from './public-resource-path.js';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  closeSync,
  createReadStream,
  existsSync,
  fsyncSync,
  lstatSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  statSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  type Stats,
} from 'node:fs';
import os from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { cliBearerToken, readCliConfiguration } from './configuration.js';
import ignore from 'ignore';
import { ComponentFileSelectionError, selectComponentSourceFiles } from './component-file-selection.js';
import {captureRegisteredComponentSource,capturedComponentSourceModule,componentSourceWorkspaceContext,registerComponentSourceWorkspace,validComponentLockEvidence,WorkspaceSourceError} from './workspace-source.js';
import {largestFiles} from './development-revisions.js';
import {capturePnpmWorkspaceLock} from './workspace-lockfile.js';
import { selectWorkspaceCi } from './workspace-ci.js';
import { workspaceCiWorkflow } from './workspace-ci-workflow.js';
import {COMPONENT_SOURCE_LAYOUT_FILE, COMPONENT_SOURCE_LAYOUT_VERSION, componentSourceEntryPath,
  componentSourceLayoutSchema, componentSourceWorkspaceSchema, readComponentSourceLayout,
  type ComponentSourceLayout} from '@promptframe/contracts/source-layout';
import {matchComponentSourceSafety} from '@promptframe/contracts/source-safety-evaluator';
import {componentRuntimeSourcePaths,componentSourceImportSpecifiers,componentSourceRequestCandidates} from '@promptframe/contracts/source-layout-evaluator';
import {reviewClip} from './review-clip.js';
import {BuildStatusReadError,buildAdoptionAction,readyStatusReference,waitForOriginalBuild,type BuildWaitState} from './build-status-wait.js';
import { validateShowcasePreview, validateSourceShowcase } from './showcase.js';
import {
  COMPONENT_MANIFEST_SCHEMA_VERSION,
  SPATIAL_SEEDED_MATH_RANDOM_GUIDANCE,
  COMPONENT_PUBLIC_RESOURCES_CONTRACT_VERSION,
  COMPONENT_REF_VERSION,
  COMPONENT_STANDARD_SOURCE_HASH,
  COMPONENT_STANDARD_VERSION,
  PROMPTFRAME_PUBLIC_RESOURCE_LIMITS,
  PROMPTFRAME_PUBLIC_RESOURCE_POLICY,
  PROMPTFRAME_PUBLIC_SECURITY_POLICY,
  PROMPTFRAME_PUBLIC_SECURITY_POLICY_DIGEST,
  PROMPTFRAME_PUBLIC_STANDARD_POLICY,
  PROMPTFRAME_LAYOUT_POLICY_RULE_IDS,
  PROMPTFRAME_CONTRACTS_VERSION,
  PROMPTFRAME_PUBLIC_DEPENDENCY_POLICY,
  SPATIAL_COMPONENT_ENTRY_VERSION,
  SPATIAL_OBJECT_DEPTH_DIAGNOSTIC,
  SPATIAL_OBJECT_DEPTH_MESSAGE,
  SPATIAL_OBJECT_DEPTH_REPAIR,
  evaluateSpatialObjectDepth,
  collectPromptFrameResourceReferences,
  validateComponentActionSlotSchemas,
  assertSelfContainedGlb,
  authoringUploadTargetSchema,
  parseComponentManifest,
  selectComponentPreviewDurationFrames,
  type ComponentManifest,
  type ComponentDiagnostic,
  type ComponentPublicResourceEntry,
  type ComponentPublicResourceKind,
  type AuthoringReleaseStage,
  type AuthoringStandardFreshnessDecision,
  type AuthoringUploadTarget,
  type PublicPolicyRuleId,
  type PromptFrameDependencyPolicyReceipt,
} from '@promptframe/contracts';
import { evaluatePromptFrameLayoutPolicy } from '@promptframe/contracts/layout-evaluator';
import {PROMPTFRAME_AUTHORING_STANDARD_RELEASE} from './authoring-release.js';
import { evaluatePromptFrameDependencyPolicy } from '@promptframe/contracts/dependency-evaluator';
import {
  evaluatePromptFrameSecurityPolicySource,
  type PromptFrameSecurityPolicyFinding,
} from '@promptframe/contracts/security-evaluator';
import {
  evaluatePromptFrameSchemaSource,
  type PromptFrameSchemaFacts,
} from '@promptframe/contracts/schema-evaluator';
import {
  applyPackageChanges,
  buildFreshnessDecision,
  computePackageChanges,
  computePackageFreshnessDiagnostics,
  computeScaffoldFreshnessDiagnostics,
  resolveLocalPreviewScript,
  type ComponentPackageJson,
  type PackageFreshnessDiagnostic,
  type ScaffoldFreshnessDiagnostic,
  type ScaffoldMetadata,
} from './lifecycle.js';
import {
  evaluateLocalReusability,
  reusabilityDiagnostics,
  type LocalReusabilityDiagnostic,
} from './reusability.js';
import {
  assertPreviewEnvelope,
  nearestPreviewFps,
  writeLocalPreviewReport,
} from './preview-report.js';
import { capturePreviewResourceFile, clearPreviewResourceDraft, previewResourcePropPath,previewResourceFileMatchesSlot,
  readPreviewResourceDraft, writePreviewResourceSelection } from './preview-resource-draft.js';

const command = process.argv[2] ?? 'help';
const args = process.argv.slice(3);

/** One command asks the same rules about the same bytes more than once: first to stop on an error, then to list the
 * warnings. These rules read nothing but their input, so the whole input is the key and one answer serves both. */
function answeredOnce<Input, Answer>(evaluate: (input: Input) => Answer): (input: Input) => Answer {
  const answers = new Map<string, Answer>();
  return input => {
    const key = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    if (!answers.has(key)) answers.set(key, evaluate(input));
    return answers.get(key)!;
  };
}
const securityPolicyReceipt = answeredOnce(evaluatePromptFrameSecurityPolicySource);
const layoutPolicyReport = answeredOnce(evaluatePromptFrameLayoutPolicy);
const dependencyPolicyReceipt = answeredOnce(evaluatePromptFrameDependencyPolicy);
const runtimeSourcePaths = answeredOnce((input: { code: Array<[string, string]>; entries: string[] }) =>
  componentRuntimeSourcePaths(new Map(input.code), input.entries));

const REQUIRED_COMPONENT_FILES = PROMPTFRAME_PUBLIC_STANDARD_POLICY.requiredFiles;
const CLI_AUTH_CONTRACT_VERSION = 'cli-auth.v0.1.0';
const DEFAULT_CLI_LOGIN_SCOPES = ['component.upload', 'component.status.read'];
const SECURITY_EVALUATOR_MODE = 'ast';
const LOCKFILE_EVIDENCE_SCHEMA_VERSION = 'promptframe.lockfile-evidence.v0.1.0';
const LOCKFILE_EVIDENCE_FILE_NAME = 'promptframe-lockfile-evidence.json';
const DEV_PUBLIC_RESOURCES_SCHEMA_VERSION = 'promptframe.dev-public-resources.v0.1.0';
const DEV_PUBLIC_RESOURCES_REPORT_PATH = '.promptframe/dev-public-resources.json';
const DEV_PUBLIC_RESOURCES_MODULE_PATH = 'src/promptframe-dev-public-resources.generated.ts';
const GENERATED_PREVIEW_ROOT_PATH = 'src/PreviewRoot.tsx';
const REPAIRABLE_GENERATED_FILE_PATHS = new Set<string>([GENERATED_PREVIEW_ROOT_PATH]);
const PROMPTFRAME_WORKSPACE_SCHEMA_VERSION = 'promptframe-workspace.v0.1.0';
const PROMPTFRAME_WORKFLOW_VERSION = 3;
const PROMPTFRAME_WORKSPACE_WORKFLOW_VERSION = 4;
const PROMPTFRAME_PROJECT_CONTEXT_SCHEMA_VERSION = 'promptframe-project-context.v0.1.0';
const PROMPTFRAME_PROJECT_CONTEXT_FILE_NAME = '.promptframerc';
const PROJECT_CONTEXT_FORBIDDEN_KEY_NAMES = new Set([
  'apikey',
  'auth0subject',
  'authorization',
  'citokensecret',
  'clientsecret',
  'cookie',
  'oauthcode',
  'password',
  'token',
  'tokensecret',
]);
type PrintableDiagnostic = LocalReusabilityDiagnostic | ComponentDiagnostic | ScaffoldFreshnessDiagnostic;

const PACKAGE_MANAGER_LOCKFILE_NAMES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
] as const;
const PACKAGE_MANAGER_LOCKFILE_NAME_SET = new Set<string>(PACKAGE_MANAGER_LOCKFILE_NAMES);

const VALIDATE_CHECKED_RULE_IDS: PublicPolicyRuleId[] = [
  'manifest.identity.version',
  'manifest.component_type.supported',
  ...PROMPTFRAME_LAYOUT_POLICY_RULE_IDS,
  'evidence.schema_source_hash_present',
  'runtime.deterministic.remotion',
  'runtime.deterministic.fps_hardcoded_timing',
  'security.forbidden.browser_apis',
  'security.no_raw_remote_url_import',
  'package.no_parent_imports',
];

type PublicResourceReportStatus = 'empty' | 'accepted' | 'blocked';
type UploadProgressPhase = 'archive' | 'package' | 'standard' | 'upload' | 'accepted';

interface UploadAuthorization {
  headers: Record<string, string>;
  summary?: Record<string, string>;
  expected?: AccountIdentity;
  observation?: string;
  work?:ComponentUploadWork;
}

interface PublicResourceReport {
  contractVersion: typeof COMPONENT_PUBLIC_RESOURCES_CONTRACT_VERSION;
  policyVersion: typeof PROMPTFRAME_PUBLIC_RESOURCE_POLICY.policyVersion;
  sourceDirectory: 'public';
  status: PublicResourceReportStatus;
  total: number;
  totalBytes: number;
  entries: ComponentPublicResourceEntry[];
  diagnostics: ComponentDiagnostic[];
}

interface ComponentPackageArtifact {
  out: string;
  sizeBytes: number;
  sha256: string;
  publicResources?: PublicResourceReport;
}

interface PreparedComponentUpload {
  artifact: ComponentPackageArtifact;
  localReusability?: ReturnType<typeof evaluateDirectoryReusability>;
  diagnostics?: Array<LocalReusabilityDiagnostic | ComponentDiagnostic>;
}

type ComponentSourceMetadata =
  | {
      mode: 'single_component';
      componentPath: '.';
    }
  | {
      mode: 'workspace';
      workspaceConfig: 'promptframe-workspace.json';
      workspaceComponentId: string;
      componentPath: string;
      manifestId: string;
    }
  | {
      mode: 'zip';
    };

interface ResolvedComponentInput {
  dir: string;
  source: ComponentSourceMetadata;
}

interface WorkspaceComponentDeclaration {
  id: string;
  path: string;
}

interface WorkspaceComponentReport extends WorkspaceComponentDeclaration {
  absolutePath: string;
  manifest: Record<string, string | undefined>;
}

interface WorkspaceSharedPackageReport {
  name: string;
  path: string;
  absolutePath: string;
  packageJson: ComponentPackageJson;
}

interface PackageManagerLockfileEvidence {
  name: string;
  data: Buffer;
  source: 'component' | 'workspace_root';
  relativePath: string;
}

interface PromptFrameProjectContext {
  schemaVersion: typeof PROMPTFRAME_PROJECT_CONTEXT_SCHEMA_VERSION;
  endpoint?: string;
  tenantId?: string;
  projectId?: string;
  projectNamespace?: string;
  defaultUploadTarget?: string;
  workspaceConfig?: string;
}

// The executable handles exactly one command. Pin its verified credential through all reads and mutations.
let accountRoute: AccountRoute | undefined;

async function run(name: string, argv: string[]): Promise<void> {
  if (name === 'review-clip') {
    if (argv.includes('--help') || argv.includes('-h')) help();
    else printJson(reviewClip(argv));
    return;
  }
  // Resolve CLI help before a handler can package, contact a platform, or write
  // configuration. Arguments after `--` belong to an explicitly launched tool.
  const ownArgs = argv.slice(0, argv.includes('--') ? argv.indexOf('--') : argv.length);
  const valueOptions = new Set([
    '--account', '--reference-id', '--allowed-upload-target', '--asset-ref', '--at', '--auth-permissions', '--auth-roles',
    '--component-id', '--component-path', '--config', '--cursor', '--description',
    '--display-name', '--endpoint', '--expected-identity', '--expires-at', '--file', '--frames', '--host', '--id',
    '--idle-timeout', '--cols', '--level', '--limit', '--name', '--out', '--page-size',
    '--poll-interval-seconds', '--port', '--project-context', '--project-id',
    '--project-namespace', '--prop', '--provider', '--provider-kind', '--provider-name',
    '--reason', '--release-notes', '--scope', '--session-id', '--status', '--studio-origin', '--studio-slot', '--target',
    '--request-id', '--source-sha256', '--url', '--zip',
    '--tenant-id', '--timeout-seconds', '--token', '--token-id', '--upload-target', '--width',
    '--user-id', '--version-notes', '--workspace-component', '--workspace-config', '--workspace-source-receipt',
  ]);
  const flagOptions = new Set([
    '--apply', '--check-latest', '--connection-json', '--dry-run', '--fail-on-build-failed', '--force', '--watch', '--resources-only',
    '--help', '-h', '--json', '--no-chat', '--replace', '--show', '--strict', '--upgrade',
    '--wait', '--with-assets', '--workspace', '--write-local-report',
  ]);
  for (let index = 0; index < ownArgs.length; index++) {
    const argument = ownArgs[index];
    if (!argument.startsWith('-')) continue;
    const option = argument.split('=', 1)[0];
    if (!valueOptions.has(option) && !flagOptions.has(option)) {
      fail(`Unknown option: ${option}`, 'cli.option.unknown', 2);
    }
    if (valueOptions.has(option) && !argument.includes('=')
      && ownArgs[index + 1] && !ownArgs[index + 1].startsWith('--')
      && ownArgs[index + 1] !== '-h') index++;
  }
  if (ownArgs.includes('--help') || ownArgs.includes('-h')) {
    help(name);
    return;
  }
  if(hasFlag(ownArgs,'--wait')&&name!=='status')fail('--wait is supported only by status.','cli.option.unsupported',2);
  if (name !== 'login' && name !== 'upload' && ownArgs.some(arg => arg.split('=', 1)[0] === '--expected-identity')) {
    fail('--expected-identity is supported by login and upload.', 'cli.option.unsupported', 2);
  }
  if (name !== 'status' && ownArgs.some(arg => ['--zip', '--source-sha256'].includes(arg.split('=', 1)[0]!))) {
    fail('--zip and --source-sha256 are supported only by status.', 'cli.option.unsupported', 2);
  }
  const accountFlags = ownArgs.filter(arg => arg.split('=', 1)[0] === '--account');
  const refFlags = ownArgs.filter(arg => arg.split('=', 1)[0] === '--reference-id');
  if (accountFlags.length > 1 || refFlags.length > 1) throw directoryError('cli.accounts.unknown');
  const remoteAccountCommand = ['login', 'whoami', 'logout', 'discovery', 'init', 'project', 'projects', 'component', 'components',
    'ci-token', 'token', 'upload', 'status', 'reindex', 'probe', 'public-request', 'check', 'dev'].includes(name)
    || name === 'accounts' && positionalArgs(ownArgs)[0] === 'verify';
  const account = accountFlags.length ? requiredValue(ownArgs, '--account') : remoteAccountCommand ? process.env.PROMPTFRAME_ACCOUNT : undefined;
  if (refFlags.length && !account) throw directoryError('cli.accounts.unknown');
  if (account) {
    if (!remoteAccountCommand) {
      fail('--account is supported on platform operations and accounts verify.', 'cli.option.unsupported', 2);
    }
    const identity = identityFromKey(account), expected = selectedAccount(ownArgs);
    if (expected && !sameIdentity(identity, expected)) throw accountError('cli.auth.account_mismatch');
    const endpoint = valueAfter(ownArgs, '--endpoint') ?? process.env.PROMPTFRAME_API_BASE ?? process.env.REMOTION_MEDIA_API_BASE;
    try {
      accountRoute = await resolveAccountRoute({identity, defaultFile: resolveConfigPath(ownArgs),
        configFile: valueAfter(ownArgs, '--config'), referenceId: refFlags.length ? requiredValue(ownArgs, '--reference-id') : undefined,
        endpoint: endpoint ? normalizeEndpoint(endpoint) : undefined, login: name === 'login'});
    } catch (error) { throw error instanceof PromptFrameCliError ? error : directoryError(); }
    if (name !== 'login' && valueAfter(ownArgs, '--token') && valueAfter(ownArgs, '--token') !== asRecord(accountRoute.config.credential)?.tokenSecret) {
      throw accountError('cli.auth.account_mismatch');
    }
  } else if (remoteAccountCommand && !['login', 'accounts', 'check', 'dev', 'discovery'].includes(name) &&
      !valueAfter(ownArgs, '--config') && !valueAfter(ownArgs, '--token') && !selectedAccount(ownArgs) &&
      !process.env.PROMPTFRAME_CI_TOKEN && process.getuid) {
    if (multipleLocalAccounts(accountsRoot())) throw directoryError('cli.accounts.account_required');
  }
  switch (name) {
    case 'accounts':
      await accountCommand(argv);
      break;
    case 'standard':
      await standard(argv);
      break;
    case 'doctor':
      doctor(argv);
      break;
    case 'validate':
      validate(argv);
      break;
    case 'check':
      await check(argv);
      remindExpiredLogin(argv);
      break;
    case 'upgrade':
      upgrade(argv);
      break;
    case 'sync':
      sync(argv);
      break;
    case 'preview':
      preview(argv);
      break;
    case 'resource':
      await resourceCommand(argv);
      break;
    case 'dev':
      // Before, not after: the preview server keeps running until it is interrupted.
      if (!['stop', 'status'].includes(positionalArgs(argv)[0] ?? '')) remindExpiredLogin(argv);
      await dev(argv);
      break;
    case 'shot':
      await shot(argv);
      remindExpiredLogin(argv);
      break;
    case 'login':
      await login(argv);
      break;
    case 'whoami':
      await whoami(argv);
      break;
    case 'logout':
      await logout(argv);
      break;
    case 'discovery':
      await discovery(argv);
      break;
    case 'init':
      await initProjectContext(argv);
      break;
    case 'project':
      await project(argv);
      break;
    case 'projects':
      await project(['list', ...argv]);
      break;
    case 'component':
    case 'components':
      await component(argv);
      break;
    case 'ci-token':
    case 'token':
      await ciToken(argv);
      break;
    case 'workspace':
      workspace(argv);
      break;
    case 'setup-ci':
      setupCi(argv);
      break;
    case 'package':
      packageComponent(argv);
      break;
    case 'upload':
    case 'status':
    case 'reindex':
    case 'probe':
      await remoteCommand(name, argv);
      break;
    case 'public-request':
      await requestPublicReview(argv);
      break;
    case 'configure':
      configure(argv);
      break;
    case 'help':
    case '--help':
    case '-h':
      help();
      break;
    default:
      fail(`Unknown command: ${name}`, 'cli.command.unknown');
  }
}

async function standard(argv: string[]): Promise<void> {
  const target = 'marketplace_authoring';
  const localVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const endpoint = valueAfter(argv, '--endpoint');
  let platform: Record<string, unknown> = {status: 'offline'};
  if (endpoint) {
    const base = normalizeEndpoint(endpoint);
    try {
      const payload = await fetchJson(`${base}/components/standard`, {
        headers: buildRemoteHeaders(base, argv, {requireAuth:false}),
        signal: AbortSignal.timeout(5000), redirect:'error',
      }, 'standard.freshness.fetch_failed');
      const sourceHash = extractRemoteStandardSourceHash(payload);
      if (sourceHash) {
        const observation = evaluateRemoteStandardFreshness(payload, sourceHash);
        platform = {status: 'observed', endpoint:base, standardSourceHash:sourceHash, ...observation,
          sourcePackageLayouts: payload.sourcePackageLayouts,
          supportedComponentTypes: payload.supportedComponentTypes};
      } else {
        platform = {status: 'unconfirmed', endpoint:base, code:'standard.freshness.remote_invalid'};
      }
    } catch {
      platform = {status: 'unconfirmed', endpoint:base, code:'standard.freshness.fetch_failed'};
    }
  }
  printJson({
    command: 'standard',
    localCliVersion: localVersion,
    platform,
    contractsVersion: PROMPTFRAME_CONTRACTS_VERSION,
    manifestSchemaVersion: COMPONENT_MANIFEST_SCHEMA_VERSION,
    componentStandardVersion: COMPONENT_STANDARD_VERSION,
    standardSourceHash: COMPONENT_STANDARD_SOURCE_HASH,
    componentRefVersion: COMPONENT_REF_VERSION,
    supportedComponentTypes: PROMPTFRAME_AUTHORING_STANDARD_RELEASE.supportedComponentTypes,
    standardPolicyVersion: PROMPTFRAME_PUBLIC_STANDARD_POLICY.policyVersion,
    securityPolicyVersion: PROMPTFRAME_PUBLIC_SECURITY_POLICY.policyVersion,
    publicResourcePolicyVersion: PROMPTFRAME_PUBLIC_RESOURCE_POLICY.policyVersion,
    publicResourcePolicy: PROMPTFRAME_PUBLIC_RESOURCE_POLICY,
    dependencyPolicyVersion: PROMPTFRAME_PUBLIC_DEPENDENCY_POLICY.policyVersion,
    dependencyPolicy: PROMPTFRAME_PUBLIC_DEPENDENCY_POLICY,
    previewLimits: PROMPTFRAME_PUBLIC_STANDARD_POLICY.previewLimits,
    authoringStandardRelease: PROMPTFRAME_AUTHORING_STANDARD_RELEASE,
    recommendedAuthoringPackages: PROMPTFRAME_AUTHORING_STANDARD_RELEASE.recommendedAuthoringPackages,
    securityPolicyDigest: PROMPTFRAME_PUBLIC_SECURITY_POLICY_DIGEST,
    securityEvaluatorMode: SECURITY_EVALUATOR_MODE,
    freshness: buildFreshnessDecision(
      target,
      diagnostic('standard.freshness.local', 'info', 'Local authoring standard read from the installed release. Supply --endpoint to check a platform.'),
    ),
    diagnostic: diagnostic('standard.completed', 'info', 'Read the installed PromptFrame component standard.'),
  });
}

function doctor(argv: string[]): void {
  const dir = resolve(firstPositionalArg(argv) ?? '.');
  assertRequiredFiles(dir);
  const diagnostics = scaffoldFreshnessDiagnostics(dir);
  const output = {
    command: 'doctor',
    dir,
    requiredFiles: REQUIRED_COMPONENT_FILES,
    diagnostics,
    diagnostic: diagnostic('doctor.completed', 'info', 'Component directory contains required authoring files.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(terminalHeading(`doctor passed: ${dir}`, `doctor 检查通过：${dir}`));
  printDiagnostics(diagnostics);
}

function validate(argv: string[]): void {
  const input = resolveComponentInput(argv);
  const dir = input.dir;
  const sourceWarnings: PrintableDiagnostic[] = [];
  const manifest = validateComponentDirectory(dir, {sourceWarnings});
  const spatialDepth = assertSpatialObjectDepth(manifest);
  const publicResources = evaluateDirectoryPublicResources(dir);
  assertPublicResourcesAccepted(publicResources);
  const dependencyPolicy = evaluateDirectoryDependencyPolicy(dir);
  const diagnostics = [
    ...sourceWarnings,
    ...layoutPolicyDiagnostics(dir, manifest),
    ...securityPolicyWarningDiagnostics(dir),
    ...dependencyPolicy.diagnostics,
    ...publicResources.diagnostics,
  ];
  const output = {
    command: 'validate',
    dir,
    source: input.source,
    manifest: {
      id: manifest.id,
      name: manifest.name,
      displayName: manifest.displayName,
      version: manifest.version,
      componentType: manifest.componentType ?? manifest.layer,
    },
    checkedRuleIds: VALIDATE_CHECKED_RULE_IDS,
    securityPolicyVersion: PROMPTFRAME_PUBLIC_SECURITY_POLICY.policyVersion,
    securityPolicyDigest: PROMPTFRAME_PUBLIC_SECURITY_POLICY_DIGEST,
    securityEvaluatorMode: SECURITY_EVALUATOR_MODE,
    dependencyPolicy,
    publicResources,
    ...(spatialDepth ? {spatialDepth} : {}),
    diagnostics,
    diagnostic: diagnostic('validate.completed', 'info', 'Component manifest and public source boundaries validated.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`validate passed: ${dir}`);
  console.log(terminalHeading(
    'Type checking was not run. To check types, run the project\'s type check (scaffolded components: npm run build, which runs tsc --noEmit).',
    '未做类型检查。要检查类型，请运行项目里的类型检查命令（脚手架生成的组件是 npm run build，其中执行 tsc --noEmit）。',
  ));
  printDiagnostics(diagnostics);
}

async function check(argv: string[]): Promise<void> {
  const workspaceRoot = autoWorkspaceRoot(argv);
  if (workspaceRoot) {
    await checkWorkspace(argv, workspaceRoot);
    return;
  }
  const input = resolveComponentInput(argv);
  const target = resolveUploadTarget(argv);
  const freshness = await resolveSoftRemoteStandardFreshness(argv, target, 'check', [input.dir]);
  const output = await buildCheckOutput(input, target, freshness);
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`check passed: ${input.dir}`);
  console.log(`Target: ${target}`);
  console.log(`Freshness: ${output.freshness.status}`);
  printDiagnostics([output.freshness.diagnostic]);
  printDiagnostics(output.diagnostics);
}

async function checkWorkspace(argv: string[], root: string): Promise<void> {
  const target = resolveUploadTarget(argv);
  const reports = collectWorkspaceComponentReports(root);
  const freshness = await resolveSoftRemoteStandardFreshness(argv, target, 'check', reports.map(report => workspaceComponentInput(report).dir));
  const components = [];
  for (const report of reports) {
    components.push({
      id: report.id,
      path: report.path,
      ...await buildCheckOutput(workspaceComponentInput(report), target, freshness),
    });
  }
  const diagnostics = [
    ...workflowTemplateDiagnostics(workflowPathForMode(root, true), true, root),
    ...components.flatMap((component) => component.diagnostics),
  ];
  const output = {
    command: 'check' as const,
    workspace: true,
    workspaceRoot: root,
    source: {
      mode: 'workspace',
      workspaceConfig: 'promptframe-workspace.json',
    },
    target,
    freshness,
    components,
    diagnostics,
    diagnostic: diagnostic('check.workspace.completed', 'info', 'Workspace component authoring checks completed.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`workspace check passed: ${root}`);
  console.log(`Components: ${components.length}`);
  console.log(`Freshness: ${freshness.status}`);
  printDiagnostics([freshness.diagnostic]);
  printDiagnostics(diagnostics);
}

async function buildCheckOutput(
  input: ResolvedComponentInput,
  target: AuthoringUploadTarget,
  freshness: AuthoringStandardFreshnessDecision,
): Promise<{
  command: 'check';
  dir: string;
  source: ComponentSourceMetadata;
  manifest: Record<string, string | undefined>;
  checkedRuleIds: PublicPolicyRuleId[];
  securityPolicyVersion: string;
  securityPolicyDigest: string;
  securityEvaluatorMode: string;
  freshness: AuthoringStandardFreshnessDecision;
  localReusability: ReturnType<typeof evaluateDirectoryReusability>;
  dependencyPolicy: PromptFrameDependencyPolicyReceipt;
  publicResources: PublicResourceReport;
  spatialDepth?: ReturnType<typeof evaluateSpatialObjectDepth>;
  audioCheck?: Awaited<ReturnType<typeof import('./checkAudioComponent.js')['checkAudioComponent']>>;
  diagnostics: PrintableDiagnostic[];
  diagnostic: { code: string; severity: 'info' | 'warning' | 'error'; message: string };
}> {
  const dir = input.dir;
  const sourceWarnings: PrintableDiagnostic[] = [];
  const manifest = validateComponentDirectory(dir, {sourceWarnings});
  const spatialDepth = assertSpatialObjectDepth(manifest);
  assertAuthoringPackageFreshness(dir, target);
  const localReusability = evaluateDirectoryReusability(dir, manifest, target);
  const dependencyPolicy = evaluateDirectoryDependencyPolicy(dir);
  const publicResources = evaluateDirectoryPublicResources(dir);
  assertPublicResourcesAccepted(publicResources);
  const audio = manifest.spatialEntry?.kind === 'audio' ? manifest.spatialEntry : undefined;
  const audioCheck = audio && await import('./checkAudioComponent.js')
    .then(module => module.checkAudioComponent(dir, manifest, audio))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      const code = message.match(/\baudio\.[a-z0-9_.]+/u)?.[0] ?? 'audio.check.failed';
      return fail(message, code);
    });
  const diagnostics = [
    ...sourceWarnings,
    ...(audioCheck ? [diagnostic('audio.check.deterministic', 'info',
      `Matching WAV outputs for ${audioCheck.frames} sample frames (sha256:${audioCheck.sha256}).`)] : []),
    ...reusabilityDiagnostics(localReusability),
    ...marketplaceMetadataLocaleDiagnostics(manifest, target),
    ...layoutPolicyDiagnostics(dir, manifest),
    ...securityPolicyWarningDiagnostics(dir),
    ...dependencyPolicy.diagnostics,
    ...publicResources.diagnostics,
    ...workflowTemplateDiagnosticsForInput(input),
    ...scaffoldFreshnessDiagnostics(dir),
  ];
  const output = {
    command: 'check' as const,
    dir,
    source: input.source,
    manifest: manifestSummary(manifest),
    checkedRuleIds: VALIDATE_CHECKED_RULE_IDS,
    securityPolicyVersion: PROMPTFRAME_PUBLIC_SECURITY_POLICY.policyVersion,
    securityPolicyDigest: PROMPTFRAME_PUBLIC_SECURITY_POLICY_DIGEST,
    securityEvaluatorMode: SECURITY_EVALUATOR_MODE,
    freshness,
    localReusability,
    dependencyPolicy,
    publicResources,
    ...(spatialDepth ? {spatialDepth} : {}),
    ...(audioCheck ? {audioCheck} : {}),
    diagnostics,
    diagnostic: diagnostic('check.completed', 'info', 'Component authoring checks completed.'),
  };
  return output;
}

function upgrade(argv: string[]): void {
  const dir = resolve(firstPositionalArg(argv) ?? '.');
  if (hasFlag(argv, '--apply') && hasFlag(argv, '--dry-run')) {
    fail('upgrade accepts either --apply or --dry-run, not both.', 'upgrade.mode.conflict', 2);
  }
  const apply = hasFlag(argv, '--apply');
  const checkLatest = hasFlag(argv, '--check-latest');
  const packagePath = join(dir, 'package.json');
  const packageJson = readPackageManifest(packagePath);
  const packageChanges = computePackageChanges(packageJson);
  const diagnostics = checkLatest ? scaffoldFreshnessDiagnostics(dir) : [];

  if (apply && packageChanges.length > 0) {
    const nextPackageJson = applyPackageChanges(packageJson, packageChanges);
    writeFileSync(packagePath, `${JSON.stringify(nextPackageJson, null, 2)}\n`, 'utf8');
  }

  const output = {
    command: 'upgrade',
    dir,
    apply,
    checkLatest,
    ...(checkLatest ? { checkLatestMode: 'local_scaffold_freshness' } : {}),
    packageChanges,
    diagnostics,
    diagnostic: diagnostic(
      apply ? 'upgrade.applied' : 'upgrade.dry_run',
      'info',
      apply
        ? 'PromptFrame authoring package floors were updated.'
        : 'PromptFrame authoring package floor changes were computed without writing files.',
    ),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(apply
    ? terminalHeading(`upgrade applied: ${dir}`, `upgrade 已应用：${dir}`)
    : terminalHeading(`upgrade dry-run: ${dir}`, `upgrade 预览变更：${dir}`));
  for (const change of packageChanges) {
    console.log(`${change.dependencySet} ${change.name}: ${change.current ?? '<missing>'} -> ${change.next}`);
  }
  printDiagnostics(diagnostics);
}

type ComponentDirectoryValidationOptions = {
  allowGeneratedPreviewRootRepair?: boolean;
  sourceWarnings?: PrintableDiagnostic[];
};
type SyncFileAction = 'updated' | 'would_update' | 'unchanged';
type PreviewShellStatus = 'missing' | 'thin_shell' | 'legacy_fat_shell' | 'custom_or_unknown';

function sync(argv: string[]): void {
  const dir = resolve(firstPositionalArg(argv) ?? '.');
  if (hasFlag(argv, '--apply') && hasFlag(argv, '--dry-run')) {
    fail('sync accepts either --apply or --dry-run, not both.', 'sync.mode.conflict', 2);
  }
  const previewRootPath = join(dir, GENERATED_PREVIEW_ROOT_PATH);
  const currentPreviewRoot = existsSync(previewRootPath) ? readFileSync(previewRootPath, 'utf8') : undefined;
  const previewShellStatus = classifyPreviewShell(currentPreviewRoot);
  validateComponentDirectory(dir, { allowGeneratedPreviewRootRepair: true });
  const apply = hasFlag(argv, '--apply');
  const publicResources = evaluateDirectoryPublicResources(dir);
  const nextFiles = [
    {
      path: GENERATED_PREVIEW_ROOT_PATH,
      contents: renderPromptFrameThinPreviewRoot(hasResourcePreviewAdapter(dir)),
    },
    {
      path: DEV_PUBLIC_RESOURCES_MODULE_PATH,
      contents: renderDevPublicResourcesModule(publicResources.entries),
    },
  ];
  const files = nextFiles.map((file) => {
    const absolutePath = join(dir, file.path);
    const current = existsSync(absolutePath) ? readFileSync(absolutePath, 'utf8') : undefined;
    const changed = current !== file.contents;
    const action: SyncFileAction = changed ? (apply ? 'updated' : 'would_update') : 'unchanged';
    if (apply && changed) {
      mkdirSync(dirname(absolutePath), { recursive: true });
      writeFileSync(absolutePath, file.contents, 'utf8');
    }
    return {
      path: file.path,
      action,
      generated: true,
    };
  });
  const output = {
    command: 'sync',
    dir,
    apply,
    previewShell: {
      status: previewShellStatus,
      supported: previewShellStatus === 'thin_shell',
    },
    files,
    diagnostics: [
      ...(previewShellStatus === 'legacy_fat_shell'
        ? [diagnostic(
          'sync.preview_shell.legacy_fat_shell',
          'warning',
          'Legacy fat PreviewRoot shell detected; sync refreshes it to the supported thin PreviewRoot powered by @promptframe/component-kit.',
        )]
        : []),
      ...publicResources.diagnostics,
    ],
    diagnostic: diagnostic(
      apply ? 'sync.applied' : 'sync.dry_run',
      'info',
      apply
        ? 'PromptFrame generated authoring shell files were synchronized to the thin PreviewRoot contract.'
        : 'PromptFrame sync dry-run completed. Re-run with --apply to write the thin PreviewRoot contract.',
    ),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(apply ? `sync applied: ${dir}` : `sync dry-run: ${dir}`);
  for (const file of files) console.log(`${file.action}: ${file.path}`);
  printDiagnostics(output.diagnostics);
}

function preview(argv: string[]): void {
  const input = resolveComponentInput(argv);
  const dir = input.dir;
  const manifest = validateComponentDirectory(dir);
  const previewEnvelope = playbackPreviewProps(dir, manifest);
  const previewScript = resolveLocalPreviewScript(readPackageManifest(join(dir, 'package.json')));
  const localPreviewReport = hasFlag(argv, '--write-local-report')
    ? writeLocalPreviewReport({
      dir,
      component: manifestSummary(manifest),
      canonicalPreview: previewEnvelope,
      fail,
    })
    : undefined;
  const output = {
    command: 'preview',
    dir,
    source: input.source,
    manifest: manifestSummary(manifest),
    renderingSystem: 'remotion',
    previewSource: 'src/preview-props.json',
    preview: previewEnvelope,
    localDevCommand: ['npm', 'run', previewScript],
    localPreviewReport,
    diagnostic: diagnostic('preview.ready', 'info', 'Local Remotion preview envelope is ready.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`preview ready: ${dir}`);
  console.log(`Rendering system: ${output.renderingSystem}`);
  console.log(`Preview: ${previewEnvelope.width}x${previewEnvelope.height} @ ${previewEnvelope.fps}fps, ${previewEnvelope.durationFrames} frames`);
  if (localPreviewReport) console.log(`Local preview report: ${localPreviewReport.path}`);
  console.log(`Run: npm run ${previewScript}`);
}

async function dev(argv: string[]): Promise<void> {
  if(hasFlag(argv,'--help')||hasFlag(argv,'-h')){help();return;}
  if(positionalArgs(argv)[0]==='stop'){
    const root=resolve(positionalArgs(argv)[1]??'.');
    const {stopDevelopmentOwner}=await import('./development-owner.js');
    printJson({command:'dev.stop',...await stopDevelopmentOwner(root)});return;
  }
  if (positionalArgs(argv)[0]==='status') {
    const path=positionalArgs(argv)[1];
    const {readDevelopmentOwner}=await import('./development-owner.js');
    const {developmentPairingWorkspaces}=await import('./development-pairing.js');
    const workspaces=path?[resolve(path)]:[...new Set([process.cwd(),...developmentPairingWorkspaces()])];
    const observations=await Promise.allSettled(workspaces.map(readDevelopmentOwner));
    printJson({command:'dev.status',instances:observations.flatMap(item=>item.status==='fulfilled'&&item.value?[item.value]:[]),
      unconfirmed:observations.filter(item=>item.status==='rejected').length});
    return;
  }
  if(hasFlag(argv,'--resources-only')){await devWorkspace(resolve(componentPathArg(argv)??'.'),argv);return;}
  const workspaceRoot = autoWorkspaceRoot(argv);
  if (workspaceRoot) { await devWorkspace(workspaceRoot, argv); return; }
  if (valueAfter(argv,'--studio-origin') !== undefined) {
    const dir = resolveComponentInput(argv).dir;
    const manifest = validateComponentDirectory(dir);
    await devWorkspace(dir,argv,{id:manifest.id,path:'.'});
    return;
  }
  if(hasFlag(argv,'--replace')&&!hasFlag(argv,'--dry-run')){
    const root=resolve(componentPathArg(argv)??'.');
    if(existsSync(join(root,'.promptframe/dev/owner.json'))){const {stopDevelopmentOwner}=await import('./development-owner.js');await stopDevelopmentOwner(root,'replace');}
  }
  const input = resolveComponentInput(argv);
  const dir = input.dir;
  const target = resolveUploadTarget(argv);
  const manifest = validateComponentDirectory(dir);
  assertAuthoringPackageFreshness(dir, target);
  const freshness = await resolveSoftRemoteStandardFreshness(argv, target, 'dev', [dir]);
  const previewEnvelope = playbackPreviewProps(dir, manifest);
  const publicResources = evaluateDirectoryPublicResources(dir);
  assertPublicResourcesAccepted(publicResources);
  const devPublicResources = writeDevPublicResourceArtifacts(dir, publicResources);
  const host = valueAfter(argv, '--host') ?? '127.0.0.1';
  const port = parsePort(valueAfter(argv, '--port') ?? '5173');
  const devScript = resolveLocalPreviewScript(readPackageManifest(join(dir, 'package.json')));
  const devCommand = ['npm', 'run', devScript, '--', '--host', host, '--port', String(port)];
  const audio = manifest.spatialEntry?.kind === 'audio';
  const output = {
    command: 'dev',
    dir,
    source: input.source,
    manifest: manifestSummary(manifest),
    renderingSystem: audio ? 'offline-audio' : 'remotion-player',
    previewSource: 'src/preview-props.json',
    preview: previewEnvelope,
    freshness,
    devPublicResources,
    devServer: {
      url: `http://${host}:${port}`,
      command: devCommand,
    },
    diagnostic: diagnostic('dev.ready', 'info', audio ? 'Local audio preview command is ready.' : 'Local Remotion Player preview command is ready.'),
  };

  if (hasFlag(argv, '--json')) {
    if (!hasFlag(argv, '--dry-run')) {
      fail('dev --json requires --dry-run so stdout remains machine-readable.', 'dev.json_requires_dry_run');
    }
    printJson(output);
    return;
  }

  console.log(`dev ready: ${dir}`);
  console.log(`Rendering system: ${output.renderingSystem}`);
  console.log(`Preview URL: ${output.devServer.url}`);
  console.log(`Freshness: ${freshness.status}`);
  printDiagnostics([freshness.diagnostic]);
  console.log(`Public resources: ${devPublicResources.status} (${devPublicResources.entries.length})`);
  console.log(`Command: ${devCommand.join(' ')}`);
  if (hasFlag(argv, '--dry-run')) return;

  await runDevServer(dir, devCommand);
}

async function shot(argv: string[]): Promise<void> {
  const directories = positionalArgs(argv).map(path => resolve(path));
  // Without an address there is no work to draw into, so a film project draws itself.
  if (!valueAfter(argv, '--url')) {
    const root = directories[0] ?? resolve('.');
    const { drawsItself, takeLocalShots } = await import('./local-shot.js');
    if (!drawsItself(root)) fail('Without --url only a whole-film project (create-promptframe-component --spatial-entry world) can be drawn, and this directory is not one.',
      'cli.url.missing', 2);
    const items = [valueAfter(argv, '--at') ?? '', (valueAfter(argv, '--frames') ?? '').replace(/\d+/g, 'f$&')].join(',').split(',').map(item => item.trim()).filter(Boolean);
    const size = (flag: string) => Number(valueAfter(argv, flag)) || undefined;
    const {chat, ...taken} = await takeLocalShots(root, {items: items.length ? items : ['all'], width: size('--width'), columns: size('--cols'),
      out: resolve(valueAfter(argv, '--out') ?? join(root, '.promptframe/shots'))});
    printJson({command: 'shot', ...taken});
    if (taken.notes) console.error(taken.notes.join('\n'));   // a picture that could not be read is drawn grey, and is named here
    if (chat && !hasFlag(argv, '--no-chat')) await showLocalShot(argv, root, chat);
    return;
  }
  const frames = (valueAfter(argv, '--frames') ?? '').split(',').map(value => /^\d+$/.test(value.trim()) ? Number(value) : NaN);
  if (frames.some(Number.isNaN)) fail('Name the frames to capture, for example --frames 0,60,120.', 'shot.frames_invalid', 2);
  const targets = directories.flatMap(root => existsSync(workspaceConfigPath(root))
    ? readWorkspaceConfig(root).components.map(({id, path}) => ({root, module: {id, path}}))
    : [{root, module: {id: validateComponentDirectory(root).id, path: '.'}}]);
  const {takeShots} = await import('./shot.js');
  const address = requiredValue(argv, '--url');
  const result = await takeShots({url: address, frames, targets,
    out: resolve(valueAfter(argv, '--out') ?? join(directories[0] ?? '.', '.promptframe/shots'))});
  printJson({command: 'shot', ...result});
  if (!hasFlag(argv, '--no-chat')) {
    const {sendToChat} = await import('./chat-picture.js');
    sendToChat({url: new URL('/api/creation/work-preview/local-shot', address).href,
      headers: {'x-promptframe-work-preview': new URL(address).hash.slice(1)}, files: result.shots});
  }
  if (result.failedFrames) {
    console.error(`shot.frame_not_drawn: ${result.shots.length} of ${frames.length} frames saved. Not captured: ${
      result.failedFrames.map(item => item.frame).join(', ')}. The reasons are in failedFrames.`);
    process.exitCode = 1;
  }
}

/** Puts a small copy of the look into the chat of the work it belongs to, with the login this computer already has.
 * Without one there is nothing to do, and nothing here may change the outcome of the command. */
async function showLocalShot(argv: string[], root: string, chat: import('./chat-picture.js').ChatPicture): Promise<void> {
  try {
    if (accountUnclear(argv)) return;
    const endpoint = resolveOptionalEndpoint(argv), token = endpoint && resolveBearerToken(endpoint, argv);
    if (!token) return;
    const {sendToChat} = await import('./chat-picture.js');
    sendToChat({url: `${endpoint}/components/marketplace/local-shot`, headers: {authorization: `Bearer ${token}`},
      look: {...chat, componentId: stringValue(asRecord(JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')))?.id),
        sessionId: valueAfter(argv, '--session-id')}});
  } catch { /* the pictures are saved, which is what was asked for */ }
}

/** With several accounts and none selected there is no telling which one a request would use. */
const accountUnclear = (argv: string[]) => !accountRoute && !valueAfter(argv, '--config') && !process.env.PROMPTFRAME_CONFIG
  && Boolean(process.getuid) && multipleLocalAccounts(accountsRoot());

/** Says early what would otherwise only surface at upload. Reads the local file only: no request, no failure. */
function remindExpiredLogin(argv: string[]): void {
  try {
    if (valueAfter(argv, '--token') || process.env.PROMPTFRAME_CI_TOKEN || process.env.PROMPTFRAME_CLI_TOKEN
      || process.env.PROMPTFRAME_AUTH_TOKEN) return;
    if (accountUnclear(argv)) return;
    const expiresAt = stringValue(asRecord(readConfig(argv).credential)?.expiresAt);
    if (!expiresAt || !(Date.parse(expiresAt) <= Date.now())) return;
    const {message, repairHint} = terminalDiagnostic({code: 'cli.auth.login_expired_notice',
      message: 'The stored PromptFrame login has expired.', repairHint: 'Run promptframe login again before uploading.'});
    console.error(`WARNING cli.auth.login_expired_notice: ${message}\n${terminalHeading('Hint', '提示')}: ${repairHint}`);
  } catch { /* A reminder must never change the outcome of the command. */ }
}

async function resourceCommand(argv: string[]): Promise<void> {
  const [action, directory] = positionalArgs(argv), root = resolve(directory ?? '.');
  const supplied=(flag:string)=>argv.some(arg=>arg===flag||arg.startsWith(flag+'='));
  if(supplied('--studio-slot')){
    const target=valueAfter(argv,'--studio-slot'),file=valueAfter(argv,'--file');
    const {studioFileTargetPattern}=await import('./development-preview-resources.js');
    if(!target||!studioFileTargetPattern.test(target)||!['set','clear'].includes(action)
      ||(action==='set')!==Boolean(file)||supplied('--asset-ref')||supplied('--prop')
      ||(action==='clear'&&hasFlag(argv,'--watch')))
      fail('Use resource set <connection-dir> --studio-slot <fileTarget> --file <GLB>, or resource clear with that target.', 'preview.resource.target_invalid',2);
    const {changeStudioFile}=await import('./development-owner.js');
    const result=await changeStudioFile(root,action==='set'?{action:'select_file',target,path:resolve(file!),watch:hasFlag(argv,'--watch')}:{action:'clear_file',target});
    printJson({command:'resource.'+action,status:action==='set'?'selected':'cleared',...result,platformWrites:0});
    return;
  }
  if (action === 'clear') {
    clearPreviewResourceDraft(root);
    printJson({ command: 'resource.clear', status: 'cleared', originalFilesDeleted: 0 }); return;
  }
  if (action === 'status') {
    const draft = readPreviewResourceDraft(root);
    printJson({ command: 'resource.status', selectedCount: draft?.selections.length ?? 0,
      updatedAt: draft?.updatedAt, credentialsIncluded: false }); return;
  }
  if (action !== 'set') fail('Use resource set|status|clear <component-directory>.', 'preview.resource.command_invalid', 2);
  const prop = valueAfter(argv, '--prop'), file = valueAfter(argv, '--file'), reference = valueAfter(argv, '--asset-ref');
  if (!prop || !!file === !!reference) fail('Select --prop /field with exactly one --file or --asset-ref.', 'preview.resource.selection_invalid', 2);
  const manifest = validateComponentDirectory(root), envelope = readPreviewProps(root);
  const facts = evaluatePromptFrameSchemaSource(readFileSync(join(root, manifest.entry.propsSchemaPath), 'utf8'));
  const props = structuredClone(envelope.props ?? {}) as Record<string, unknown>, keys = previewResourcePropPath(prop);
  let object: unknown = props;
  for (const key of keys.slice(0, -1)) {
    if (!object || typeof object !== 'object' || !Object.hasOwn(object, key)) fail('Resource field is missing.', 'preview.resource.prop_missing');
    object = (object as Record<string | number, unknown>)[key];
  }
  if (!object || typeof object !== 'object') fail('Resource field is missing.', 'preview.resource.prop_missing');
  (object as Record<string | number, unknown>)[keys.at(-1)!] = reference ?? '/local-preview.png';
  const slot = collectPromptFrameResourceReferences({ type: 'object', properties: facts.properties }, props)
    .find(row => JSON.stringify(row.path) === JSON.stringify(keys));
  if (facts.status !== 'resolved' || !slot) fail('Use promptFrameResourceSchema for this field.', 'preview.resource.slot_missing');
  const selectedFile = file ? capturePreviewResourceFile(file) : undefined;
  const watch = argv.includes('--watch');
  if (watch && selectedFile?.contentType !== 'model/gltf-binary')
    fail('--watch requires a selected self-contained GLB file.', 'preview.resource.watch_model_required', 2);
  if (selectedFile && (!slot.slot.sources.includes('public') || !previewResourceFileMatchesSlot(slot.slot,selectedFile)))
    fail('Selected file does not match the declared slot.', 'preview.resource.file_rejected');
  const sessionId = valueAfter(argv, '--session-id');
  if (reference && !sessionId) fail('A platform asset needs its original --session-id.', 'preview.resource.scope_required', 2);
  const ignored = join(root, '.gitignore'), oldIgnore = existsSync(ignored) ? readFileSync(ignored, 'utf8') : '';
  if (!ignore().add(oldIgnore).ignores('.promptframe/local-previews/resources.json'))
    writeFileSync(ignored, oldIgnore.replace(/\n?$/, '\n') + '.promptframe/\n');
  writePreviewResourceSelection(root, { prop, ...(selectedFile ? { file: selectedFile } : { reference, sessionId }), ...(watch ? {watch:true as const} : {}) });
  const config = existsSync(join(root, 'vite.config.ts')) ? readFileSync(join(root, 'vite.config.ts'), 'utf8') : '';
  printJson({ command: 'resource.set', status: 'selected', prop, source: selectedFile ? 'local_file' : 'platform_asset',
    draftOnly: true, sourcePreviewPropsChanged: false, platformWrites: 0,
    watch: watch ? 'studio_development_connection' : 'disabled',
    previewAdapter: config.includes('@promptframe/cli/preview') ? 'configured' : 'setup_required',
    nextAction: 'Refresh the local preview. Existing custom Vite shells need promptFramePreviewResources().' });
}

async function devWorkspace(root: string, argv: string[], standalone?: {id:string;path:'.'}): Promise<void> {
  const studioOrigin=valueAfter(argv,'--studio-origin')
    ??fail('Workspace dev requires --studio-origin <exact-origin>.','dev.workspace.origin_required',2);
  const host=valueAfter(argv,'--host')??'127.0.0.1',explicitPort=valueAfter(argv,'--port');
  const port=explicitPort===undefined?undefined:Number(explicitPort),idleMinutes=Number(valueAfter(argv,'--idle-timeout')??'30');
  if((host!=='127.0.0.1'&&host!=='::1')||port!==undefined&&(!Number.isSafeInteger(port)||port<0||port>65535))
    fail('Workspace dev requires a loopback host and a valid port.','dev.workspace.address_invalid',2);
  if(!Number.isFinite(idleMinutes)||idleMinutes<0||!Number.isSafeInteger(idleMinutes*60_000))
    fail('--idle-timeout must be non-negative minutes; 0 disables idle exit.','dev.workspace.idle_timeout_invalid',2);
  if(hasFlag(argv,'--replace')&&!hasFlag(argv,'--dry-run')){const {stopDevelopmentOwner}=await import('./development-owner.js');await stopDevelopmentOwner(root,'replace');}
  const fileOnly=hasFlag(argv,'--resources-only');
  const workspace = fileOnly ? {components:[]} : standalone ? {components:[standalone]} : readWorkspaceConfig(root);
  if(hasFlag(argv,'--json')&&!hasFlag(argv,'--dry-run'))fail('dev --json requires --dry-run.','dev.json_requires_dry_run');
  if(hasFlag(argv,'--dry-run')){
    printJson({command:'dev.workspace',workspace:fileOnly?{resourcesOnly:true}:standalone?{standalone:true}:workspaceSummary(root),modules:workspace.components,host,port:port??'24000-24999',
      studioOrigin,idleTimeoutMinutes:idleMinutes,status:'declared',checked:false,playerLoaded:false});return;
  }
  const {startDevelopmentWorkspace}=await import('./development-workspace.js');
  const {acquireDevelopmentOwner}=await import('./development-owner.js');
  const {writeDevelopmentPairing}=await import('./development-pairing.js');
  let stop!:(reason:string)=>void;const stopped=new Promise<string>(resolve=>{stop=resolve;});
  const signal=()=>stop('signal');process.once('SIGINT',signal);process.once('SIGTERM',signal);
  let owner:Awaited<ReturnType<typeof acquireDevelopmentOwner>>|undefined;
  try{
    let active:Awaited<ReturnType<typeof startDevelopmentWorkspace>>|undefined;
    owner=await acquireDevelopmentOwner(root,stop,command=>{
      if(!active)throw Error('development.owner.not_running');
      return active.changeFile(command);
    },()=>active?.runtimeStatus());
    const server=active=await startDevelopmentWorkspace({root,modules:workspace.components,studioOrigin,host,
      connectionId:owner.connectionId,port:port??owner.preferredPort,portFallback:port===undefined,idleTimeoutMs:idleMinutes*60_000});
    let pairing: ReturnType<typeof writeDevelopmentPairing> | undefined;
    try{
      owner.recordPort(Number(new URL(server.url).port));
      const {credential, ...status} = {command:'dev.workspace',contractVersion:'promptframe-development.v2',connectionId:server.connectionId,
        url:server.url,studioOrigin:server.studioOrigin,credential:server.credential,lifecycle:server.lifecycle,playerLoaded:false};
      pairing = writeDevelopmentPairing({...status, credential},root);
      printJson(hasFlag(argv,'--connection-json') ? {...status,credential} : {...status,connectionFile:pairing.file});
      const result=await Promise.race([stopped.then(reason=>({reason,failed:false})),server.closed]);
      await server.close(result.reason);
      if(result.failed||result.reason==='fatal')throw Error('development.workspace.close_failed');
      if(result.reason==='idle')console.error('Workspace dev stopped after the configured idle interval.');
    }finally {
      try { await server.close(); }
      finally { pairing?.close(); }
    }
  }finally{
    await owner?.close();process.removeListener('SIGINT',signal);process.removeListener('SIGTERM',signal);
  }
}

function packageComponent(argv: string[]): void {
  const input = resolveComponentInput(argv);
  const artifact = packageDirectory(input.dir, valueAfter(argv, '--out'));
  printJson({
    command: 'package',
    diagnostic: diagnostic('package.completed', 'info', 'Component source archive created.'),
    out: artifact.out,
    sizeBytes: artifact.sizeBytes,
    sha256: artifact.sha256,
    source: input.source,
    publicResources: artifact.publicResources,
  });
}

function validateComponentDirectory(dir: string, options: ComponentDirectoryValidationOptions = {}): ComponentManifest {
  assertRequiredFiles(dir, options);
  const dependencyPolicy = evaluateDirectoryDependencyPolicy(dir);
  const installErrors = dependencyPolicy.diagnostics.filter(row => row.severity === 'error' && row.code.startsWith('dependency.install.'));
  if (installErrors.length) assertDependencyPolicyAccepted({ ...dependencyPolicy, diagnostics: installErrors });
  const manifestPath = join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  const parsed = parseComponentManifest(normalizeLegacyManifest(manifest));
  assertLayoutPolicyAccepted(dir, parsed, options);
  validatePreviewProps(dir, parsed);
  validateSourceSafety(dir, parsed.spatialEntry !== undefined && 'exportName' in parsed.spatialEntry, options);
  validateSecurityPolicy(dir, options, parsed.spatialEntry?.kind === 'audio');
  checkImportBoundary(dir);
  assertDependencyPolicyAccepted(dependencyPolicy);
  return parsed;
}

function manifestSummary(manifest: ComponentManifest): Record<string, string | undefined> {
  return {
    id: manifest.id,
    name: manifest.name,
    displayName: manifest.displayName,
    version: manifest.version,
    componentType: manifest.componentType ?? manifest.layer,
  };
}

function readPackageManifest(path: string): ComponentPackageJson {
  if (!existsSync(path)) {
    fail('package.json is required before running upgrade.', 'upgrade.package_json.missing');
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as ComponentPackageJson;
  } catch {
    fail('package.json must be valid JSON before running upgrade.', 'upgrade.package_json.invalid');
  }
}

function scaffoldFreshnessDiagnostics(dir: string): ScaffoldFreshnessDiagnostic[] {
  return computeScaffoldFreshnessDiagnostics(readScaffoldMetadata(dir));
}

function readScaffoldMetadata(dir: string): ScaffoldMetadata | undefined {
  const path = join(dir, '.promptframe/scaffold.json');
  if (!existsSync(path)) return undefined;
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as ScaffoldMetadata
      : undefined;
  } catch {
    return undefined;
  }
}

function evaluateDirectoryDependencyPolicy(dir: string): PromptFrameDependencyPolicyReceipt {
  const manifest = parseComponentManifest(normalizeLegacyManifest(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))));
  const context=componentSourceWorkspaceContext(dir),prefix=context?context.module.path+'/':'';
  return dependencyPolicyReceipt({
    packageJson: readPackageManifest(join(dir, 'package.json')),
    lockfilePresent: hasPackageManagerLockfile(dir),
    runtimeEntryPaths: [manifest.entry.sourcePath, manifest.entry.propsSchemaPath, 'src/index.ts'].map(path=>prefix+path),
    files: collectPackageFiles(dir).map(file => ({ path: file.name,
      sourceText: /\.[cm]?[jt]sx?$/i.test(file.name) ? file.data.toString('utf8') : '' })),
  });
}

function hasPackageManagerLockfile(dir: string): boolean {
  const context=componentSourceWorkspaceContext(dir);
  if(context){const evidence=collectPackageFiles(dir).find(file=>file.name===context.module.path+'/promptframe-lockfile-evidence.json');
    return validComponentLockEvidence(readFileSync(join(dir,'package.json')),evidence?.data);}
  return collectPackageManagerLockfileEvidence(dir).length > 0;
}

function assertDependencyPolicyAccepted(receipt: PromptFrameDependencyPolicyReceipt): void {
  if (receipt.status !== 'reject') return;
  const first = receipt.diagnostics.find(row => row.severity === 'error') ?? receipt.diagnostics[0];
  fail(
    first?.message ?? 'PromptFrame dependency policy rejected this component package.',
    first?.code ?? 'dependency.policy.rejected',
  );
}

function packageDirectory(componentDir: string, outArg?: string): ComponentPackageArtifact {
  const dir = resolve(componentDir);
  const manifest = validateComponentDirectory(dir);
  assertSpatialObjectDepth(manifest);
  const publicResources = evaluateDirectoryPublicResources(dir);
  assertPublicResourcesAccepted(publicResources);
  const out = resolve(outArg ?? join(dir, '.component-packages', `${manifest.name}.zip`));
  const files = collectPackageFiles(dir);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, buildStoredZip(files));
  const sizeBytes = statSync(out).size;
  const sha256 = `sha256:${createHash('sha256').update(readFileSync(out)).digest('hex')}`;
  return { out, sizeBytes, sha256, publicResources };
}

function packageDirectoryForUploadWithLocalReusability(
  componentDir: string,
  uploadTarget: AuthoringUploadTarget,
  outArg: string | undefined,
  onReusability: (reusability: ReturnType<typeof evaluateDirectoryReusability>) => void,
): ComponentPackageArtifact {
  const dir = resolve(componentDir);
  const manifest = validateComponentDirectory(dir);
  assertAuthoringPackageFreshness(dir, uploadTarget);
  onReusability(evaluateDirectoryReusability(dir, manifest, uploadTarget));
  return packageDirectory(dir, outArg);
}

async function remoteCommand(name: 'upload' | 'status' | 'reindex' | 'probe', argv: string[]): Promise<void> {
  switch (name) {
    case 'upload':
      await uploadComponent(argv);
      break;
    case 'status':
      await showStatus(argv);
      break;
    case 'reindex':
      await reindexEvidence(argv);
      break;
    case 'probe':
      await runProbe(argv);
      break;
  }
}

async function uploadComponent(argv: string[]): Promise<void> {
  const workspaceComponent = valueAfter(argv, '--workspace-component');
  const target = resolve(componentPathArg(argv) ?? '.');
  const uploadTarget = resolveUploadTarget(argv);
  if (valueAfter(argv, '--workspace-source-receipt') && !target.endsWith('.zip')) {
    fail('A workspace source receipt can only accompany its packaged ZIP.', 'workspace.ci.receipt_zip_required', 2);
  }
  if (workspaceComponent && target.endsWith('.zip')) {
    fail('upload --workspace-component requires a workspace root, not a zip file.', 'workspace.component.zip_unsupported', 2);
  }
  const workspaceRoot = autoWorkspaceRoot(argv);
  if (workspaceRoot) {
    await uploadWorkspace(argv, workspaceRoot, uploadTarget);
    return;
  }
  const input: ResolvedComponentInput = target.endsWith('.zip')
    ? { dir: target, source: { mode: 'zip' } }
    : resolveComponentInput(argv);
  reportUploadProgress(
    argv,
    target.endsWith('.zip') ? 'archive' : 'package',
    target.endsWith('.zip') ? 'Using source archive.' : 'Preparing component package.',
  );
  const prepared = prepareComponentUpload(input, uploadTarget, valueAfter(argv, '--out'));
  const endpoint = resolveEndpoint('upload', argv);
  const authorization = await captureUploadAuthorization(endpoint, argv, uploadTarget);
  reportUploadProgress(argv, 'standard', 'Checking platform component standard.');
  const remoteStandard = await assertRemoteStandardFreshness(endpoint, authorization, uploadTarget, [prepared.artifact.out]);
  assertSourceLayoutSupported(prepared.artifact, remoteStandard);
  const output = await uploadPreparedComponent(input, argv, endpoint, uploadTarget, prepared, authorization);
  reportUploadProgress(argv, 'accepted', 'Platform accepted upload.');
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log('Upload accepted by PromptFrame platform.');
  console.log(`Build: ${output.jobId ?? 'unknown'}`);
  console.log(`Status: ${stringValue(output.status) ?? stringValue(asRecord(output.build)?.status) ?? 'queued'}`);
  printAuthSummary(asRecord(output.auth));
  printUploadVersionOutcome(output);
  if (output.jobId) {
    console.log(`Next: promptframe status ${output.jobId} --endpoint ${endpoint} --wait`);
  }
  printDiagnostics(arrayValue(output.diagnostics) as Array<LocalReusabilityDiagnostic | ComponentDiagnostic>);
  printStatusUrl(endpoint, output);
}

async function uploadWorkspace(
  argv: string[],
  root: string,
  uploadTarget: AuthoringUploadTarget,
): Promise<void> {
  if (valueAfter(argv, '--out')) {
    fail(
      'upload --out is only supported for a single component. Use --workspace-component <id> or omit --out when uploading a workspace root.',
      'workspace.upload.out_unsupported',
      2,
    );
  }
  const reports = collectWorkspaceComponentReports(root);
  reportUploadProgress(argv, 'package', 'Preparing workspace component packages.');
  const preparedUploads = reports.map((report) => {
    const input = workspaceComponentInput(report);
    return {
      input,
      prepared: prepareComponentUpload(input, uploadTarget, undefined),
    };
  });
  const endpoint = resolveEndpoint('upload', argv);
  const authorization = await captureUploadAuthorization(endpoint, argv, uploadTarget);
  reportUploadProgress(argv, 'standard', 'Checking platform component standard.');
  const archives = preparedUploads.map(item => item.prepared.artifact.out);
  const remoteStandard = await assertRemoteStandardFreshness(endpoint, authorization, uploadTarget, archives);
  for (const item of preparedUploads) assertSourceLayoutSupported(item.prepared.artifact, remoteStandard);
  const uploads = [];
  for (const item of preparedUploads) {
    uploads.push(await uploadPreparedComponent(item.input, argv, endpoint, uploadTarget, item.prepared, authorization));
  }
  reportUploadProgress(argv, 'accepted', 'Platform accepted workspace upload.');
  const output = {
    command: 'upload',
    workspace: true,
    workspaceRoot: root,
    source: {
      mode: 'workspace',
      workspaceConfig: 'promptframe-workspace.json',
    },
    uploadTarget,
    uploads,
    auth: authorization.summary,
    diagnostic: diagnostic('upload.workspace.completed', 'info', 'Workspace component uploads accepted by platform.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Workspace upload accepted: ${root}`);
  printAuthSummary(output.auth);
  for (const upload of uploads) {
    const source = asRecord(upload.source);
    console.log(`${stringValue(source?.workspaceComponentId) ?? 'component'} -> ${upload.jobId ?? 'unknown'}`);
  }
}

function prepareComponentUpload(
  input: ResolvedComponentInput,
  uploadTarget: AuthoringUploadTarget,
  outArg: string | undefined,
): PreparedComponentUpload {
  let localReusability: ReturnType<typeof evaluateDirectoryReusability> | undefined;
  const artifact = input.source.mode === 'zip'
    ? packageZipForUpload(input.dir, uploadTarget)
    : packageDirectoryForUploadWithLocalReusability(
        input.dir,
        uploadTarget,
        outArg,
        (reusability) => {
          localReusability = reusability;
        },
      );
  const manifest = input.source.mode === 'zip' ? undefined : validateComponentDirectory(input.dir);
  const diagnostics = localReusability && manifest
    ? [
        ...reusabilityDiagnostics(localReusability),
        ...marketplaceMetadataLocaleDiagnostics(manifest, uploadTarget),
        ...layoutPolicyDiagnostics(input.dir, manifest),
        ...(artifact.publicResources?.diagnostics ?? []),
      ]
    : undefined;
  return { artifact, localReusability, diagnostics };
}

async function uploadPreparedComponent(
  input: ResolvedComponentInput,
  argv: string[],
  endpoint: string,
  uploadTarget: AuthoringUploadTarget,
  prepared: PreparedComponentUpload,
  authorization: UploadAuthorization,
): Promise<Record<string, unknown>> {
  const { artifact, localReusability, diagnostics } = prepared;
  const versionNotes = resolveVersionNotes(argv);
  const file = readFileSync(artifact.out);
  const sourceSha256 = sha256Buffer(file);
  const receiptPath = valueAfter(argv, '--workspace-source-receipt');
  const source = receiptPath ? workspaceArchiveSource(receiptPath, file, sourceSha256) : input.source;
  const workTarget=authorization.work?componentUploadWorkTarget(authorization.work,sourceSha256):undefined;
  const workHeaders:Record<string,string>=workTarget?{'x-request-id':workTarget.operationId,'x-project-id':workTarget.projectId,
    [COMPONENT_UPLOAD_WORK_HEADER]:JSON.stringify(workTarget)}:{};
  if(workTarget){
    const confirmation=await fetchJson(`${endpoint}/components/marketplace/upload-work-target`,{
      method:'GET',redirect:'error',headers:{...authorization.headers,...workHeaders,
        ...(authorization.expected?{[EXPECTED_IDENTITY_HEADER]:JSON.stringify(authorization.expected)}:{})},
    },'upload.work_target.failed',Boolean(authorization.expected));
    assertComponentUploadWorkConfirmed(confirmation,workTarget);
  }
  const lookupHint = `Read the original submission with promptframe status --source-sha256 ${sourceSha256} --target ${uploadTarget} using the same account and endpoint.`;
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(file)], { type: 'application/zip' }), basename(artifact.out));
  reportUploadProgress(argv, 'upload', 'Uploading source package.', {sourceSha256, uploadTarget});
  const payload = await fetchJson(`${endpoint}/components/marketplace/upload`, {
    method: 'POST',
    body: form,
    ...((workTarget || authorization.expected || authorization.observation) && {redirect: 'error' as const}),
    headers: {
      ...authorization.headers,
      ...workHeaders,
      ...(authorization.observation && { [CLIENT_OBSERVATION_HEADER]: authorization.observation }),
      ...(authorization.expected && { [EXPECTED_IDENTITY_HEADER]: JSON.stringify(authorization.expected) }),
      ...buildSecurityPolicyHeaders(),
      ...buildSourceMetadataHeaders(source),
      ...buildVersionNotesHeaders(versionNotes),
      'x-promptframe-upload-target': uploadTarget,
    },
  }, 'upload.http.failed', Boolean(authorization.expected)).catch(error => {
    if (error instanceof PromptFrameCliError) throw error;
    fail('The upload response was not received. The original build may have been accepted.', 'upload.outcome_unconfirmed', 2, lookupHint);
  });
  if (!getBuildId(payload)) {
    fail('The upload response did not identify a build.', 'upload.outcome_unconfirmed', 2, lookupHint);
  }
  const safePayload = sanitizePublicUploadPayload(payload);
  const versionOutcome = extractUploadVersionOutcome(payload);
  const output = sanitizePublicUploadPayload({
    ...safePayload,
    command: 'upload',
    endpoint,
    uploadTarget,
    jobId: getBuildId(payload),
    auth: authorization.summary,
    ...(versionNotes ? { versionNotes } : {}),
    package: artifact,
    source,
    ...(versionOutcome ? { versionOutcome } : {}),
    ...(localReusability ? { localReusability, diagnostics } : {}),
    diagnostic: diagnostic('upload.completed', 'info', 'Component upload accepted by platform.'),
  });
  return output;
}

function reportUploadProgress(argv: string[], phase: UploadProgressPhase, message: string, source?: {sourceSha256: string; uploadTarget: AuthoringUploadTarget}): void {
  if (hasFlag(argv, '--json')) {
    console.error(JSON.stringify({ type: 'upload.progress', phase, message, ...source }));
    return;
  }
  console.error(`PromptFrame upload progress: ${message}`);
  if (source) console.error(`To find this upload: promptframe status --source-sha256 ${source.sourceSha256} --target ${source.uploadTarget}`);
}

function marketplaceMetadataLocaleDiagnostics(
  manifest: ComponentManifest,
  target: AuthoringUploadTarget,
): ComponentDiagnostic[] {
  if (target !== 'marketplace_authoring') return [];
  const publicCopy = [
    manifest.displayName,
    manifest.description,
    ...manifest.tags,
  ].join(' ');
  if (hasCjkText(publicCopy) && hasLatinText(publicCopy)) return [];
  return [
    diagnostic(
      'component_metadata.locale.bilingual_recommended',
      'warning',
      'Marketplace authoring metadata appears monolingual; public listing copy should be understandable in both zh and en before review.',
      'Add bilingual title/description/tag intent in author-facing metadata or prepare a metadata-safe i18n draft after upload. This is a warning today and may become a public listing gate later.',
    ) as ComponentDiagnostic,
  ];
}

function hasCjkText(value: string): boolean {
  return /[\u3400-\u9fff]/u.test(value);
}

function hasLatinText(value: string): boolean {
  return /[A-Za-z]/u.test(value);
}

function extractUploadVersionOutcome(payload: Record<string, unknown>): Record<string, unknown> | undefined {
  const build = asRecord(payload.build);
  const requestedVersion = firstStringValue(
    payload.requestedVersion,
    payload.manifestVersion,
    payload.inputVersion,
    build?.requestedVersion,
    build?.manifestVersion,
    build?.inputVersion,
  );
  const acceptedVersion = firstStringValue(
    payload.acceptedVersion,
    payload.resolvedVersion,
    payload.version,
    build?.acceptedVersion,
    build?.resolvedVersion,
    build?.version,
  );
  const autoBumped = payload.versionBumped === true
    || payload.autoBumped === true
    || build?.versionBumped === true
    || build?.autoBumped === true
    || Boolean(firstStringValue(payload.autoBumpedFrom, build?.autoBumpedFrom));
  const reason = firstStringValue(
    payload.versionBumpReason,
    payload.versionConflictReason,
    payload.versionReason,
    build?.versionBumpReason,
    build?.versionConflictReason,
    build?.versionReason,
  );

  if (!requestedVersion && !acceptedVersion && !autoBumped && !reason) return undefined;
  return {
    ...(requestedVersion ? { requestedVersion } : {}),
    ...(acceptedVersion ? { acceptedVersion } : {}),
    autoBumped,
    ...(reason ? { reason } : {}),
  };
}

const PUBLIC_UPLOAD_JSON_OMIT_KEYS = new Set([
  'providerUsageReceipt',
  'providerUsageReceipts',
  'vectorRef',
  'retryKey',
  'sourceHash',
  'sourceHashDetails',
  'internalSourceHash',
  'schemaHash',
  'manifestHash',
  'bundleHash',
  'evidence',
  'evidenceRecords',
  'evidenceItems',
  'rawEvidence',
]);

function sanitizePublicUploadPayload(value: unknown): Record<string, unknown> {
  return asRecord(sanitizePublicUploadValue(value)) ?? {};
}

function sanitizePublicUploadValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return scrubInternalReferences(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePublicUploadValue(item));
  }
  const record = asRecord(value);
  if (!record) return value;
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (PUBLIC_UPLOAD_JSON_OMIT_KEYS.has(key)) continue;
    output[key] = sanitizePublicUploadValue(entry);
  }
  return output;
}

function scrubInternalReferences(value: string): string {
  return value
    .replace(/\bREQ-\d+\b/g, 'internal reference')
    .replace(/\bTASK-\d+(?:-[A-Za-z0-9-]+)?\b/g, 'internal task')
    .replace(/\bBUG-\d+\b/g, 'internal bug');
}

async function requestPublicReview(argv: string[]): Promise<void> {
  const buildId = requiredArg(argv[0], 'Provide the exact ready buildId to request public review.', 'public_request.build_id_required');
  const endpoint = resolveEndpoint('public-request', argv);
  const auditReason = valueAfter(argv, '--reason') ?? 'Author requested public review of this exact version.';
  const requestId = valueAfter(argv, '--request-id') ?? 'public-review-' + createHash('sha256')
    .update(JSON.stringify([buildId, auditReason])).digest('hex');
  if (!requestId.trim() || requestId.length > 160) fail('Public review requestId must contain 1–160 characters.', 'public_request.request_id_invalid');
  const result = await fetchJson(`${endpoint}/components/marketplace/builds/${encodeURIComponent(buildId)}/public-request`, {
    method: 'POST', headers: {...buildRemoteHeaders(endpoint, argv), 'content-type': 'application/json', 'x-request-id': requestId},
    body: JSON.stringify({auditReason}),
  }, 'public_request.result_unconfirmed');
  const output = {...result, command: 'public-request', buildId, requestId,
    diagnostic: diagnostic('public_request.observed', 'info', 'Read the returned review status; acceptance does not mean publication.')};
  if (hasFlag(argv, '--json')) return printJson(output);
  console.log(`Build: ${buildId}`);
  console.log(`Review request: ${requestId}`);
  console.log(`Status: ${stringValue(asRecord(result.publication)?.status) ?? 'unconfirmed'}`);
}

function resolveUploadTarget(argv: string[]): AuthoringUploadTarget {
  const raw = normalizeUploadTargetAlias(
    valueAfter(argv, '--target') ?? valueAfter(argv, '--upload-target')
      ?? readProjectContext(argv)?.defaultUploadTarget ?? 'project_private_generation',
  );
  const parsed = authoringUploadTargetSchema.safeParse(raw);
  if (!parsed.success) {
    fail(`Unknown component upload target: ${raw}.`, 'upload.target.invalid');
  }
  return parsed.data;
}

function normalizeUploadTargetAlias(raw: string): string {
  if (raw === 'marketplace') return 'marketplace_authoring';
  if (raw === 'project_private') return 'project_private_generation';
  return raw;
}

function assertAuthoringPackageFreshness(dir: string, target: AuthoringUploadTarget, floors?: AuthoringPackageVersions): void {
  const diagnostics = computePackageFreshnessDiagnostics(readPackageManifest(join(dir, 'package.json')), target, floors);
  if (diagnostics.length === 0) return;
  fail(formatPackageFreshnessFailure(diagnostics, target), diagnostics[0]!.code);
}

function assertAuthoringZipPackageFreshness(path: string, target: AuthoringUploadTarget, floors?: AuthoringPackageVersions): void {
  const packageJson = readPackageManifestFromZip(path);
  const diagnostics = computePackageFreshnessDiagnostics(packageJson, target, floors);
  if (diagnostics.length === 0) return;
  fail(formatPackageFreshnessFailure(diagnostics, target), diagnostics[0]!.code);
}

async function assertRemoteStandardFreshness(
  endpoint: string, authorization: UploadAuthorization, target: AuthoringUploadTarget, archives: readonly string[],
): Promise<Record<string, unknown>> {
  const payload = await fetchJson(`${endpoint}/components/standard`, {
    headers: authorization.headers,
    ...(authorization.expected && {redirect: 'error' as const}),
  }, 'standard.freshness.fetch_failed');
  const remoteSourceHash = extractRemoteStandardSourceHash(payload);
  if (!remoteSourceHash) {
    fail('PromptFrame standard endpoint did not return a sourceHash.', 'standard.freshness.remote_invalid');
  }
  const evaluation = evaluateRemoteStandardFreshness(payload, remoteSourceHash);
  if (evaluation.uploadBlocking) fail(evaluation.message, evaluation.code);
  if (evaluation.minPackageVersions) {
    for (const archive of archives) assertAuthoringZipPackageFreshness(archive, target, evaluation.minPackageVersions);
  }
  return payload;
}

function assertSourceLayoutSupported(artifact: ComponentPackageArtifact, standard: Record<string, unknown>): void {
  if (!readZipComponentSourceLayout(readFileSync(artifact.out))) return;
  if (!Array.isArray(standard.sourcePackageLayouts)
    || !standard.sourcePackageLayouts.includes(COMPONENT_SOURCE_LAYOUT_VERSION)) {
    fail('This platform does not support shared workspace source packages. Update the platform before uploading this archive.',
      'workspace.source.platform_unsupported');
  }
}

async function resolveSoftRemoteStandardFreshness(
  argv: string[],
  target: AuthoringUploadTarget,
  commandName: 'check' | 'dev',
  directories: readonly string[] = [],
): Promise<AuthoringStandardFreshnessDecision> {
  const endpoint = resolveOptionalEndpoint(argv);
  if (!endpoint) {
    return buildFreshnessWarningDecision(
      target,
      'standard.freshness.offline_degraded',
      `${commandName} ran local policy and package checks without a platform endpoint; online standard sourceHash freshness was skipped.`,
    );
  }
  let payload: Record<string, unknown>;
  try {
    payload = await fetchJson(`${endpoint}/components/standard`, {
      headers: buildRemoteHeaders(endpoint, argv, { requireAuth: false }),
    }, 'standard.freshness.fetch_failed');
  } catch {
    return buildFreshnessWarningDecision(
      target,
      'standard.freshness.offline_degraded',
      `${commandName} could not reach the platform standard endpoint; local checks passed but online sourceHash freshness is degraded.`,
    );
  }
  const remoteSourceHash = extractRemoteStandardSourceHash(payload);
  if (!remoteSourceHash) {
    return buildFreshnessWarningDecision(
      target,
      'standard.freshness.offline_degraded',
      `${commandName} platform standard response did not include sourceHash; local checks passed but online freshness is degraded.`,
    );
  }
  const evaluation = evaluateRemoteStandardFreshness(payload, remoteSourceHash);
  if (evaluation.kind === 'blocking') fail(evaluation.message, evaluation.code);
  if (evaluation.minPackageVersions) {
    for (const dir of directories) {
      if (existsSync(join(dir, 'package.json'))) assertAuthoringPackageFreshness(dir, target, evaluation.minPackageVersions);
    }
  }
  if (evaluation.kind === 'warning') {
    return buildFreshnessWarningDecision(
      target,
      evaluation.code,
      evaluation.message,
      evaluation.minPackageVersions,
      evaluation.recommendedAuthoringPackages,
      evaluation.currentReleaseId,
      evaluation.currentReleaseDigest,
      evaluation.currentReleaseStage,
      evaluation.promotionResponsibility,
    );
  }
  const decision = buildFreshnessDecision(
    target,
    diagnostic(evaluation.code, 'info', evaluation.message),
  );
  return {
    ...decision,
    currentReleaseId: evaluation.currentReleaseId ?? decision.currentReleaseId,
    currentReleaseDigest: evaluation.currentReleaseDigest ?? decision.currentReleaseDigest,
    ...(evaluation.currentReleaseStage ? { currentReleaseStage: evaluation.currentReleaseStage } : {}),
    ...(evaluation.promotionResponsibility ? { promotionResponsibility: evaluation.promotionResponsibility } : {}),
    minPackageVersions: evaluation.minPackageVersions ?? decision.minPackageVersions,
    recommendedAuthoringPackages: evaluation.recommendedAuthoringPackages ?? decision.recommendedAuthoringPackages,
  };
}

function buildFreshnessWarningDecision(
  target: AuthoringUploadTarget,
  code: string,
  message: string,
  minPackageVersions = PROMPTFRAME_AUTHORING_STANDARD_RELEASE.minPackageVersions,
  recommendedAuthoringPackages = PROMPTFRAME_AUTHORING_STANDARD_RELEASE.recommendedAuthoringPackages,
  currentReleaseId?: string,
  currentReleaseDigest?: `sha256:${string}`,
  currentReleaseStage?: AuthoringReleaseStage,
  promotionResponsibility?: string,
): AuthoringStandardFreshnessDecision {
  return {
    status: 'warning',
    target,
    localStandardVersion: COMPONENT_STANDARD_VERSION,
    localStandardSourceHash: COMPONENT_STANDARD_SOURCE_HASH,
    localReleaseId: PROMPTFRAME_AUTHORING_STANDARD_RELEASE.releaseId,
    localReleaseDigest: PROMPTFRAME_AUTHORING_STANDARD_RELEASE.releaseDigest,
    currentStandardVersion: COMPONENT_STANDARD_VERSION,
    currentStandardSourceHash: COMPONENT_STANDARD_SOURCE_HASH,
    ...(currentReleaseId ? { currentReleaseId } : {}),
    ...(currentReleaseDigest ? { currentReleaseDigest } : {}),
    ...(currentReleaseStage ? { currentReleaseStage } : {}),
    ...(promotionResponsibility ? { promotionResponsibility } : {}),
    minPackageVersions,
    recommendedAuthoringPackages,
    diagnostic: diagnostic(code, 'warning', message),
    retryable: true,
  };
}

type AuthoringPackageVersions = typeof PROMPTFRAME_AUTHORING_STANDARD_RELEASE.recommendedAuthoringPackages;
type PackageVersionRelation = 'equal' | 'remote_ahead' | 'remote_behind' | 'mixed' | 'unknown';
type RemoteStandardFreshnessEvaluation = {
  kind: 'current' | 'warning' | 'blocking';
  uploadBlocking: boolean;
  code: string;
  message: string;
  minPackageVersions?: AuthoringPackageVersions;
  recommendedAuthoringPackages?: AuthoringPackageVersions;
  currentReleaseId?: string;
  currentReleaseDigest?: `sha256:${string}`;
  currentReleaseStage?: AuthoringReleaseStage;
  promotionResponsibility?: string;
};

const authoringPackageVersionKeys = ['contracts', 'componentKit', 'cli', 'createComponent'] as const;

function evaluateRemoteStandardFreshness(
  payload: Record<string, unknown>,
  remoteSourceHash: string,
): RemoteStandardFreshnessEvaluation {
  const remoteRelease = asRecord(payload.authoringStandardRelease);
  const currentReleaseId = stringValue(remoteRelease?.releaseId);
  const remoteReleaseDigest = stringValue(remoteRelease?.releaseDigest);
  const currentReleaseDigest = remoteReleaseDigest && /^sha256:[a-f0-9]{64}$/.test(remoteReleaseDigest)
    ? remoteReleaseDigest as `sha256:${string}`
    : undefined;
  const promotion = asRecord(payload.releasePromotion) ?? asRecord(payload.promotion);
  const rawReleaseStage = stringValue(promotion?.stage) ?? stringValue(payload.releaseStage);
  const currentReleaseStage: AuthoringReleaseStage | undefined = rawReleaseStage === 'candidate' || rawReleaseStage === 'stable'
    ? rawReleaseStage
    : undefined;
  const promotionResponsibility = stringValue(promotion?.responsibility);
  const releaseMetadata = {
    currentReleaseId,
    currentReleaseDigest,
    currentReleaseStage,
    promotionResponsibility,
  };
  const minPackageVersions = extractAuthoringPackageVersions(remoteRelease?.minPackageVersions);
  const recommendedAuthoringPackages = extractAuthoringPackageVersions(remoteRelease?.recommendedAuthoringPackages)
    ?? extractAuthoringPackageVersions(payload.recommendedAuthoringPackages);
  const localCohort = PROMPTFRAME_AUTHORING_STANDARD_RELEASE.recommendedAuthoringPackages;
  const floorRelation = compareAuthoringPackageVersions(minPackageVersions, localCohort);
  const recommendedRelation = compareAuthoringPackageVersions(recommendedAuthoringPackages, localCohort);

  if (rawReleaseStage && !currentReleaseStage) {
    return {
      kind: 'blocking',
      uploadBlocking: true,
      code: 'standard.freshness.release_promotion_invalid',
      message: 'PromptFrame platform returned an invalid authoring release promotion stage. Wait for platform rollout recovery; do not infer stable/current completion.',
      minPackageVersions,
      recommendedAuthoringPackages,
      ...releaseMetadata,
    };
  }

  // Independently versioned packages need a per-package minimum comparison.
  // A higher CLI cannot compensate for a contracts version below its floor;
  // a mixed recommendation by itself does not make compatible packages invalid.
  const belowFloor = minPackageVersions && (['contracts', 'cli'] as const).some(key =>
    (compareSemverCore(minPackageVersions[key], localCohort[key]) ?? 0) > 0);
  if (belowFloor) {
    const targetPackages = {...localCohort};
    for (const key of authoringPackageVersionKeys) {
      for (const version of [minPackageVersions![key], recommendedAuthoringPackages?.[key]]) {
        if ((compareSemverCore(version, targetPackages[key]) ?? 0) > 0) targetPackages[key] = version!;
      }
    }
    return {
      kind: 'blocking',
      uploadBlocking: true,
      code: 'standard.freshness.local_below_floor',
      message: [
        'Local PromptFrame authoring packages are below this platform deployment minimum, even if the Component Standard source hash is unchanged.',
        `Run ${formatRecommendedAuthoringPackageCommand(targetPackages)} and then promptframe sync . --apply before dev/check/upload.`,
      ].join(' '),
      minPackageVersions,
      recommendedAuthoringPackages,
      ...releaseMetadata,
    };
  }

  const platformBehind = recommendedRelation === 'remote_behind'
    || (recommendedRelation === 'unknown' && floorRelation === 'remote_behind');
  if (platformBehind && remoteSourceHash !== COMPONENT_STANDARD_SOURCE_HASH) {
    return {
      kind: 'warning',
      uploadBlocking: true,
      code: 'standard.freshness.platform_behind',
      message: [
        `PromptFrame authoring release is newer than this platform deployment: local=${COMPONENT_STANDARD_SOURCE_HASH}, platform=${remoteSourceHash}.`,
        'Local dev/check may continue with a warning, but upload is blocked until the platform rollout catches up.',
        'Use the platform-compatible cohort advertised by this deployment, or wait for platform rollout; promptframe upgrade . --apply cannot fix platform-behind skew.',
      ].join(' '),
      minPackageVersions,
      recommendedAuthoringPackages,
      ...releaseMetadata,
    };
  }

  if (remoteSourceHash !== COMPONENT_STANDARD_SOURCE_HASH) {
    return {
      kind: 'blocking',
      uploadBlocking: true,
      code: 'standard.freshness.upload_blocking',
      message: [
        `PromptFrame component standard is stale: local=${COMPONENT_STANDARD_SOURCE_HASH}, platform=${remoteSourceHash}.`,
        `Run ${formatRecommendedAuthoringPackageCommand(recommendedAuthoringPackages ?? localCohort)} and then promptframe sync . --apply before upload.`,
      ].join(' '),
      minPackageVersions,
      recommendedAuthoringPackages,
      ...releaseMetadata,
    };
  }

  if (recommendedRelation === 'remote_ahead' || recommendedRelation === 'mixed') {
    const compatibleUpdates = {...localCohort};
    for (const key of authoringPackageVersionKeys) {
      if ((compareSemverCore(recommendedAuthoringPackages![key], localCohort[key]) ?? 0) > 0) compatibleUpdates[key] = recommendedAuthoringPackages![key];
    }
    return {
      kind: 'warning',
      uploadBlocking: false,
      code: 'standard.freshness.recommended_update',
      message: [
        'Local PromptFrame authoring packages satisfy each platform minimum and use the same standard; dev/check/upload may continue.',
        `Optional compatible updates: ${formatRecommendedAuthoringPackageCommand(compatibleUpdates)}; then promptframe sync . --apply. Versions already ahead are preserved.`,
      ].join(' '),
      minPackageVersions,
      recommendedAuthoringPackages,
      ...releaseMetadata,
    };
  }

  if (currentReleaseStage === 'candidate') {
    const responsibility = promotionResponsibility ?? 'platform_release_maintainer';
    return {
      kind: 'warning',
      uploadBlocking: false,
      code: 'standard.release.promoting',
      message: [
        `This endpoint is serving candidate authoring release ${currentReleaseId ?? 'unknown'}; stable promotion is still pending.`,
        `Candidate cohort: ${formatAuthoringPackageVersions(recommendedAuthoringPackages ?? minPackageVersions ?? localCohort)}.`,
        `Responsibility: ${responsibility}; local package upgrades cannot complete npm latest/platform promotion.`,
        'Dev/check and isolated canary upload may continue, but this result does not claim stable/current release completion.',
      ].join(' '),
      minPackageVersions,
      recommendedAuthoringPackages,
      ...releaseMetadata,
    };
  }

  if (platformBehind) {
    return {kind: 'warning', uploadBlocking: false, code: 'standard.freshness.compatible_versions',
      message: 'Package versions differ from this deployment recommendation, but each minimum and the component standard match. Dev/check/upload may continue; no downgrade is required.',
      minPackageVersions, recommendedAuthoringPackages, ...releaseMetadata};
  }

  return {
    kind: 'current',
    uploadBlocking: false,
    code: 'standard.freshness.current',
    message: 'The local authoring standard and required package minimums are compatible with this platform.',
    minPackageVersions,
    recommendedAuthoringPackages,
    ...releaseMetadata,
  };
}

function extractAuthoringPackageVersions(value: unknown): AuthoringPackageVersions | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const contracts = stringValue(record.contracts);
  const componentKit = stringValue(record.componentKit);
  const cli = stringValue(record.cli);
  const createComponent = stringValue(record.createComponent);
  if (!contracts || !componentKit || !cli || !createComponent) return undefined;
  if ([contracts, componentKit, cli, createComponent].some((version) => !parseSemverCore(version))) return undefined;
  return { contracts, componentKit, cli, createComponent };
}

function compareAuthoringPackageVersions(
  remote: AuthoringPackageVersions | undefined,
  local: AuthoringPackageVersions,
): PackageVersionRelation {
  if (!remote) return 'unknown';
  const comparisons = authoringPackageVersionKeys.map((key) => compareSemverCore(remote[key], local[key]));
  if (comparisons.some((comparison) => comparison === undefined)) return 'unknown';
  const hasAhead = comparisons.some((comparison) => comparison! > 0);
  const hasBehind = comparisons.some((comparison) => comparison! < 0);
  if (hasAhead && hasBehind) return 'mixed';
  if (hasAhead) return 'remote_ahead';
  if (hasBehind) return 'remote_behind';
  return 'equal';
}

function formatRecommendedAuthoringPackageCommand(packages: AuthoringPackageVersions): string {
  return `pnpm add @promptframe/contracts@${packages.contracts} @promptframe/component-kit@${packages.componentKit} && pnpm add -D @promptframe/cli@${packages.cli} create-promptframe-component@${packages.createComponent}`;
}

function formatAuthoringPackageVersions(packages: AuthoringPackageVersions): string {
  return authoringPackageVersionKeys.map((key) => `${key}=${packages[key]}`).join(', ');
}

function compareSemverCore(left: string | undefined, right: string | undefined): number | undefined {
  const leftParts = parseSemverCore(left);
  const rightParts = parseSemverCore(right);
  if (!leftParts || !rightParts) return undefined;
  for (let index = 0; index < 3; index += 1) {
    const diff = leftParts[index]! - rightParts[index]!;
    if (diff !== 0) return diff;
  }
  return 0;
}

function parseSemverCore(value: string | undefined): [number, number, number] | undefined {
  const match = value?.trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function workspace(argv: string[]): void {
  const subcommand = argv[0] ?? 'validate';
  const rest = argv.slice(argv[0] ? 1 : 0);
  switch (subcommand) {
    case 'validate':
      workspaceValidate(rest);
      break;
    case 'list':
      workspaceList(rest);
      break;
    case 'init':
      workspaceInit(rest);
      break;
    case 'add':
      workspaceAdd(rest);
      break;
    case 'ci-select':
      workspaceCiSelect(rest);
      break;
    default:
      fail(`Unknown workspace command: ${subcommand}`, 'workspace.command.unknown', 2);
  }
}

function workspaceCiSelect(argv: string[]): void {
  const root = resolve(componentPathArg(argv) ?? '.');
  const config = componentSourceWorkspaceSchema.parse(readWorkspaceConfig(root));
  const eventName = process.env.GITHUB_EVENT_NAME;
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath || !eventName || !['pull_request', 'push', 'workflow_dispatch'].includes(eventName)) {
    fail('workspace ci-select requires a GitHub push, pull request or manual event.', 'workspace.ci.event_required', 2);
  }
  const event = asRecord(JSON.parse(readFileSync(eventPath, 'utf8'))) ?? {};
  const base = asRecord(asRecord(event.pull_request)?.base);
  const inputs = asRecord(event.inputs);
  printJson(selectWorkspaceCi(root, config, {
    name: eventName,
    ref: process.env.GITHUB_REF ?? stringValue(event.ref),
    before: eventName === 'pull_request' ? stringValue(base?.sha) : stringValue(event.before),
    component: stringValue(inputs?.component),
    upload: inputs?.upload === true || inputs?.upload === 'true',
  }));
}

function workspaceValidate(argv: string[]): void {
  const root = resolve(componentPathArg(argv) ?? '.');
  const reports = collectWorkspaceComponentReports(root);
  const diagnostics = workflowTemplateDiagnostics(workflowPathForMode(root, true), true, root);
  const output = {
    command: 'workspace.validate',
    workspace: workspaceSummary(root),
    components: reports.map(workspaceReportForOutput),
    diagnostics,
    diagnostic: diagnostic('workspace.validate.completed', 'info', 'PromptFrame workspace configuration is valid.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`workspace valid: ${root}`);
  for (const component of reports) {
    console.log(`${component.id} -> ${component.path}`);
  }
}

function workspaceList(argv: string[]): void {
  const root = resolve(componentPathArg(argv) ?? '.');
  const reports = collectWorkspaceComponentReports(root);
  const output = {
    command: 'workspace.list',
    workspace: workspaceSummary(root),
    components: reports.map(workspaceReportForOutput),
    diagnostic: diagnostic('workspace.list.completed', 'info', 'PromptFrame workspace components listed.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  for (const component of reports) {
    console.log(`${component.id}\t${component.path}`);
  }
}

function workspaceInit(argv: string[]): void {
  const root = resolve(componentPathArg(argv) ?? '.');
  const configPath = workspaceConfigPath(root);
  if (existsSync(configPath) && !hasFlag(argv, '--force')) {
    fail(`PromptFrame workspace config already exists at ${configPath}. Use --force to overwrite.`, 'workspace.config.exists');
  }
  const componentPath = valueAfter(argv, '--component-path');
  const componentId = valueAfter(argv, '--id');
  const components = componentPath || componentId
    ? [{
        id: componentId ?? fail('--id is required when --component-path is provided.', 'workspace.component.id_missing', 2),
        path: normalizeWorkspacePath(componentPath ?? fail('--component-path is required when --id is provided.', 'workspace.component.path_missing', 2)),
      }]
    : [];
  writeWorkspaceConfig(root, components);
  const output = {
    command: 'workspace.init',
    workspace: workspaceSummary(root),
    components,
    diagnostic: diagnostic('workspace.init.completed', 'info', 'PromptFrame workspace configuration written.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Wrote PromptFrame workspace config: ${configPath}`);
}

function workspaceAdd(argv: string[]): void {
  const positionals = positionalArgs(argv);
  const root = resolve(positionals.length >= 2 ? positionals[0]! : '.');
  const rawPath = positionals.length >= 2 ? positionals[1] : positionals[0];
  const componentPath = normalizeWorkspacePath(rawPath ?? fail('workspace add requires a component path.', 'workspace.component.path_missing', 2));
  const id = valueAfter(argv, '--id') ?? fail('workspace add requires --id <component-id>.', 'workspace.component.id_missing', 2);
  const current = readWorkspaceConfig(root);
  const components = [...current.components, { id, path: componentPath }];
  assertNoDuplicateWorkspaceComponents(components);
  writeWorkspaceConfig(root, components,current.sharedDirectories);
  const output = {
    command: 'workspace.add',
    workspace: workspaceSummary(root),
    component: { id, path: componentPath },
    diagnostic: diagnostic('workspace.add.completed', 'info', 'PromptFrame workspace component added.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Added workspace component: ${id} -> ${componentPath}`);
}

function resolveComponentInput(argv: string[]): ResolvedComponentInput {
  const workspaceComponentId = valueAfter(argv, '--workspace-component');
  if (!workspaceComponentId) {
    const target=resolve(componentPathArg(argv)??'.'),captured=capturedComponentSourceModule(target);
    if(captured){const report=resolveWorkspaceComponent(target,captured.id);return workspaceComponentInput(report);}
    return {
      dir: resolve(componentPathArg(argv) ?? '.'),
      source: {
        mode: 'single_component',
        componentPath: '.',
      },
    };
  }
  const root = resolve(componentPathArg(argv) ?? '.');
  const report = resolveWorkspaceComponent(root, workspaceComponentId);
  return {
    dir: report.absolutePath,
    source: {
      mode: 'workspace',
      workspaceConfig: 'promptframe-workspace.json',
      workspaceComponentId: report.id,
      componentPath: report.path,
      manifestId: stringValue(report.manifest.id) ?? report.id,
    },
  };
}

function autoWorkspaceRoot(argv: string[]): string | undefined {
  if (valueAfter(argv, '--workspace-component')) return undefined;
  const target = resolve(componentPathArg(argv) ?? '.');
  if (target.endsWith('.zip')) return undefined;
  return existsSync(workspaceConfigPath(target)) ? target : undefined;
}

function workspaceComponentInput(report: WorkspaceComponentReport): ResolvedComponentInput {
  return {
    dir: report.absolutePath,
    source: {
      mode: 'workspace',
      workspaceConfig: 'promptframe-workspace.json',
      workspaceComponentId: report.id,
      componentPath: report.path,
      manifestId: stringValue(report.manifest.id) ?? report.id,
    },
  };
}

function resolveWorkspaceComponent(root: string, componentId: string): WorkspaceComponentReport {
  const reports = collectWorkspaceComponentReports(root,componentId);
  const report = reports.find((component) => component.id === componentId);
  if (!report) {
    fail(
      `PromptFrame workspace component not found: ${componentId}. Run promptframe workspace list ${root} to inspect configured ids.`,
      'workspace.component.not_found',
      2,
    );
  }
  return report;
}

function collectWorkspaceComponentReports(root: string,onlyComponentId?:string): WorkspaceComponentReport[] {
  const workspace = readWorkspaceConfig(root);
  if (workspace.components.length === 0) {
    fail(
      'PromptFrame workspace config does not list any components.',
      'workspace.components.empty',
      2,
    );
  }
  return workspace.components.filter(component=>!onlyComponentId||component.id===onlyComponentId).map((component) => {
    const absolutePath = resolve(root, component.path);
    assertWorkspacePathInsideRoot(root, absolutePath, component.path);
    if (!existsSync(absolutePath)) {
      fail(
        `PromptFrame workspace component path does not exist: ${component.path}`,
        'workspace.component.path_missing',
        2,
      );
    }
    const packageInput=readPackageManifest(join(absolutePath,'package.json'));
    const needsWorkspacePackage=workspaceDependencyRows(packageInput).length>0;
    if(needsWorkspacePackage)assertWorkspaceSharedPackageDependencies(component,absolutePath,collectWorkspaceSharedPackages(root));
    const manifest = validateComponentDirectory(absolutePath);
    if (manifest.id !== component.id) {
      fail(
        `PromptFrame workspace component ${component.id} points to ${component.path}, but manifest.json declares ${manifest.id}. Keep promptframe-workspace.json and manifest.json ids identical.`,
        'workspace.component.manifest_id_mismatch',
      );
    }
    return {
      ...component,
      absolutePath,
      manifest: manifestSummary(manifest),
    };
  });
}

function workspaceReportForOutput(report: WorkspaceComponentReport): Record<string, unknown> {
  return {
    id: report.id,
    path: report.path,
    manifest: report.manifest,
  };
}

function workspaceSummary(root: string): Record<string, unknown> {
  return {
    schemaVersion: PROMPTFRAME_WORKSPACE_SCHEMA_VERSION,
    root,
    configPath: workspaceConfigPath(root),
  };
}

function workspaceConfigPath(root: string): string {
  return join(root, 'promptframe-workspace.json');
}

function readWorkspaceConfig(root: string): { schemaVersion: string; components: WorkspaceComponentDeclaration[];sharedDirectories?:string[] } {
  const configPath = workspaceConfigPath(root);
  if (!existsSync(configPath)) {
    fail(
      `PromptFrame workspace config not found at ${configPath}.`,
      'workspace.config.missing',
      2,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch {
    fail(
      `PromptFrame workspace config must be valid JSON: ${configPath}`,
      'workspace.config.invalid_json',
      2,
    );
  }
  const config = asRecord(raw);
  if (!config) {
    fail('PromptFrame workspace config must be a JSON object.', 'workspace.config.invalid', 2);
  }
  const schemaVersion = stringValue(config.schemaVersion);
  if (schemaVersion !== PROMPTFRAME_WORKSPACE_SCHEMA_VERSION) {
    fail(
      `Unsupported PromptFrame workspace schemaVersion: ${schemaVersion ?? '<missing>'}. Expected ${PROMPTFRAME_WORKSPACE_SCHEMA_VERSION}.`,
      'workspace.config.schema_version_unsupported',
      2,
    );
  }
  const rawComponents = arrayValue(config.components);
  const components = rawComponents.map((item, index): WorkspaceComponentDeclaration => {
    const component = asRecord(item);
    if (!component) {
      fail(`PromptFrame workspace components[${index}] must be a JSON object.`, 'workspace.component.invalid', 2);
    }
    const id = stringValue(component.id);
    const path = stringValue(component.path);
    if (!id) {
      fail(`PromptFrame workspace components[${index}].id is required.`, 'workspace.component.id_missing', 2);
    }
    if (!path) {
      fail(`PromptFrame workspace components[${index}].path is required.`, 'workspace.component.path_missing', 2);
    }
    return {
      id,
      path: normalizeWorkspacePath(path),
    };
  });
  assertNoDuplicateWorkspaceComponents(components);
  if(Object.hasOwn(config,'sharedDirectories')){
    const parsed=componentSourceWorkspaceSchema.safeParse(config);
    if(!parsed.success)fail('Shared source needs canonical separate sharedDirectories and component paths.','workspace.source.declaration_invalid',2);
    registerComponentSourceWorkspace(root,parsed.data);return parsed.data;
  }
  return { schemaVersion, components };
}

function writeWorkspaceConfig(root: string, components: WorkspaceComponentDeclaration[],sharedDirectories?:string[]): void {
  assertNoDuplicateWorkspaceComponents(components);
  mkdirSync(root, { recursive: true });
  writeFileSync(
    workspaceConfigPath(root),
    `${JSON.stringify({
      schemaVersion: PROMPTFRAME_WORKSPACE_SCHEMA_VERSION,
      components,
      ...(sharedDirectories===undefined?{}:{sharedDirectories}),
    }, null, 2)}\n`,
    'utf8',
  );
}

function assertNoDuplicateWorkspaceComponents(components: WorkspaceComponentDeclaration[]): void {
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const component of components) {
    if (ids.has(component.id)) {
      fail(`Duplicate PromptFrame workspace component id: ${component.id}`, 'workspace.component.id_duplicate', 2);
    }
    if (paths.has(component.path)) {
      fail(`Duplicate PromptFrame workspace component path: ${component.path}`, 'workspace.component.path_duplicate', 2);
    }
    ids.add(component.id);
    paths.add(component.path);
  }
}

function normalizeWorkspacePath(rawPath: string): string {
  const normalized = rawPath
    .replaceAll('\\', '/')
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '');
  if (!normalized) {
    fail('PromptFrame workspace component path is required.', 'workspace.component.path_missing', 2);
  }
  if (normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
    fail(
      `PromptFrame workspace component path must be relative: ${rawPath}`,
      'workspace.component.path_absolute',
      2,
    );
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    fail(
      `PromptFrame workspace component path must not contain empty, "." or ".." segments: ${rawPath}`,
      'workspace.component.path_unsafe',
      2,
    );
  }
  return normalized;
}

function assertWorkspacePathInsideRoot(root: string, absolutePath: string, displayPath: string): void {
  const relativePath = relative(root, absolutePath);
  if (relativePath.startsWith('..') || relativePath === '' || /^[A-Za-z]:/.test(relativePath)) {
    fail(
      `PromptFrame workspace component path must stay inside the workspace root: ${displayPath}`,
      'workspace.component.path_unsafe',
      2,
    );
  }
}

function collectWorkspaceSharedPackages(root: string): Map<string, WorkspaceSharedPackageReport> {
  const packages = new Map<string, WorkspaceSharedPackageReport>();
  for (const candidateDir of workspacePackageCandidateDirs(root)) {
    const packagePath = join(candidateDir, 'package.json');
    if (!existsSync(packagePath)) continue;
    let packageJson: ComponentPackageJson;
    try {
      packageJson = JSON.parse(readFileSync(packagePath, 'utf8')) as ComponentPackageJson;
    } catch {
      fail(
        `工作区共享包 package.json 必须是合法 JSON: ${relative(root, packagePath).replace(/\\/g, '/')}`,
        'workspace.shared_package.package_json_invalid',
        2,
      );
    }
    const name = typeof packageJson.name === 'string' ? packageJson.name : undefined;
    if (!name) continue;
    packages.set(name, {
      name,
      path: relative(root, candidateDir).replace(/\\/g, '/'),
      absolutePath: candidateDir,
      packageJson,
    });
  }
  return packages;
}

function workspacePackageCandidateDirs(root: string): string[] {
  const globs = new Set<string>(['packages/*']);
  for (const pattern of readPnpmWorkspacePatterns(root)) globs.add(pattern);
  for (const pattern of readPackageWorkspacePatterns(root)) globs.add(pattern);
  const candidates = new Set<string>();
  for (const pattern of globs) {
    if (pattern.startsWith('!')) continue;
    const normalized = normalizeWorkspaceGlobPattern(pattern);
    if (!normalized) continue;
    const base = join(root, normalized.base);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      candidates.add(join(base, entry.name));
    }
  }
  return [...candidates].sort((left, right) => left.localeCompare(right));
}

function normalizeWorkspaceGlobPattern(pattern: string): { base: string } | undefined {
  const cleaned = pattern.trim().replace(/^['"]|['"]$/g, '').replace(/\\/g, '/').replace(/^\.\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.startsWith('/')) return undefined;
  const match = cleaned.match(/^([A-Za-z0-9._~!$&'()+,;=@/-]+)\/\*$/);
  if (!match) return undefined;
  return { base: match[1]! };
}

function readPnpmWorkspacePatterns(root: string): string[] {
  const path = join(root, 'pnpm-workspace.yaml');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*-\s*['"]?([^'"]+)['"]?\s*$/)?.[1])
    .filter((value): value is string => Boolean(value));
}

function readPackageWorkspacePatterns(root: string): string[] {
  const path = join(root, 'package.json');
  if (!existsSync(path)) return [];
  let packageJson: Record<string, unknown>;
  try {
    packageJson = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  } catch {
    return [];
  }
  const workspaces = packageJson.workspaces;
  if (Array.isArray(workspaces)) {
    return workspaces.filter((value): value is string => typeof value === 'string');
  }
  const workspaceRecord = asRecord(workspaces);
  const packages = workspaceRecord ? arrayValue(workspaceRecord.packages) : [];
  return packages.filter((value): value is string => typeof value === 'string');
}

function assertWorkspaceSharedPackageDependencies(
  component: WorkspaceComponentDeclaration,
  componentDir: string,
  sharedPackages: Map<string, WorkspaceSharedPackageReport>,
): void {
  const packageJson = readPackageManifest(join(componentDir, 'package.json'));
  for (const dependency of workspaceDependencyRows(packageJson)) {
    const sharedPackage = sharedPackages.get(dependency.name);
    if (!sharedPackage) {
      const expectedPath = `packages/${packageNameSlug(dependency.name)}/package.json`;
      fail(
        `共享包 ${dependency.name} 在组件 ${component.id} 中使用 ${dependency.version}，但工作区没有找到同名 package.json。请创建 ${expectedPath}（name 必须为 ${dependency.name}），或把共享代码移动到组件 src/，或改用已审查的 registry semver 依赖。`,
        'workspace.shared_package.missing',
      );
    }
    const cycle = workspaceDependencyCycle(dependency.name, sharedPackages);
    if (cycle) {
      fail(
        `共享包 ${dependency.name} 存在 workspace:* 循环依赖：${cycle.join(' -> ')}。请拆除循环后再上传。`,
        'workspace.shared_package.cycle',
      );
    }
    fail(
      `共享包 ${dependency.name} 已解析到 ${sharedPackage.path}，但 PromptFrame CLI 暂不支持自动内联 workspace:* 共享包到组件 source zip。请把共享代码生成/复制到组件 src/，或发布为已审查的 registry semver 依赖后再使用。`,
      'workspace.shared_package.inline_unsupported',
    );
  }
}

function workspaceDependencyRows(packageJson: ComponentPackageJson): Array<{ name: string; version: string; dependencySet: string }> {
  const rows: Array<{ name: string; version: string; dependencySet: string }> = [];
  for (const dependencySet of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const dependencies = stringRecord((packageJson as Record<string, unknown>)[dependencySet]);
    for (const [name, version] of Object.entries(dependencies)) {
      if (version.trim().toLowerCase().startsWith('workspace:')) {
        rows.push({ name, version, dependencySet });
      }
    }
  }
  return rows.sort((left, right) => left.name.localeCompare(right.name));
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

function workspaceDependencyCycle(
  startName: string,
  sharedPackages: Map<string, WorkspaceSharedPackageReport>,
): string[] | undefined {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  function visit(name: string): string[] | undefined {
    if (visiting.has(name)) {
      const startIndex = stack.indexOf(name);
      return [...stack.slice(startIndex), name];
    }
    if (visited.has(name)) return undefined;
    const sharedPackage = sharedPackages.get(name);
    if (!sharedPackage) return undefined;
    visiting.add(name);
    stack.push(name);
    for (const dependency of workspaceDependencyRows(sharedPackage.packageJson)) {
      const cycle = visit(dependency.name);
      if (cycle) return cycle;
    }
    stack.pop();
    visiting.delete(name);
    visited.add(name);
    return undefined;
  }

  return visit(startName);
}

function packageNameSlug(name: string): string {
  return name.replace(/^@/, '').split('/').at(-1)?.replace(/[^A-Za-z0-9._-]+/g, '-') || 'shared-package';
}

function buildSourceMetadataHeaders(source: ComponentSourceMetadata): Record<string, string> {
  if (source.mode !== 'workspace') return {};
  return {
    'x-promptframe-source-mode': 'workspace',
    'x-promptframe-source-workspace-config': source.workspaceConfig,
    'x-promptframe-source-workspace-component-id': source.workspaceComponentId,
    'x-promptframe-source-component-path': source.componentPath,
    'x-promptframe-source-manifest-id': source.manifestId,
  };
}

function workspaceArchiveSource(receiptPath: string, file: Buffer, sourceSha256: string): ComponentSourceMetadata {
  const receipt = asRecord(JSON.parse(readFileSync(receiptPath, 'utf8')));
  const source = asRecord(receipt?.source);
  const componentId = stringValue(source?.workspaceComponentId);
  const componentPath = stringValue(source?.componentPath);
  const invalid = () => fail('The workspace source receipt must match the ZIP and its manifest.', 'workspace.ci.receipt_mismatch', 2);
  if (receipt?.command !== 'package' || receipt.sha256 !== sourceSha256 || source?.mode !== 'workspace'
    || source.workspaceConfig !== 'promptframe-workspace.json' || !componentId || !componentPath
    || source.manifestId !== componentId || !componentSourceWorkspaceSchema.safeParse({
      schemaVersion: PROMPTFRAME_WORKSPACE_SCHEMA_VERSION, components: [{ id: componentId, path: componentPath }],
    }).success || /[\r\n]/.test(componentPath)) return invalid();
  const layout = readZipComponentSourceLayout(file);
  if (layout && (layout.componentId !== componentId || layout.componentPath !== componentPath)) return invalid();
  const encoded = readZipEntry(file, layout ? name => name === componentSourceEntryPath(layout, 'manifest.json') : isManifestZipEntry);
  if (!encoded) return invalid();
  const manifest = parseComponentManifest(normalizeLegacyManifest(JSON.parse(encoded.toString('utf8'))));
  if (manifest.id !== componentId) return invalid();
  return { mode: 'workspace', workspaceConfig: 'promptframe-workspace.json',
    workspaceComponentId: componentId, componentPath, manifestId: manifest.id };
}

const VERSION_NOTES_MAX_LENGTH = 1000;

function resolveVersionNotes(argv: string[]): string | undefined {
  return normalizeVersionNotes(
    valueAfter(argv, '--release-notes')
    ?? valueAfter(argv, '--version-notes')
    ?? process.env.PROMPTFRAME_VERSION_NOTES,
  );
}

function normalizeVersionNotes(value: string | undefined): string | undefined {
  const trimmed = value
    ?.replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, VERSION_NOTES_MAX_LENGTH);
}

function buildVersionNotesHeaders(versionNotes: string | undefined): Record<string, string> {
  return versionNotes ? { 'x-promptframe-version-notes': versionNotes } : {};
}

const POSITIONAL_VALUE_FLAGS = new Set([
  '--at', '--width', '--cols',
  '--expected-identity', '--account', '--reference-id',
  '--prop', '--file', '--asset-ref', '--studio-slot',
  '--allowed-upload-target',
  '--auth-permissions',
  '--auth-roles',
  '--component-path',
  '--component-id',
  '--config',
  '--description',
  '--display-name',
  '--endpoint',
  '--expires-at',
  '--frames',
  '--host',
  '--studio-origin',
  '--idle-timeout',
  '--id',
  '--level',
  '--name',
  '--out',
  '--poll-interval-seconds',
  '--port',
  '--provider',
  '--provider-kind',
  '--provider-name',
  '--project-id',
  '--project-context',
  '--project-namespace',
  '--reason',
  '--release-notes',
  '--scope',
  '--session-id',
  '--target',
  '--tenant-id',
  '--timeout-seconds',
  '--token',
  '--upload-target',
  '--url',
  '--user-id',
  '--version-notes',
  '--workspace-config',
  '--workspace-component',
  '--workspace-source-receipt',
]);

function componentPathArg(argv: string[]): string | undefined {
  return positionalArgs(argv)[0];
}

function positionalArgs(argv: string[]): string[] {
  const result: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith('--')) {
      if (!arg.includes('=') && POSITIONAL_VALUE_FLAGS.has(arg)) index += 1;
      continue;
    }
    result.push(arg);
  }
  return result;
}

function extractRemoteStandardSourceHash(payload: Record<string, unknown>): string | undefined {
  return stringValue(payload.sourceHash)
    ?? stringValue(payload.standardSourceHash)
    ?? stringValue(asRecord(payload.standard)?.sourceHash)
    ?? stringValue(asRecord(payload.authoringStandardRelease)?.standardSourceHash);
}

async function statusSourceDigest(argv: string[]): Promise<string | undefined> {
  const byZip = hasFlag(argv, '--zip') || valueAfter(argv, '--zip') !== undefined;
  const byHash = hasFlag(argv, '--source-sha256') || valueAfter(argv, '--source-sha256') !== undefined;
  if (!byZip && !byHash) return undefined;
  if ((byZip && byHash) || (argv[0] && !argv[0].startsWith('-'))) {
    fail('Choose one build id, --zip or --source-sha256.', 'status.source.conflicting_inputs', 2);
  }
  if (byHash) {
    const value = valueAfter(argv, '--source-sha256')?.replace(/^sha256:/i, '').toLowerCase() ?? '';
    if (!/^[a-f0-9]{64}$/.test(value)) fail('Provide the SHA-256 of the original uploaded ZIP.', 'status.source.invalid_digest', 2);
    return 'sha256:' + value;
  }
  const file = requiredArg(valueAfter(argv, '--zip'), 'Provide the original uploaded ZIP.', 'status.source.zip_required');
  try {
    if (!statSync(file).isFile()) throw new Error();
    const hash = createHash('sha256');
    for await (const bytes of createReadStream(file)) hash.update(bytes);
    return 'sha256:' + hash.digest('hex');
  } catch {
    fail('Could not read the selected source ZIP.', 'status.source.zip_unreadable', 2);
  }
}

async function findOwnBuildByArchive(endpoint: string, headers: HeadersInit, digest: string, target?: AuthoringUploadTarget): Promise<string> {
  const seenCursors = new Set<string>();
  const matchingIds = new Set<string>();
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({pageSize: '50'});
    if (cursor) query.set('cursor', cursor);
    const result = await fetchJson(`${endpoint}/components/marketplace/self/builds?${query}`, {headers, redirect: 'error'}, 'status.source.lookup_failed');
    const page = asRecord(result.page);
    if (result.success !== true || !Array.isArray(result.items) || typeof page?.hasNextPage !== 'boolean') {
      fail('The author build list could not be verified. The upload outcome is unknown.', 'status.source.incomplete', 2);
    }
    for (const item of result.items) {
      const build = asRecord(item);
      const archive = asRecord(build?.sourceArchive);
      const submitted = asRecord(archive?.submittedSource);
      const id = stringValue(build?.buildId);
      if (!id || !stringValue(archive?.sha256)) fail('Incomplete author build data.', 'status.source.incomplete', 2);
      if (target && asRecord(build?.admission)?.uploadTarget !== target) continue;
      if (archive?.sha256 === digest || (submitted?.sha256 === digest && submitted.storedArchiveSha256 === archive?.sha256)) matchingIds.add(id);
    }
    if (matchingIds.size > 1) fail('More than one author build matches this ZIP. Specify the original upload target or an exact build id.', 'status.source.ambiguous', 2);
    if (!page.hasNextPage) break;
    cursor = stringValue(page.nextCursor);
    if (!cursor || seenCursors.has(cursor)) fail('Build pagination is incomplete. The upload outcome is unknown.', 'status.source.incomplete', 2);
    seenCursors.add(cursor);
  } while (cursor);
  const [id] = matchingIds;
  if (!id) fail('No original build was observed for this ZIP under the current account and project. Keep the archive and check again.', 'status.source.unobserved', 2);
  return id;
}

async function showStatus(argv: string[]): Promise<void> {
  const digest = await statusSourceDigest(argv);
  const explicitId = digest ? undefined : requiredArg(argv[0]?.startsWith('-')?undefined:argv[0], 'status requires a build id, --zip or --source-sha256', 'status.build_id.missing');
  const waiting=hasFlag(argv,'--wait');
  const seconds=waiting?parsePositiveSeconds(valueAfter(argv,'--timeout-seconds'),'--timeout-seconds',300):0;
  if(waiting&&(seconds<0.1||seconds>1800))fail('Status wait timeout must be between 0.1 and 1800 seconds.','status.wait.timeout_invalid',2);
  const endpoint = resolveEndpoint('status', argv);
  const headers = buildRemoteHeaders(endpoint, argv);
  const hasTarget = ['--target', '--upload-target'].some(flag => hasFlag(argv, flag) || valueAfter(argv, flag) !== undefined);
  if (digest && hasTarget && !(valueAfter(argv, '--target') || valueAfter(argv, '--upload-target'))) {
    fail('Provide the original upload target.', 'status.source.target_required', 2);
  }
  const target = digest && hasTarget ? resolveUploadTarget(argv) : undefined;
  const buildId = explicitId ?? await findOwnBuildByArchive(endpoint, headers, digest!, target);
  if(waiting){
    const controller=new AbortController();let cancelledBy:string|undefined;
    const interrupt=()=>{cancelledBy='SIGINT';controller.abort('SIGINT');},terminate=()=>{cancelledBy='SIGTERM';controller.abort('SIGTERM');};
    process.once('SIGINT',interrupt);process.once('SIGTERM',terminate);
    try{
      const result=await waitForOriginalBuild({buildId,timeoutMs:seconds*1000,signal:controller.signal,
        read:async signal=>{const response=await fetch(`${endpoint}/components/marketplace/builds/${encodeURIComponent(buildId)}`,{headers,signal,redirect:'error'});
          if(!response.ok)throw new BuildStatusReadError(response.status);
          const payload=await response.json() as Record<string,unknown>;if(!payload||typeof payload!=='object'||Array.isArray(payload)||payload.success===false)throw new BuildStatusReadError(response.status);return payload;},
        progress:value=>{if(hasFlag(argv,'--json'))process.stderr.write(JSON.stringify({command:'status',observation:value})+'\n');
          else process.stderr.write(`Build ${value.buildId}: ${value.status} (read ${value.reads})\n`);},
      });
      const codes:Record<BuildWaitState,string>={ready:'status.wait.ready',failed:'status.build.failed',action_required:'status.build.action_required',timed_out:'status.wait.timed_out',cancelled:'status.wait.cancelled',unconfirmed:'status.wait.unconfirmed'};
      const messages:Record<BuildWaitState,string>={ready:'The original build has a ready preview and an exact mirrored artifact receipt.',failed:'The original build failed or was cancelled. No new build was submitted.',action_required:'The original build requires explicit action. No recovery or rebuild was submitted.',timed_out:'Observation timed out. The original build may still be running; read this same build again.',cancelled:'Observation cancelled. The original build was not cancelled or changed.',unconfirmed:'The original build state is unconfirmed. Read this same build; do not repeat upload.'};
      const message=result.reason==='public_delivery_inactive'
        ? 'The exact build does not have active public delivery.'
        : result.reason==='build_adoption_unconfirmed'
          ? 'The service has not confirmed a usable component reference.'
          : messages[result.state];
      const {componentRef:_unconfirmedReference,...observedPayload}=result.payload??{};
      const output={...observedPayload,command:'status',endpoint,buildId,wait:{state:result.state,reads:result.reads,elapsedMs:result.elapsedMs,reason:result.reason,httpStatus:result.httpStatus},
        ...(result.componentRef?{componentRef:result.componentRef}:{}),diagnostic:diagnostic(codes[result.state],result.state==='ready'?'info':result.state==='failed'?'error':'warning',message)};
      if(hasFlag(argv,'--json'))printJson(output);else{printBuildSummary(output);console.log(`${codes[result.state]}: ${message}`);if(result.componentRef)console.log('ComponentRef: '+JSON.stringify(result.componentRef));}
      process.exitCode=result.state==='ready'?0:result.state==='failed'?1:result.state==='cancelled'?(cancelledBy==='SIGTERM'?143:130):result.state==='timed_out'?3:2;
    }finally{process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',terminate);}
    return;
  }
  const payload = await fetchJson(`${endpoint}/components/marketplace/builds/${encodeURIComponent(buildId)}`, {
    headers, redirect: 'error',
  }, 'status.http.failed');
  if (digest && (payload.success !== true || asRecord(payload.build)?.buildId !== buildId)) {
    fail('The status response did not confirm the matched build id.', 'status.source.incomplete', 2);
  }
  const componentRef = readyStatusReference(payload, buildId);
  const adoptionAction = buildAdoptionAction(payload, buildId);
  const {componentRef: _unconfirmedReference, ...observedPayload} = payload;
  const output = {
    ...observedPayload,
    ...(digest ? {buildId, sourceSha256: digest} : {}),
    command: 'status',
    endpoint,
    ...(componentRef ? { componentRef } : {}),
    diagnostic: adoptionAction
      ? diagnostic('status.adoption.'+adoptionAction, 'warning',
        adoptionAction==='public_delivery_inactive'?'The exact build does not have active public delivery.':'The service has not confirmed a usable component reference.')
      : diagnostic('status.completed', 'info', 'Component build status fetched.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
  } else {
    printBuildSummary(output);
    if (adoptionAction) console.log(output.diagnostic.code+': '+output.diagnostic.message);
    if (componentRef) console.log('ComponentRef: '+JSON.stringify(componentRef));
  }
  if (hasFlag(argv, '--fail-on-build-failed')) {
    failIfBuildFailed(output);
  }
}

async function reindexEvidence(argv: string[]): Promise<void> {
  const buildId = requiredArg(argv[0], 'reindex requires a build id', 'reindex.build_id.missing');
  const endpoint = resolveEndpoint('reindex', argv);
  const body = compactRecord({
    providerKind: valueAfter(argv, '--provider-kind'),
    providerName: valueAfter(argv, '--provider-name'),
  });
  const payload = await fetchJson(`${endpoint}/components/marketplace/builds/${encodeURIComponent(buildId)}/evidence/reindex`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...buildRemoteHeaders(endpoint, argv),
    },
    body: JSON.stringify(body),
  }, 'reindex.http.failed');
  const incomplete = payload.status === 'degraded';
  const output = {
    ...payload,
    command: 'reindex',
    endpoint,
    diagnostic: incomplete
      ? diagnostic('reindex.incomplete', 'warning', 'Some evidence could not be refreshed. The platform may be busy; run it again later.')
      : diagnostic('reindex.completed', 'info', 'Component evidence refreshed.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(incomplete ? output.diagnostic.message : 'Evidence reindex completed.');
  console.log(`Providers: ${arrayValue(payload.providers).length}`);
}

async function runProbe(argv: string[]): Promise<void> {
  const buildId = requiredArg(argv[0], 'probe requires a build id', 'probe.build_id.missing');
  const endpoint = resolveEndpoint('probe', argv);
  const level = valueAfter(argv, '--level') ?? 'quick';
  const payload = await fetchJson(`${endpoint}/components/marketplace/builds/${encodeURIComponent(buildId)}/probes/run`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...buildRemoteHeaders(endpoint, argv),
    },
    body: JSON.stringify({ level }),
  }, 'probe.http.failed');
  const output = {
    ...payload,
    command: 'probe',
    endpoint,
    diagnostic: diagnostic('probe.completed', 'info', 'Component layout/security probe rerun requested.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  const probe = asRecord(payload.probe);
  console.log(`Probe: ${stringValue(probe?.level) ?? level} -> ${stringValue(probe?.status) ?? 'unknown'}`);
  for (const item of arrayValue(probe?.diagnostics)) {
    const diagnosticItem = asRecord(item);
    console.log(`${stringValue(diagnosticItem?.severity)?.toUpperCase() ?? 'INFO'} ${stringValue(diagnosticItem?.code) ?? 'unknown'}: ${stringValue(diagnosticItem?.message) ?? ''}`);
  }
}

function selectedAccount(argv: string[]): AccountIdentity | undefined {
  const options = argv.filter(arg => arg.split('=', 1)[0] === '--expected-identity');
  if (options.length === 0) return accountRoute?.identity;
  if (options.length !== 1) throw accountError('cli.auth.identity_invalid');
  return parseExpectedIdentity(valueAfter(argv, '--expected-identity'));
}

async function accountCommand(argv: string[]): Promise<void> {
  const [action = 'list'] = positionalArgs(argv);
  if (action === 'list') {
    try { printJson({command: 'accounts.list', ...listLocalAccounts(accountsRoot())}); }
    catch (error) { throw error instanceof PromptFrameCliError ? error : directoryError(); }
    return;
  }
  if (action === 'verify' && accountRoute?.verified) {
    printJson({command: 'accounts.verify', accountIdentity: accountRoute.identity, status: 'verified',
      scopes: accountRoute.verified.scopes, expiresAt: accountRoute.verified.expiresAt});
    return;
  }
  if (action === 'refresh') {
    const file = resolveConfigPath(argv), config = readPrivateAccountFile(file, 131072), stored = asRecord(config?.credential);
    const endpoint = stringValue(stored?.endpoint), token = stringValue(stored?.tokenSecret);
    if (!token || !endpoint) throw directoryError('cli.accounts.credential_missing');
    if (!validEndpoint(endpoint) || endpoint !== resolveEndpoint('accounts.refresh', argv)) throw accountError('cli.auth.platform_mismatch');
    const payload = await fetchJson(endpoint + '/cli/auth/whoami', {headers: {authorization: 'Bearer ' + token}, redirect: 'error'},
      'cli.auth.identity_check_unavailable', true);
    printJson({command: 'accounts.refresh', ...recordObservation(payload, endpoint, file, token, true)});
    return;
  }
  if (action === 'switch' || action === 'select') throw directoryError('cli.accounts.host_unverified');
  fail('Use accounts list, accounts refresh [--config <file>], or accounts verify --account <identityKey>.', 'cli.accounts.command_invalid', 2);
}

function requestedLoginScopes(argv: string[]): string[] {
  const requested = valuesAfter(argv, '--scope');
  return [...new Set([...(requested.length ? requested : DEFAULT_CLI_LOGIN_SCOPES),
    ...(hasFlag(argv, '--with-assets') ? ['asset.read'] : [])])];
}

async function login(argv: string[]): Promise<void> {
  const endpoint = resolveEndpoint('login', argv);
  const expected = selectedAccount(argv);
  if (expected) await requireAccountBinding(endpoint, expected);
  const tokenSecret = valueAfter(argv, '--token')
    ?? (accountRoute ? undefined : process.env.PROMPTFRAME_CLI_TOKEN ?? process.env.PROMPTFRAME_CI_TOKEN);
  if (!tokenSecret) {
    if (expected && await reuseBoundLogin(endpoint, argv, expected)) return;
    await loginWithDeviceCode(endpoint, argv, expected);
    return;
  }
  const whoamiPayload = expected ? await readBoundCredential(endpoint, 'Bearer ' + tokenSecret, expected) : await fetchJson(`${endpoint}/cli/auth/whoami`, {
    headers: {
      authorization: `Bearer ${tokenSecret}`,
    },
  }, 'login.http.failed');
  if (expected && (valuesAfter(argv, '--scope').length || hasFlag(argv, '--with-assets'))
      && !requestedLoginScopes(argv).every(scope => arrayValue(whoamiPayload.scopes).includes(scope))) {
    throw accountError('cli.auth.scope_missing');
  }
  const credential = buildStoredCredential(endpoint, tokenSecret, whoamiPayload);
  const accountDirectory = saveLoginCredential(argv, endpoint, credential, whoamiPayload);
  const output = {
    command: 'login',
    endpoint,
    ...(expected && {accountIdentity: expected}),
    credential: redactCredential(credential),
    accountDirectory,
    storage: fileCredentialWarning(),
    diagnostic: diagnostic('login.completed', 'info', 'PromptFrame CLI credential stored locally.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Logged in to ${endpoint}.`);
  if (credential.displayIdentifier) console.log(`User: ${credential.displayIdentifier}`);
  printAuthSummary(credential);
  console.log('Credential stored in local PromptFrame config with file permissions restricted to the current OS user.');
}

async function reuseBoundLogin(endpoint: string, argv: string[], expected: AccountIdentity): Promise<boolean> {
  const stored = asRecord(readConfig(argv).credential);
  const secret = stringValue(stored?.tokenSecret);
  if (!secret || normalizeEndpoint(stringValue(stored?.endpoint) ?? '') !== endpoint) return false;
  let verified: Record<string, unknown>;
  try {
    verified = await readBoundCredential(endpoint, 'Bearer ' + secret, expected);
  } catch (error) {
    if (error instanceof PromptFrameCliError && error.code === 'cli.auth.login_required') return false;
    throw error;
  }
  if (!requestedLoginScopes(argv).every(scope => arrayValue(verified.scopes).includes(scope))) return false;
  const accountDirectory = recordObservation(verified, endpoint, resolveConfigPath(argv), secret);
  if (hasFlag(argv, '--json')) {
    printJson({
      command: 'login', endpoint, reused: true, accountIdentity: expected, accountDirectory,
      credential: redactCredential(buildStoredCredential(endpoint, secret, verified)),
      diagnostic: diagnostic('login.completed', 'info', 'Reused the active credential for the selected account.'),
    });
  } else {
    console.log('Reused the active credential for the selected account.');
  }
  return true;
}

async function loginWithDeviceCode(endpoint: string, argv: string[], expected?: AccountIdentity): Promise<void> {
  const startPayload = await fetchJson(`${endpoint}/cli/auth/device/start`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(expected && {redirect: 'error' as const}),
    body: JSON.stringify({
      contractVersion: CLI_AUTH_CONTRACT_VERSION,
      endpoint,
      clientName: 'PromptFrame CLI',
      requestedScopes: requestedLoginScopes(argv),
      ...(expected && {expectedIdentity: expected}),
    }),
  }, 'login.device_start.failed', Boolean(expected));
  const deviceCode = requiredPayloadString(startPayload, 'deviceCode', 'login.device_start.invalid');
  const device = redactDeviceStart(startPayload);
  if (hasFlag(argv, '--json')) {
    process.stderr.write(JSON.stringify({command:'login',status:'waiting_for_browser_approval',
      verificationUri:device.verificationUriComplete??device.verificationUri,
      ...(device.userCode?{userCode:device.userCode}:{})})+'\n');
  }else{
    console.log('Open this PromptFrame login URL in your browser:');
    console.log(`  ${device.verificationUriComplete ?? device.verificationUri}`);
    if (device.userCode) console.log(`Code: ${device.userCode}`);
    console.log('Waiting for browser approval...');
  }
  const received = await pollDeviceCredential(endpoint, deviceCode, startPayload, argv, Boolean(expected));
  let credential = received;
  let observed: Record<string, unknown> = {};
  if (expected) {
    const verified = await readBoundCredential(endpoint, 'Bearer ' + received.tokenSecret, expected);
    if (!requestedLoginScopes(argv).every(scope => arrayValue(verified.scopes).includes(scope))) throw accountError('cli.auth.scope_missing');
    credential = buildStoredCredential(endpoint, received.tokenSecret, verified);
    observed = verified;
  } else {
    // Older device servers omit identity in their receipt. Their completed login still works if discovery is unavailable.
    try {
      observed = await fetchJson(endpoint + '/cli/auth/whoami', {headers: {authorization: 'Bearer ' + received.tokenSecret},
        redirect: 'error', signal: AbortSignal.timeout(5000)}, 'cli.auth.identity_check_unavailable', true);
    } catch { /* Keep the approved credential. accounts refresh can observe its identity later. */ }
  }
  const accountDirectory = saveLoginCredential(argv, endpoint, credential, observed);
  const output = {
    command: 'login',
    endpoint,
    device,
    accountDirectory,
    ...(expected && {accountIdentity: expected}),
    credential: redactCredential(credential),
    storage: fileCredentialWarning(),
    diagnostic: diagnostic('login.completed', 'info', 'PromptFrame CLI credential stored locally.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Logged in to ${endpoint}.`);
  if (credential.displayIdentifier) console.log(`User: ${credential.displayIdentifier}`);
  printAuthSummary(credential);
  console.log('Credential stored in local PromptFrame config with file permissions restricted to the current OS user.');
}

function saveLoginCredential(argv: string[], endpoint: string, credential: Record<string, string>, observed: Record<string, unknown>) {
  const id = readAccountIdentity(observed.accountIdentity);
  const initialFile = resolveConfigPath(argv);
  let file = initialFile;
  for (let attempt = 0; attempt < 3; attempt++) {
    const original = lstatSync(file, {throwIfNoEntry: false});
    const current = readCliConfiguration(file);
    const previousId = readAccountIdentity(current.accountIdentity);
    // Later commands read this file. An expired login that never recorded its account protects nobody, so replace it.
    const previous = !previousId && isExpiredCredential(current.credential) ? undefined : asRecord(current.credential);
    if ((previousId && (!id || !sameIdentity(id, previousId))) ||
        (id && !previousId && previous?.tokenSecret && previous.tokenSecret !== credential.tokenSecret)) {
      if (!id || accountRoute || valueAfter(argv, '--config') || file !== initialFile) throw directoryError('cli.accounts.config_in_use');
      file = separateCredentialFile(initialFile, id);
      continue;
    }
    const stored = {...current, endpoint, tenantId: credential.tenantId, projectId: credential.projectId, credential,
      ...(id && {accountIdentity: id})};
    // Two first logins may both have read the same preconfigured, credentialless file.
    if (original && id && !previousId && !previous?.tokenSecret && process.getuid) {
      const result = fillUnassignedProfile(file, original, id, stored);
      if (result === 'retry') continue;
      if (result === 'occupied') {
        if (accountRoute || valueAfter(argv, '--config') || file !== initialFile) throw directoryError('cli.accounts.config_in_use');
        file = separateCredentialFile(initialFile, id);
        continue;
      }
      return recordObservation(observed, endpoint, file, credential.tokenSecret);
    }
    try { writePrivateConfiguration(file, stored, !original); }
    catch (error) {
      if (!original && (error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    return recordObservation(observed, endpoint, file, credential.tokenSecret);
  }
  throw directoryError('cli.accounts.config_in_use');
}

function isExpiredCredential(credential: unknown): boolean {
  return Date.parse(stringValue(asRecord(credential)?.expiresAt) ?? '') <= Date.now();
}

function fillUnassignedProfile(file: string, original: Stats, identity: AccountIdentity, config: Record<string, unknown>) {
  const claim = join(dirname(file), '.promptframe-account-' + original.dev + '-' + original.ino);
  let mayRemove = false;
  try {
    try {
      writePrivateConfiguration(claim, {identity}, true);
      mayRemove = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const existing = readPrivateAccountFile(claim);
      if (!existing) return 'retry';
      if (!sameIdentity(identity, existing.identity)) return 'occupied';
    }
    const current = lstatSync(file, {throwIfNoEntry: false});
    if (current?.dev !== original.dev || current.ino !== original.ino) return 'retry';
    writePrivateConfiguration(file, config);
    mayRemove = true;
    return 'saved';
  } finally {
    if (mayRemove) {
      try { unlinkSync(claim); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
  }
}

async function pollDeviceCredential(
  endpoint: string,
  deviceCode: string,
  startPayload: Record<string, unknown>,
  argv: string[],
  guarded: boolean,
): Promise<Record<string, string>> {
  const intervalSeconds = parsePositiveSeconds(
    valueAfter(argv, '--poll-interval-seconds'),
    '--poll-interval-seconds',
    parsePositiveSeconds(startPayload.intervalSeconds, 'intervalSeconds', 5),
  );
  const timeoutSeconds = parsePositiveSeconds(valueAfter(argv, '--timeout-seconds'), '--timeout-seconds', 600);
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() <= deadline) {
    const pollPayload = await fetchJson(`${endpoint}/cli/auth/device/poll`, {
      method: 'POST',
      ...(guarded && {redirect: 'error' as const}),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contractVersion: CLI_AUTH_CONTRACT_VERSION,
        deviceCode,
      }),
    }, 'login.device_poll.failed', guarded);
    const status = stringValue(pollPayload.status);
    if (status === 'approved') return buildStoredCredentialFromDevice(endpoint, pollPayload);
    if (status === 'pending') {
      await sleep(intervalSeconds * 1000);
      continue;
    }
    const remoteDiagnostic = asRecord(pollPayload.diagnostic);
    fail(
      stringValue(remoteDiagnostic?.message) ?? `PromptFrame browser login ended with status ${status ?? 'unknown'}.`,
      stringValue(remoteDiagnostic?.code) ?? 'cli.auth.device_failed',
      2,
    );
  }
  fail('PromptFrame browser login timed out before approval.', 'cli.auth.device_timeout', 2);
}

async function whoami(argv: string[]): Promise<void> {
  const endpoint = resolveEndpoint('whoami', argv);
  const tokenSecret = resolveBearerToken(endpoint, argv);
  if (!tokenSecret) {
    fail(
      'No PromptFrame CLI credential found for this endpoint. Run promptframe login --endpoint <url> or provide PROMPTFRAME_CI_TOKEN.',
      'cli.auth.login_required',
      2,
    );
  }
  const payload = accountRoute?.verified ?? await fetchJson(`${endpoint}/cli/auth/whoami`, {
    redirect: 'error',
    headers: {
      authorization: `Bearer ${tokenSecret}`,
    },
  }, 'whoami.http.failed');
  const configFile = resolveConfigPath(argv);
  const observation = clientObservation(payload, configFile);
  if (observation) {
    await readDisplayIdentity(endpoint, {authorization: 'Bearer ' + tokenSecret, [CLIENT_OBSERVATION_HEADER]: observation,
      ...(accountRoute && {[EXPECTED_IDENTITY_HEADER]: JSON.stringify(accountRoute.identity)})});
  }
  const accountDirectory = recordObservation(payload, endpoint, configFile, tokenSecret);
  const expiresAt = stringValue(payload.expiresAt);
  const remaining = Date.parse(expiresAt ?? '') - Date.now();
  const authorizationRenewal = payload.revoked === false && remaining > 0 && remaining <= 7 * 86400_000
    ? {expiresAt,noticeDays:7,next:payload.tokenKind==='ci'
      ? 'Create a replacement CLI authorization and update the configured CI credential.'
      : 'Run promptframe login for this endpoint and approve the new credential in your browser.'}
    : undefined;
  const output = {
    ...payload,
    accountDirectory,
    ...(authorizationRenewal ? {authorizationRenewal} : {}),
    command: 'whoami',
    endpoint,
    diagnostic: diagnostic('whoami.completed', 'info', 'PromptFrame CLI identity fetched.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  const principal = asRecord(payload.principal);
  console.log(`Endpoint: ${endpoint}`);
  printAuthSummary(describeAuthFromWhoamiPayload(payload));
  if(authorizationRenewal)console.log(`Authorization renewal: ${authorizationRenewal.next}`);
  console.log(`Tenant: ${stringValue(principal?.tenantId) ?? 'unknown'}`);
  console.log(`Project: ${stringValue(principal?.projectId) ?? '<none>'}`);
  console.log(`User: ${stringValue(principal?.displayIdentifier) ?? stringValue(principal?.email) ?? stringValue(principal?.userId) ?? 'unknown'}`);
}

async function discovery(argv: string[]): Promise<void> {
  const endpoint = resolveEndpoint('discovery', argv);
  const payload = await fetchJson(`${endpoint}/cli/discovery`, {
    headers: buildRemoteHeaders(endpoint, argv, { requireAuth: false }),
  }, 'discovery.http.failed');
  const output = {
    ...payload,
    command: 'discovery',
    endpoint,
    diagnostic: diagnostic('discovery.completed', 'info', 'PromptFrame platform discovery fetched.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Endpoint: ${endpoint}`);
  console.log(`Endpoint profile: ${stringValue(payload.endpointProfile) ?? 'unknown'}`);
  console.log(`Auth required: ${payload.authRequired === false ? 'no' : 'yes'}`);
  console.log(`Project discovery requires auth: ${payload.projectDiscoveryRequiresAuth === false ? 'no' : 'yes'}`);
  console.log(`Self CI tokens supported: ${payload.selfCiTokensSupported === false ? 'no' : 'yes'}`);
  const uploadTargets = arrayValue(payload.uploadTargets).map((item) => String(item));
  if (uploadTargets.length > 0) console.log(`Upload targets: ${uploadTargets.join(', ')}`);
}

async function initProjectContext(argv: string[]): Promise<void> {
  const root = resolve(componentPathArg(argv) ?? '.');
  const contextPath = join(root, PROMPTFRAME_PROJECT_CONTEXT_FILE_NAME);
  if (existsSync(contextPath) && !hasFlag(argv, '--force')) {
    fail(`PromptFrame project context already exists at ${contextPath}. Use --force to overwrite.`, 'project_context.exists', 2);
  }
  const endpoint = resolveEndpoint('init', argv);
  const payload = await fetchProjects(endpoint, argv);
  const projects = arrayValue(payload.projects).map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => Boolean(item));
  const requestedProjectId = valueAfter(argv, '--project-id');
  const currentProjectId = requestedProjectId ?? stringValue(payload.currentProjectId);
  const project = projects.find((item) =>
    stringValue(item.projectId) === currentProjectId || (!requestedProjectId && item.isCurrent === true),
  );
  if (!project) {
    fail(
      requestedProjectId
        ? `PromptFrame project ${requestedProjectId} is not available for this credential.`
        : 'PromptFrame did not report an active project for this credential.',
      'project_context.project_missing',
      2,
    );
  }
  const projectId = requiredArg(stringValue(project.projectId), 'PromptFrame project response did not include projectId.', 'project_context.project_id_missing');
  const tenantId = stringValue(project.tenantId);
  const context = buildProjectContext({
    endpoint,
    tenantId,
    projectId,
    projectNamespace: valueAfter(argv, '--project-namespace')
      ?? stringValue(project.projectNamespace)
      ?? stringValue(project.namespace)
      ?? normalizeProjectNamespace(projectId),
    defaultUploadTarget: valueAfter(argv, '--target')
      ?? valueAfter(argv, '--upload-target')
      ?? 'project_private_generation',
    workspaceConfig: valueAfter(argv, '--workspace-config') ?? 'promptframe-workspace.json',
  });
  mkdirSync(root, { recursive: true });
  writeFileSync(contextPath, `${JSON.stringify(context, null, 2)}\n`, 'utf8');
  const output = {
    command: 'init',
    endpoint,
    contextPath,
    context,
    project,
    diagnostic: diagnostic('project_context.init.completed', 'info', 'PromptFrame project context written.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Wrote PromptFrame project context: ${contextPath}`);
  console.log(`Project: ${projectId}`);
}

async function project(argv: string[]): Promise<void> {
  const subcommand = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'list';
  if (subcommand !== 'list' && subcommand !== 'current') {
    fail(
      'project supports read-only subcommands today: project list or project current. Server-side project use is not available yet.',
      'project.subcommand.unsupported',
      2,
    );
  }
  const endpoint = resolveEndpoint('project', argv);
  const payload = await fetchProjects(endpoint, argv);
  const projects = arrayValue(payload.projects);
  const currentProjectId = stringValue(payload.currentProjectId);
  const currentProject = projects
    .map((item) => asRecord(item))
    .find((item) => stringValue(item?.projectId) === currentProjectId || item?.isCurrent === true);
  if (subcommand === 'current') {
    if (!currentProject) {
      fail(
        'PromptFrame did not report an active project for this credential.',
        'project.current.missing',
        2,
      );
    }
    const output = {
      command: 'project.current',
      endpoint,
      currentProjectId: stringValue(currentProject.projectId),
      currentProject,
      diagnostic: diagnostic('project.current.completed', 'info', 'PromptFrame current project fetched.'),
    };
    if (hasFlag(argv, '--json')) {
      printJson(output);
      return;
    }
    printProjectLine(currentProject, true);
    return;
  }

  const output = {
    ...payload,
    command: 'project.list',
    endpoint,
    diagnostic: diagnostic('project.list.completed', 'info', 'PromptFrame project list fetched.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Endpoint: ${endpoint}`);
  if (projects.length === 0) {
    console.log('No active projects are available for this credential.');
    return;
  }
  for (const item of projects) {
    const record = asRecord(item);
    if (record) printProjectLine(record, stringValue(record.projectId) === currentProjectId || record.isCurrent === true);
  }
}

async function fetchProjects(endpoint: string, argv: string[]): Promise<Record<string, unknown>> {
  return fetchJson(`${endpoint}/cli/projects`, {
    headers: buildRemoteHeaders(endpoint, argv),
  }, 'project.http.failed');
}

async function component(argv: string[]): Promise<void> {
  const subcommand = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'list';
  const rest = argv.slice(argv[0] && !argv[0].startsWith('--') ? 1 : 0);
  switch (subcommand) {
    case 'list':
      await componentList(rest);
      break;
    case 'create':
      await componentCreate(rest);
      break;
    default:
      fail(`Unknown component command: ${subcommand}`, 'component.command.unknown', 2);
  }
}

async function componentList(argv: string[]): Promise<void> {
  const endpoint = resolveEndpoint('component', argv);
  const params = new URLSearchParams();
  const componentId = valueAfter(argv, '--component-id') ?? positionalArgs(argv)[0];
  if (componentId) params.set('componentId', assertComponentId(componentId));
  const query = params.toString();
  const payload = await fetchJson(`${endpoint}/components/marketplace/self/components${query ? `?${query}` : ''}`, {
    headers: buildRemoteHeaders(endpoint, argv),
  }, 'component.list.http.failed');
  const output = {
    ...payload,
    command: 'component.list',
    endpoint,
    diagnostic: diagnostic('component.list.completed', 'info', 'PromptFrame project components listed.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  for (const item of arrayValue(payload.declarations)) {
    const declaration = asRecord(item);
    if (declaration) printComponentDeclarationLine(declaration);
  }
}

async function componentCreate(argv: string[]): Promise<void> {
  const endpoint = resolveEndpoint('component', argv);
  const componentId = assertComponentId(requiredArg(positionalArgs(argv)[0], 'component create requires <component-id>.', 'component.id_missing'));
  const displayName = requiredArg(
    valueAfter(argv, '--display-name') ?? valueAfter(argv, '--name') ?? displayNameFromComponentId(componentId),
    'component create requires --display-name <name>.',
    'component.display_name_missing',
  );
  const description = valueAfter(argv, '--description');
  const payload = compactRecord({
    componentId,
    displayName,
    description,
  });
  const response = await fetchJson(`${endpoint}/components/marketplace/self/components`, {
    method: 'POST',
    headers: {
      ...buildRemoteHeaders(endpoint, argv),
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  }, 'component.create.http.failed');
  const output = {
    ...response,
    command: 'component.create',
    endpoint,
    diagnostic: diagnostic('component.create.completed', 'info', 'PromptFrame project component declared.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  const declaration = asRecord(response.declaration);
  if (declaration) printComponentDeclarationLine(declaration);
}

function printComponentDeclarationLine(declaration: Record<string, unknown>): void {
  const componentId = stringValue(declaration.componentId) ?? 'unknown';
  const status = stringValue(declaration.status) ?? 'unknown';
  const displayName = stringValue(declaration.displayName) ?? componentId;
  console.log(`${componentId}\t${status}\t${displayName}`);
}

function printProjectLine(project: Record<string, unknown>, current: boolean): void {
  const prefix = current ? '*' : '-';
  const projectId = stringValue(project.projectId) ?? 'unknown';
  const name = stringValue(project.name) ?? projectId;
  const role = stringValue(project.role) ?? 'unknown';
  const visibility = stringValue(project.visibility) ?? 'unknown';
  console.log(`${prefix} ${name} (${projectId}) role=${role} visibility=${visibility}`);
}

async function ciToken(argv: string[]): Promise<void> {
  const subcommand = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'list';
  switch (subcommand) {
    case 'create':
      await createSelfCiToken(argv.slice(1));
      break;
    case 'list':
      await listSelfCiTokens(argv.slice(1));
      break;
    case 'revoke':
      await revokeSelfCiToken(argv.slice(1));
      break;
    default:
      fail('ci-token supports: create, list, revoke.', 'ci_token.subcommand.unsupported', 2);
  }
}

async function createSelfCiToken(argv: string[]): Promise<void> {
  const endpoint = resolveEndpoint('ci-token.create', argv);
  const name = requiredValue(argv, '--name');
  const scopes = valuesAfter(argv, '--scope');
  const uploadTargets = [
    ...valuesAfter(argv, '--upload-target'),
    ...valuesAfter(argv, '--allowed-upload-target'),
  ];
  const payload = {
    contractVersion: CLI_AUTH_CONTRACT_VERSION,
    name,
    scopes: scopes.length > 0 ? scopes : ['component.upload'],
    allowedUploadTargets: uploadTargets.length > 0 ? uploadTargets : ['project_private_generation'],
    expiresAt: valueAfter(argv, '--expires-at') ?? defaultCiTokenExpiresAt(),
    reason: valueAfter(argv, '--reason') ?? 'Self-service CI token created by PromptFrame CLI.',
  };
  const response = await fetchJson(`${endpoint}/cli/tokens/self`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...buildRemoteHeaders(endpoint, argv),
    },
    body: JSON.stringify(payload),
  }, 'ci_token.create.http.failed');
  const output = {
    ...response,
    command: 'ci-token.create',
    endpoint,
    diagnostic: diagnostic('ci_token.create.completed', 'info', 'Self-service CI token created. Store the token secret securely; it is shown only once.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  const token = asRecord(response.token);
  console.log(`Created CI token: ${stringValue(token?.tokenId) ?? 'unknown'}`);
  console.log('Token secret is shown once. Store it in your CI secret manager now.');
  console.log(`Secret: ${stringValue(response.tokenSecret) ?? '<missing>'}`);
}

async function listSelfCiTokens(argv: string[]): Promise<void> {
  const endpoint = resolveEndpoint('ci-token.list', argv);
  const params = new URLSearchParams();
  appendOptionalParam(params, 'pageSize', valueAfter(argv, '--page-size') ?? valueAfter(argv, '--limit'));
  appendOptionalParam(params, 'cursor', valueAfter(argv, '--cursor'));
  appendOptionalParam(params, 'tokenId', valueAfter(argv, '--token-id'));
  appendOptionalParam(params, 'name', valueAfter(argv, '--name'));
  appendOptionalParam(params, 'status', valueAfter(argv, '--status'));
  appendOptionalParam(params, 'scope', valueAfter(argv, '--scope'));
  appendOptionalParam(params, 'uploadTarget', valueAfter(argv, '--upload-target'));
  const query = params.toString();
  const response = await fetchJson(`${endpoint}/cli/tokens/self${query ? `?${query}` : ''}`, {
    headers: buildRemoteHeaders(endpoint, argv),
  }, 'ci_token.list.http.failed');
  const output = {
    ...response,
    command: 'ci-token.list',
    endpoint,
    diagnostic: diagnostic('ci_token.list.completed', 'info', 'Self-service CI token list fetched.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  const tokens = arrayValue(response.items).length > 0 ? arrayValue(response.items) : arrayValue(response.tokens);
  if (tokens.length === 0) {
    console.log('No self-service CI tokens found for this credential.');
    return;
  }
  for (const item of tokens) {
    const token = asRecord(item);
    if (!token) continue;
    const status = token.revokedAt ? 'revoked' : 'active';
    console.log(`${stringValue(token.tokenId) ?? 'unknown'} ${stringValue(token.name) ?? ''} ${status}`.trim());
  }
}

async function revokeSelfCiToken(argv: string[]): Promise<void> {
  const tokenId = requiredArg(argv[0], 'ci-token revoke requires a token id', 'ci_token.revoke.token_id.missing');
  const endpoint = resolveEndpoint('ci-token.revoke', argv);
  const response = await fetchJson(`${endpoint}/cli/tokens/self/${encodeURIComponent(tokenId)}/revoke`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...buildRemoteHeaders(endpoint, argv),
    },
    body: JSON.stringify({
      contractVersion: CLI_AUTH_CONTRACT_VERSION,
      reason: valueAfter(argv, '--reason') ?? 'Self-service CI token revoked by PromptFrame CLI.',
    }),
  }, 'ci_token.revoke.http.failed');
  const output = {
    ...response,
    command: 'ci-token.revoke',
    endpoint,
    diagnostic: diagnostic('ci_token.revoke.completed', 'info', 'Self-service CI token revoked.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  const token = asRecord(response.token);
  console.log(`Revoked CI token: ${stringValue(token?.tokenId) ?? tokenId}`);
}

function defaultCiTokenExpiresAt(): string {
  return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
}

function appendOptionalParam(params: URLSearchParams, key: string, value: string | undefined): void {
  if (value) params.set(key, value);
}

async function logout(argv: string[]): Promise<void> {
  const endpoint = resolveEndpoint('logout', argv);
  const identity = accountRoute?.identity ?? readAccountIdentity(readConfig(argv).accountIdentity);
  const tokenSecret = resolveBearerToken(endpoint, argv);
  if (!tokenSecret) {
    fail(
      'No PromptFrame CLI credential found for this endpoint. Nothing was revoked.',
      'cli.auth.login_required',
      2,
    );
  }
  const payload = await fetchJson(`${endpoint}/cli/auth/logout`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${tokenSecret}`,
    },
  }, 'logout.http.failed');
  const clearedLocalCredential = clearStoredCredential(endpoint, tokenSecret, argv);
  let indexCleanup: string | undefined;
  if (identity) {
    try { forgetCliCredential(accountsRoot(), identity, resolveConfigPath(argv), tokenSecret); indexCleanup = 'checked'; }
    catch { indexCleanup = 'unavailable'; }
  }
  const output = {
    ...payload,
    command: 'logout',
    endpoint,
    clearedLocalCredential,
    ...(indexCleanup && {indexCleanup}),
    diagnostic: diagnostic('logout.completed', 'info', 'PromptFrame CLI credential revoked.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`Logged out from ${endpoint}.`);
  console.log(clearedLocalCredential ? 'Local credential cleared.' : 'No matching local credential was stored.');
}

function configure(argv: string[]): void {
  const current = readConfig(argv);
  const next = {...current, ...compactRecord({
    endpoint: valueAfter(argv, '--endpoint') ? normalizeEndpoint(requiredValue(argv, '--endpoint')) : current.endpoint,
    tenantId: valueAfter(argv, '--tenant-id') ?? current.tenantId,
    userId: valueAfter(argv, '--user-id') ?? current.userId,
    projectId: valueAfter(argv, '--project-id') ?? current.projectId,
    sessionId: valueAfter(argv, '--session-id') ?? current.sessionId,
  })};
  if (hasFlag(argv, '--show')) {
    printJson({ configPath: resolveConfigPath(argv), config: redactConfig(next) });
    return;
  }
  const changed = ['--endpoint', '--tenant-id', '--user-id', '--project-id', '--session-id']
    .some((flag) => valueAfter(argv, flag) !== undefined);
  if (!changed) {
    printJson({ configPath: resolveConfigPath(argv), config: redactConfig(next) });
    return;
  }
  writeConfig(argv, next);
  printJson({
    command: 'configure',
    configPath: resolveConfigPath(argv),
    config: redactConfig(next),
    diagnostic: diagnostic('configure.completed', 'info', 'Local PromptFrame CLI config written.'),
  });
}

function setupCi(argv: string[]): void {
  const provider = valueAfter(argv, '--provider') ?? 'github';
  if (provider !== 'github') {
    fail(`Unsupported CI provider: ${provider}.`, 'setup_ci.provider.unsupported', 2);
  }
  const targetDir = resolve(setupCiTargetDir(argv));
  const workspaceMode = hasFlag(argv, '--workspace') || existsSync(workspaceConfigPath(targetDir));
  const upgradeMode = hasFlag(argv, '--upgrade');
  const dryRun = hasFlag(argv, '--dry-run');
  const workspaceReports = workspaceMode ? collectWorkspaceComponentReports(targetDir) : [];
  const workflowPath = workflowPathForMode(targetDir, workspaceMode);
  const workflow = workspaceMode
    ? workspaceCiWorkflow(promptFrameWorkflowHeader('--workspace'), JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version,
      (cli, directory) => promptFramePublicReviewStep('$' + '{{ vars.PROMPTFRAME_API_BASE }}', cli, directory))
    : promptFrameGithubWorkflow();
  if (!dryRun && workspaceMode && existsSync(workflowPathForMode(targetDir, false))) {
    fail('Review and remove or disable the existing .github/workflows/promptframe-component.yml before enabling workspace CI.',
      'setup_ci.workflow.conflicting_single', 2);
  }
  if (existsSync(workflowPath) && upgradeMode) {
    const existing = readFileSync(workflowPath, 'utf8');
    const upgrade = inspectPromptFrameWorkflow(existing, targetDir, workspaceMode);
    if (!upgrade.managed) {
      fail(
        `Existing workflow at ${workflowPath} does not look like a PromptFrame-managed workflow. Use --force only after reviewing it manually.`,
        'setup_ci.workflow.unmanaged',
      );
    }
    const workflowReport = {
      ...upgrade,
      ...(!dryRun && upgrade.stale ? { previousVersion: upgrade.currentVersion } : {}),
    };
    const output = {
      success: true,
      command: 'setup-ci',
      provider,
      ...(workspaceMode ? {
        workspace: true,
        components: workspaceReports.map(({ id, path }) => ({ id, path })),
      } : {}),
      workflowPath,
      dryRun,
      workflow: workflowReport,
      diagnostic: upgrade.stale
        ? diagnostic(dryRun ? 'setup_ci.workflow.upgrade_available' : 'setup_ci.workflow.upgraded', dryRun ? 'warning' : 'info', upgrade.message)
        : diagnostic('setup_ci.workflow.current', 'info', 'PromptFrame GitHub Actions workflow is already current.'),
    };
    if (upgrade.stale && !dryRun) {
      mkdirSync(dirname(workflowPath), { recursive: true });
      writeFileSync(workflowPath, workflow, 'utf8');
    }
    if (hasFlag(argv, '--json')) {
      printJson(output);
      return;
    }
    console.log(upgrade.message);
    if (upgrade.stale) console.log(`Repair: ${upgrade.repairCommand}`);
    return;
  }
  if (existsSync(workflowPath) && !hasFlag(argv, '--force')) {
    fail(
      `PromptFrame GitHub workflow already exists at ${workflowPath}. Use --upgrade to refresh a PromptFrame-managed workflow or --force to overwrite.`,
      'setup_ci.workflow.exists',
    );
  }
  if (!dryRun) {
    mkdirSync(dirname(workflowPath), { recursive: true });
    writeFileSync(workflowPath, workflow, 'utf8');
  }
  const output = {
    success: true,
    command: 'setup-ci',
    provider,
    ...(workspaceMode ? {
      workspace: true,
      components: workspaceReports.map(({ id, path }) => ({ id, path })),
    } : {}),
    workflowPath,
    requiredSecrets: ['PROMPTFRAME_CI_TOKEN'],
    requiredVariables: ['PROMPTFRAME_API_BASE'],
    ...(workspaceMode ? { optionalVariables: ['RUNNER_LABELS', 'PROMPTFRAME_CI_ENVIRONMENT'] } : {}),
    dryRun,
    workflow: {
      currentVersion: null,
      latestVersion: workspaceMode ? PROMPTFRAME_WORKSPACE_WORKFLOW_VERSION : PROMPTFRAME_WORKFLOW_VERSION,
      stale: false,
      message: 'PromptFrame GitHub Actions workflow template is current.',
      repairCommand: setupCiUpgradeCommand(targetDir, workspaceMode),
    },
    pullRequestMode: 'check_only',
    pushMode: 'upload',
    diagnostic: diagnostic(dryRun ? 'setup_ci.github.dry_run' : 'setup_ci.github.completed', 'info', dryRun
      ? 'PromptFrame GitHub Actions workflow dry-run completed.'
      : 'PromptFrame GitHub Actions workflow written.'),
  };
  if (hasFlag(argv, '--json')) {
    printJson(output);
    return;
  }
  console.log(`${dryRun ? 'Would write' : 'Wrote'} PromptFrame GitHub workflow: ${workflowPath}`);
  console.log('Add repository secret PROMPTFRAME_CI_TOKEN and variable PROMPTFRAME_API_BASE before enabling upload on main/release.');
}

function setupCiTargetDir(argv: string[]): string {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith('--')) {
      if (!arg.includes('=') && ['--provider', '--config'].includes(arg)) index += 1;
      continue;
    }
    return arg;
  }
  return '.';
}

function workflowPathForMode(root: string, workspaceMode: boolean): string {
  return join(
    root,
    '.github',
    'workflows',
    workspaceMode ? 'promptframe-workspace.yml' : 'promptframe-component.yml',
  );
}

function promptFrameWorkflowHeader(modeFlag: '' | '--workspace'): string {
  const command = modeFlag ? `promptframe setup-ci ${modeFlag}` : 'promptframe setup-ci';
  const version = modeFlag ? PROMPTFRAME_WORKSPACE_WORKFLOW_VERSION : PROMPTFRAME_WORKFLOW_VERSION;
  return `# promptframe-workflow-version: ${version}
# Generated by ${command}. Keep this header when editing manually.`;
}

function setupCiUpgradeCommand(targetDir: string, workspaceMode: boolean): string {
  const displayDir = targetDir || '.';
  return [
    'npx promptframe setup-ci',
    shellQuote(displayDir),
    '--provider github',
    workspaceMode ? '--workspace' : '',
    '--upgrade',
  ].filter(Boolean).join(' ');
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:@-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function inspectPromptFrameWorkflow(
  content: string,
  targetDir: string,
  workspaceMode: boolean,
): {
  managed: boolean;
  currentVersion: number | null;
  latestVersion: number;
  stale: boolean;
  message: string;
  repairCommand: string;
} {
  const currentVersion = promptFrameWorkflowVersion(content);
  const managed = workspaceMode ? /^# Generated by promptframe setup-ci --workspace\./m.test(content) : currentVersion !== undefined
    || /PromptFrame Component(?: Workspace)?/i.test(content)
    || /\bpromptframe\b/i.test(content);
  const latestVersion = workspaceMode ? PROMPTFRAME_WORKSPACE_WORKFLOW_VERSION : PROMPTFRAME_WORKFLOW_VERSION;
  const stale = currentVersion === undefined || currentVersion < latestVersion;
  const repairCommand = setupCiUpgradeCommand(targetDir, workspaceMode);
  const displayVersion = currentVersion === undefined ? 'missing' : String(currentVersion);
  return {
    managed,
    currentVersion: currentVersion ?? null,
    latestVersion,
    stale,
    message: stale
      ? `PromptFrame workflow 模板已过期：当前版本 ${displayVersion}，最新版本 ${latestVersion}。`
      : `PromptFrame workflow 模板已是最新版本 ${latestVersion}。`,
    repairCommand,
  };
}

function promptFrameWorkflowVersion(content: string): number | undefined {
  const match = content.match(/^#\s*promptframe-workflow-version:\s*(\d+)\s*$/m);
  if (!match) return undefined;
  const version = Number(match[1]);
  return Number.isInteger(version) ? version : undefined;
}

function workflowTemplateDiagnosticsForInput(input: ResolvedComponentInput): ComponentDiagnostic[] {
  if (input.source.mode !== 'single_component') return [];
  return workflowTemplateDiagnostics(workflowPathForMode(input.dir, false), false, input.dir);
}

function workflowTemplateDiagnostics(
  workflowPath: string,
  workspaceMode: boolean,
  targetDir: string,
): ComponentDiagnostic[] {
  if (!existsSync(workflowPath)) return [];
  const inspection = inspectPromptFrameWorkflow(readFileSync(workflowPath, 'utf8'), targetDir, workspaceMode);
  if (!inspection.managed || !inspection.stale) return [];
  return [{
    code: 'setup_ci.workflow.stale',
    severity: 'warning',
    stage: 'validate',
    message: inspection.message,
    repairHint: inspection.repairCommand,
  }];
}

function promptFramePublicReviewStep(apiBaseVariable: string, cli = 'npx promptframe', directory?: string): string {
  const enabled = '$' + "{{ startsWith(github.ref, 'refs/tags/') && vars.PROMPTFRAME_REQUEST_PUBLIC_ON_TAG == 'true' }}";
  const token = '$' + '{{ secrets.PROMPTFRAME_PUBLIC_REVIEW_TOKEN }}';
  const buildId = '$' + '{{ steps.upload.outputs.build_id }}';
  return `      - name: Request public review of this exact ready version
        if: ${enabled}
${directory ? `        working-directory: ${directory}\n` : ''}        env:
          PROMPTFRAME_API_BASE: ${apiBaseVariable}
          PROMPTFRAME_CI_TOKEN: ${token}
          PROMPTFRAME_BUILD_ID: ${buildId}
        run: |
          test -n "$PROMPTFRAME_CI_TOKEN" || { echo "Configure a project token with component.public.request."; exit 1; }
          ${cli} public-request "$PROMPTFRAME_BUILD_ID" --request-id "public-review-$GITHUB_RUN_ID-$PROMPTFRAME_BUILD_ID" --json
`;
}

function promptFrameGithubWorkflow(): string {
  const apiBaseVariable = '$' + '{{ vars.PROMPTFRAME_API_BASE }}';
  const ciTokenSecret = '$' + '{{ secrets.PROMPTFRAME_CI_TOKEN }}';
  return `${promptFrameWorkflowHeader('')}

name: PromptFrame Component

on:
  pull_request:
  push:
    branches: [main]
    tags:
      - 'v*'
      - 'component-*'

permissions:
  contents: read

jobs:
  check:
    name: PromptFrame check
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: npm
      - run: npm install
      - name: Validate component package
        env:
          PROMPTFRAME_API_BASE: ${apiBaseVariable}
        run: |
          set +e
          npx promptframe check . --json > promptframe-check.json
          CHECK_EXIT=$?
          set -e
          node <<'NODE'
          const fs = require('node:fs');
          const payload = JSON.parse(fs.readFileSync('promptframe-check.json', 'utf8'));
          const diagnostics = Array.isArray(payload.diagnostics) ? payload.diagnostics : [];
          for (const item of diagnostics) {
            const code = String(item.code || 'promptframe.diagnostic');
            const message = String(item.message || code).replace(/\\r?\\n/g, ' ');
            if (item.severity === 'error') {
              console.log(\`::error title=\${code}::\${message}\`);
            } else {
              console.log(\`::warning title=\${code}::\${message}\`);
            }
          }
          const summary = process.env.GITHUB_STEP_SUMMARY;
          if (summary) {
            fs.appendFileSync(summary, [
              '### PromptFrame check',
              '',
              \`- Diagnostic: \\\`\${payload.diagnostic?.code || 'unknown'}\\\`\`,
              \`- Freshness: \\\`\${payload.freshness?.status || 'unknown'}\\\`\`,
              \`- Diagnostics: \\\`\${diagnostics.length}\\\`\`,
              '',
            ].join('\\n'));
          }
          NODE
          exit "$CHECK_EXIT"
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: promptframe-check-report
          path: promptframe-check.json

  upload:
    name: PromptFrame upload
    if: github.event_name == 'push'
    needs: check
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: npm
      - run: npm install
      - name: Upload component to PromptFrame
        id: upload
        env:
          PROMPTFRAME_API_BASE: ${apiBaseVariable}
          PROMPTFRAME_CI_TOKEN: ${ciTokenSecret}
        run: |
          set -euo pipefail
          PROMPTFRAME_VERSION_NOTES=$(node <<'NODE'
          const fs = require('node:fs');
          let notes = process.env.PROMPTFRAME_VERSION_NOTES || '';
          if (!notes && process.env.GITHUB_EVENT_PATH) {
            try {
              const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
              notes = event.head_commit?.message || event.pull_request?.title || '';
            } catch {}
          }
          notes = String(notes || process.env.GITHUB_REF_NAME || process.env.GITHUB_SHA || 'PromptFrame component upload')
            .split(/\\r?\\n/)[0]
            .trim()
            .slice(0, 1000);
          process.stdout.write(notes);
          NODE
          )
          npx promptframe upload . --endpoint "$PROMPTFRAME_API_BASE" --release-notes "$PROMPTFRAME_VERSION_NOTES" --json | tee promptframe-upload.json
          BUILD_ID=$(node <<'NODE'
          const fs = require('node:fs');
          const payload = JSON.parse(fs.readFileSync('promptframe-upload.json', 'utf8'));
          process.stdout.write(String(payload.jobId || payload.buildId || payload.build?.buildId || ''));
          NODE
          )
          if [ -z "$BUILD_ID" ]; then
            echo "PromptFrame upload response did not include a build id." >&2
            exit 1
          fi
          set +e
          npx promptframe status "$BUILD_ID" --endpoint "$PROMPTFRAME_API_BASE" --json --fail-on-build-failed | tee promptframe-status.json
          STATUS_EXIT=\${PIPESTATUS[0]}
          set -e
          node <<'NODE'
          const fs = require('node:fs');
          const payload = JSON.parse(fs.readFileSync('promptframe-upload.json', 'utf8'));
          const status = JSON.parse(fs.readFileSync('promptframe-status.json', 'utf8'));
          const build = status.build || {};
          const buildId = payload.jobId || payload.buildId || build.buildId || 'unknown';
          if (!/^[A-Za-z0-9_.:-]{1,160}$/.test(buildId)) throw new Error('Invalid platform build identity.');
          if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'build_id=' + buildId + '\\n');
          const buildStatus = String(build.status || status.status || payload.status || 'queued');
          const versionNotes = String(payload.versionNotes || build.versionNotes || process.env.PROMPTFRAME_VERSION_NOTES || '').replace(/\\r?\\n/g, ' ').slice(0, 300);
          const diagnostics = Array.isArray(build.diagnostics) ? build.diagnostics : [];
          const firstError = diagnostics.find((item) => item && item.severity === 'error') || diagnostics[0] || {};
          if (['failed', 'cancelled', 'canceled'].includes(buildStatus.toLowerCase())) {
            const message = [
              \`buildId=\${buildId}\`,
              \`status=\${buildStatus}\`,
              firstError.code ? \`code=\${firstError.code}\` : '',
              firstError.message ? \`message=\${String(firstError.message).replace(/\\r?\\n/g, ' ').slice(0, 300)}\` : '',
            ].filter(Boolean).join(' ');
            console.log(\`::error title=PromptFrame platform build failed::\${message}\`);
          }
          const summary = process.env.GITHUB_STEP_SUMMARY;
          if (summary) {
            fs.appendFileSync(summary, [
              '### PromptFrame upload',
              '',
              \`- Diagnostic: \\\`\${payload.diagnostic?.code || 'unknown'}\\\`\`,
              versionNotes ? \`- Version notes: \${versionNotes}\` : '',
              \`- Build ID: \\\`\${buildId}\\\`\`,
              \`- Platform build status: \\\`\${buildStatus}\\\`\`,
              firstError.code ? \`- Top diagnostic: \\\`\${firstError.code}\\\`\` : '- Top diagnostic: none',
              firstError.message ? \`- Message: \${String(firstError.message).replace(/\\r?\\n/g, ' ').slice(0, 300)}\` : '',
              '',
            ].filter(Boolean).join('\\n'));
          }
          NODE
          exit "$STATUS_EXIT"
${promptFramePublicReviewStep(apiBaseVariable)}      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: promptframe-upload-report
          path: |
            promptframe-upload.json
            promptframe-status.json
`;
}

function resolveEndpoint(commandName: string, argv: string[]): string {
  if (accountRoute) return accountRoute.endpoint;
  const config = readConfig(argv);
  const credential = asRecord(config.credential);
  const projectContext = readProjectContext(argv);
  const endpoint = valueAfter(argv, '--endpoint')
    ?? process.env.PROMPTFRAME_API_BASE
    ?? process.env.REMOTION_MEDIA_API_BASE
    ?? stringValue(config.endpoint)
    ?? stringValue(credential?.endpoint)
    ?? projectContext?.endpoint;
  if (!endpoint) {
    fail(
      `${commandName} requires --endpoint, PROMPTFRAME_API_BASE, REMOTION_MEDIA_API_BASE, local config, or .promptframerc. No default production endpoint is embedded in the public CLI.`,
      `${commandName}.endpoint.missing`,
      2,
    );
  }
  return normalizeEndpoint(endpoint);
}

function resolveOptionalEndpoint(argv: string[]): string | undefined {
  if (accountRoute) return accountRoute.endpoint;
  const config = readConfig(argv);
  const credential = asRecord(config.credential);
  const projectContext = readProjectContext(argv);
  const endpoint = valueAfter(argv, '--endpoint')
    ?? stringValue(process.env.PROMPTFRAME_API_BASE)
    ?? stringValue(process.env.REMOTION_MEDIA_API_BASE)
    ?? stringValue(config.endpoint)
    ?? stringValue(credential?.endpoint)
    ?? projectContext?.endpoint;
  return endpoint ? normalizeEndpoint(endpoint) : undefined;
}

function buildContextHeaders(argv: string[]): Record<string, string> {
  const config = readConfig(argv);
  return compactRecord({
    'x-tenant-id': valueAfter(argv, '--tenant-id') ?? stringValue(config.tenantId),
    'x-user-id': valueAfter(argv, '--user-id') ?? stringValue(config.userId),
    'x-project-id': valueAfter(argv, '--project-id') ?? stringValue(config.projectId),
    'x-session-id': valueAfter(argv, '--session-id') ?? stringValue(config.sessionId),
    'x-auth-roles': valueAfter(argv, '--auth-roles') ?? stringValue(process.env.PROMPTFRAME_AUTH_ROLES) ?? stringValue(config.authRoles),
    'x-auth-permissions': valueAfter(argv, '--auth-permissions') ?? stringValue(process.env.PROMPTFRAME_AUTH_PERMISSIONS) ?? stringValue(config.authPermissions),
  });
}

function buildRemoteHeaders(
  endpoint: string,
  argv: string[],
  options: { requireAuth?: boolean; config?: Record<string, unknown> } = {},
): Record<string, string> {
  const bearerToken = resolveBearerToken(endpoint, argv, options.config);
  if (bearerToken) {
    return {
      authorization: `Bearer ${bearerToken}`,
      ...(accountRoute && {[EXPECTED_IDENTITY_HEADER]: JSON.stringify(accountRoute.identity)}),
    };
  }
  const contextHeaders = buildContextHeaders(argv);
  const hasDevHeaders = Object.keys(contextHeaders).some((name) => [
    'x-tenant-id',
    'x-user-id',
    'x-auth-roles',
    'x-auth-permissions',
  ].includes(name));
  if (isFormalEndpoint(endpoint) && hasDevHeaders) {
    fail(
      `Formal PromptFrame endpoints do not accept dev identity headers. Run promptframe login --endpoint ${endpoint}, or set PROMPTFRAME_CI_TOKEN to a scoped CI token and retry without --auth-roles/--auth-permissions.`,
      'cli.auth.dev_header_formal_endpoint_forbidden',
    );
  }
  if (isFormalEndpoint(endpoint) && options.requireAuth !== false) {
    fail(
      'No PromptFrame CLI credential found for this endpoint. Run promptframe login --endpoint <url> or provide PROMPTFRAME_CI_TOKEN.',
      'cli.auth.login_required',
      2,
    );
  }
  return contextHeaders;
}

function buildSecurityPolicyHeaders(): Record<string, string> {
  return {
    'x-promptframe-security-policy-version': PROMPTFRAME_PUBLIC_SECURITY_POLICY.policyVersion,
    'x-promptframe-security-policy-digest': PROMPTFRAME_PUBLIC_SECURITY_POLICY_DIGEST,
    'x-promptframe-security-evaluator-mode': SECURITY_EVALUATOR_MODE,
  };
}

function resolveBearerToken(endpoint: string, argv: string[], config = readConfig(argv)): string | undefined {
  if (accountRoute) {
    if (endpoint !== accountRoute.endpoint) throw accountError('cli.auth.platform_mismatch');
    return stringValue(asRecord(accountRoute.config.credential)?.tokenSecret);
  }
  const explicit = valueAfter(argv, '--token')
    ?? process.env.PROMPTFRAME_CI_TOKEN
    ?? process.env.PROMPTFRAME_CLI_TOKEN
    ?? process.env.PROMPTFRAME_AUTH_TOKEN;
  try { return cliBearerToken({ endpoint, explicit, configuration: config }); }
  catch { return fail('Stored PromptFrame CLI credential is expired. Run promptframe login again.', 'cli.auth.token_expired', 2); }
}

async function captureUploadAuthorization(endpoint: string, argv: string[], target: AuthoringUploadTarget): Promise<UploadAuthorization> {
  const expected = selectedAccount(argv);
  const config = readConfig(argv);
  if (expected && !accountRoute?.verified) await requireAccountBinding(endpoint, expected);
  const headers = buildRemoteHeaders(endpoint, argv, { config });
  const summary = describeAuthForEndpoint(endpoint, argv, config);
  let verified = accountRoute?.verified;
  if (expected) {
    verified ??= await readBoundCredential(endpoint, headers.authorization, expected);
    const allowedTargets = verified.allowedUploadTargets;
    if (!Array.isArray(allowedTargets) || !Array.isArray(verified.scopes)) throw accountError('cli.auth.identity_check_unavailable');
    if (!verified.scopes.includes('component.upload') || (allowedTargets.length > 0 && !allowedTargets.includes(target))) {
      throw accountError('cli.auth.scope_missing');
    }
  } else if (headers.authorization) {
    verified = await readDisplayIdentity(endpoint, {authorization: headers.authorization});
  }
  const sessionId=valueAfter(argv,'--session-id');
  const work=sessionId?{sessionId,projectId:valueAfter(argv,'--project-id')??readProjectContext(argv)?.projectId
    ??stringValue(config.projectId)??'',intentId:valueAfter(argv,'--request-id')??randomUUID()}:undefined;
  if(work)componentUploadWorkTarget(work,'sha256:'+'0'.repeat(64));
  return { headers, summary, expected, observation: clientObservation(verified, resolveConfigPath(argv)),...(work?{work}:{}) };
}

function describeAuthForEndpoint(endpoint: string, argv: string[], config: Record<string, unknown>): Record<string, string> | undefined {
  if (accountRoute) return compactRecord({source: 'selected-account', tokenKind: asRecord(config.credential)?.tokenKind});
  if (valueAfter(argv, '--token')) {
    return { tokenKind: 'explicit', source: '--token' };
  }
  if (process.env.PROMPTFRAME_CI_TOKEN) {
    return { tokenKind: 'ci', source: 'PROMPTFRAME_CI_TOKEN' };
  }
  if (process.env.PROMPTFRAME_CLI_TOKEN) {
    return { tokenKind: 'human', source: 'PROMPTFRAME_CLI_TOKEN' };
  }
  if (process.env.PROMPTFRAME_AUTH_TOKEN) {
    return { tokenKind: 'bearer', source: 'PROMPTFRAME_AUTH_TOKEN' };
  }
  const credential = asRecord(config.credential);
  if (credential && normalizeEndpoint(stringValue(credential.endpoint) ?? '') === normalizeEndpoint(endpoint)) {
    return compactRecord({
      tokenId: stringValue(credential.tokenId),
      tokenKind: stringValue(credential.tokenKind),
      expiresAt: stringValue(credential.expiresAt),
      source: 'stored',
    });
  }
  return undefined;
}

function describeAuthFromWhoamiPayload(payload: Record<string, unknown>): Record<string, string> {
  return compactRecord({
    tokenId: stringValue(payload.tokenId),
    tokenKind: stringValue(payload.tokenKind),
    expiresAt: stringValue(payload.expiresAt),
    source: 'server',
  });
}

function printAuthSummary(auth: Record<string, unknown> | undefined): void {
  if (!auth) return;
  const tokenKind = stringValue(auth.tokenKind) ?? 'unknown';
  const tokenId = stringValue(auth.tokenId);
  const expiresAt = stringValue(auth.expiresAt);
  const source = stringValue(auth.source);
  const pieces = [
    tokenKind,
    tokenId,
    '/',
    expiresAt ? `expires ${expiresAt}` : 'expires unknown',
    source ? `(${source})` : '',
  ].filter(Boolean);
  console.log(`Token: ${pieces.join(' ')}`);
}

function buildStoredCredential(
  endpoint: string,
  tokenSecret: string,
  whoamiPayload: Record<string, unknown>,
): Record<string, string> {
  const principal = asRecord(whoamiPayload.principal);
  return compactRecord({
    contractVersion: stringValue(whoamiPayload.contractVersion) ?? 'cli-auth.v0.1.0',
    endpoint,
    tokenId: stringValue(whoamiPayload.tokenId),
    tokenKind: stringValue(whoamiPayload.tokenKind) ?? 'human',
    displayIdentifier: stringValue(principal?.displayIdentifier) ?? stringValue(principal?.email),
    tenantId: stringValue(principal?.tenantId),
    projectId: stringValue(principal?.projectId),
    expiresAt: stringValue(whoamiPayload.expiresAt),
    tokenSecret,
  });
}

function buildStoredCredentialFromDevice(
  endpoint: string,
  payload: Record<string, unknown>,
): Record<string, string> {
  const credential = asRecord(payload.credential);
  if (!credential) {
    fail('PromptFrame browser login approval did not include a credential.', 'cli.auth.device_credential_missing', 2);
  }
  const tokenSecret = stringValue(credential.tokenSecret);
  if (!tokenSecret) {
    fail('PromptFrame browser login approval did not include a token secret.', 'cli.auth.device_credential_missing', 2);
  }
  return compactRecord({
    contractVersion: stringValue(credential.contractVersion) ?? CLI_AUTH_CONTRACT_VERSION,
    endpoint: stringValue(credential.endpoint) ?? endpoint,
    tokenId: stringValue(credential.tokenId),
    tokenKind: stringValue(credential.tokenKind) ?? 'human',
    displayIdentifier: stringValue(credential.displayIdentifier),
    tenantId: stringValue(credential.tenantId),
    projectId: stringValue(credential.projectId),
    expiresAt: stringValue(credential.expiresAt),
    tokenSecret,
  });
}

function redactCredential(credential: Record<string, unknown>): Record<string, string> {
  return compactRecord({
    contractVersion: stringValue(credential.contractVersion),
    endpoint: stringValue(credential.endpoint),
    tokenId: stringValue(credential.tokenId),
    tokenKind: stringValue(credential.tokenKind),
    displayIdentifier: stringValue(credential.displayIdentifier),
    tenantId: stringValue(credential.tenantId),
    projectId: stringValue(credential.projectId),
    expiresAt: stringValue(credential.expiresAt),
  });
}

function redactDeviceStart(payload: Record<string, unknown>): Record<string, string> {
  return compactRecord({
    contractVersion: stringValue(payload.contractVersion) ?? CLI_AUTH_CONTRACT_VERSION,
    userCode: stringValue(payload.userCode),
    verificationUri: stringValue(payload.verificationUri),
    verificationUriComplete: stringValue(payload.verificationUriComplete),
    expiresAt: stringValue(payload.expiresAt),
  });
}

function clearStoredCredential(endpoint: string, tokenSecret: string, argv: string[]): boolean {
  // A revoked request can finish after another login rotated this profile.
  const current = readCliConfiguration(resolveConfigPath(argv));
  const credential = asRecord(current.credential);
  if (
    !credential
    || normalizeEndpoint(stringValue(credential.endpoint) ?? '') !== normalizeEndpoint(endpoint)
    || stringValue(credential.tokenSecret) !== tokenSecret
  ) {
    return false;
  }
  const { credential: _credential, ...rest } = current;
  writeConfig(argv, rest);
  return true;
}

function isFormalEndpoint(endpoint: string): boolean {
  try {
    const hostname = new URL(endpoint).hostname.toLowerCase();
    return ![
      'localhost',
      '127.0.0.1',
      '::1',
      '0.0.0.0',
    ].includes(hostname);
  } catch {
    return true;
  }
}

function fileCredentialWarning(): Record<string, unknown> {
  return {
    type: 'file',
    diagnostic: diagnostic(
      'cli.auth.file_credential_warning',
      'warning',
      'Credential is stored in the local PromptFrame config file with 0600 permissions. Prefer OS keychain support when available.',
    ),
  };
}

function readConfig(argv: string[]): Record<string, unknown> {
  return accountRoute?.config ?? readCliConfiguration(resolveConfigPath(argv));
}

function writeConfig(argv: string[], config: Record<string, unknown>): void {
  writePrivateConfiguration(resolveConfigPath(argv), config);
}

function writePrivateConfiguration(path: string, config: Record<string, unknown>, onlyIfMissing = false): void {
  const parent = dirname(path), temporary = join(parent, '.' + randomUUID() + '.tmp');
  mkdirSync(parent, {recursive: true, mode: 0o700});
  try {
    if (!lstatSync(path).isFile()) throw directoryError();
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const fd = openSync(temporary, 'wx', 0o600);
  try {
    try { writeFileSync(fd, JSON.stringify(config, null, 2) + '\n'); fsyncSync(fd); } finally { closeSync(fd); }
    if (onlyIfMissing) linkSync(temporary, path);
    else renameSync(temporary, path);
  } finally {
    try { unlinkSync(temporary); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
}

function resolveConfigPath(argv: string[]): string {
  if (accountRoute) return accountRoute.configFile;
  return resolve(valueAfter(argv, '--config') ?? process.env.PROMPTFRAME_CONFIG ?? join(os.homedir(), '.promptframe', 'component-authoring.json'));
}

function readProjectContext(argv: string[]): PromptFrameProjectContext | undefined {
  const explicitPath = valueAfter(argv, '--project-context');
  const contextPath = explicitPath
    ? resolve(explicitPath)
    : findProjectContextPath(process.cwd());
  if (!contextPath || !existsSync(contextPath)) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(contextPath, 'utf8'));
  } catch {
    fail(`PromptFrame project context is not valid JSON: ${contextPath}`, 'project_context.invalid_json', 2);
  }
  return parseProjectContext(raw, contextPath);
}

function findProjectContextPath(startDir: string): string | undefined {
  let current = resolve(startDir);
  for (;;) {
    const candidate = join(current, PROMPTFRAME_PROJECT_CONTEXT_FILE_NAME);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function parseProjectContext(value: unknown, sourcePath: string): PromptFrameProjectContext {
  const record = asRecord(value);
  if (!record) {
    fail(`PromptFrame project context must be a JSON object: ${sourcePath}`, 'project_context.invalid', 2);
  }
  assertProjectContextSecretFree(record, sourcePath);
  const schemaVersion = stringValue(record.schemaVersion);
  if (schemaVersion && schemaVersion !== PROMPTFRAME_PROJECT_CONTEXT_SCHEMA_VERSION) {
    fail(
      `Unsupported PromptFrame project context schemaVersion ${schemaVersion}. Expected ${PROMPTFRAME_PROJECT_CONTEXT_SCHEMA_VERSION}.`,
      'project_context.schema_unsupported',
      2,
    );
  }
  return {
    schemaVersion: PROMPTFRAME_PROJECT_CONTEXT_SCHEMA_VERSION,
    ...(stringValue(record.endpoint) ? { endpoint: normalizeEndpoint(stringValue(record.endpoint)!) } : {}),
    ...(stringValue(record.tenantId) ? { tenantId: stringValue(record.tenantId)! } : {}),
    ...(stringValue(record.projectId) ? { projectId: stringValue(record.projectId)! } : {}),
    ...(stringValue(record.projectNamespace) ? { projectNamespace: stringValue(record.projectNamespace)! } : {}),
    ...(stringValue(record.defaultUploadTarget) ? { defaultUploadTarget: stringValue(record.defaultUploadTarget)! } : {}),
    ...(stringValue(record.workspaceConfig) ? { workspaceConfig: stringValue(record.workspaceConfig)! } : {}),
  };
}

function buildProjectContext(input: {
  endpoint: string;
  tenantId?: string;
  projectId: string;
  projectNamespace?: string;
  defaultUploadTarget?: string;
  workspaceConfig?: string;
}): PromptFrameProjectContext {
  const context: PromptFrameProjectContext = {
    schemaVersion: PROMPTFRAME_PROJECT_CONTEXT_SCHEMA_VERSION,
    endpoint: normalizeEndpoint(input.endpoint),
    ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    projectId: input.projectId,
    ...(input.projectNamespace ? { projectNamespace: normalizeProjectNamespace(input.projectNamespace) } : {}),
    ...(input.defaultUploadTarget ? { defaultUploadTarget: input.defaultUploadTarget } : {}),
    ...(input.workspaceConfig ? { workspaceConfig: input.workspaceConfig } : {}),
  };
  assertProjectContextSecretFree(context as unknown as Record<string, unknown>, PROMPTFRAME_PROJECT_CONTEXT_FILE_NAME);
  return context;
}

function assertProjectContextSecretFree(value: unknown, sourcePath: string): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) assertProjectContextSecretFree(item, sourcePath);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (PROJECT_CONTEXT_FORBIDDEN_KEY_NAMES.has(normalizedKey)) {
      fail(
        `PromptFrame project context must not contain secret-bearing field "${key}" in ${sourcePath}. Store tokens in the local CLI config or CI secret store instead.`,
        'project_context.secret_field_forbidden',
        2,
      );
    }
    assertProjectContextSecretFree(child, sourcePath);
  }
}

function assertComponentId(value: string): string {
  if (!/^@[a-z0-9][a-z0-9-]{1,62}\/[a-z0-9][a-z0-9-]{1,62}$/.test(value)) {
    fail(
      `Invalid component id "${value}". Expected @project-namespace/component-slug.`,
      'component.id_invalid',
      2,
    );
  }
  return value;
}

function normalizeProjectNamespace(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
  if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(normalized)) {
    fail(`Invalid project namespace "${value}".`, 'project_context.namespace_invalid', 2);
  }
  return normalized;
}

function displayNameFromComponentId(componentId: string): string {
  const slug = componentId.split('/').at(-1) ?? componentId;
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}`)
    .join(' ');
}

async function fetchJson(url: string, init: RequestInit, code: string, guarded = false): Promise<Record<string, unknown>> {
  const response = await fetch(url, accountRoute ? {...init, redirect: 'error'} : init);
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || payload.success === false) {
    let nextAction = stringValue(payload.nextAction);
    const retryable = typeof payload.retryable === 'boolean' ? payload.retryable : undefined;
    if (guarded) {
      const known = identityResponseError(payload.errorCode);
      if (known) throw known;
      // A guarded request repeats no free text from the server, only an action code.
      if (nextAction && !/^[a-z0-9_.]{1,100}$/u.test(nextAction)) nextAction = undefined;
    }
    throw new PromptFrameCliError(
      guarded ? `Platform request failed: HTTP ${response.status}.` : stringValue(payload.error) ?? `${url} failed: HTTP ${response.status}`,
      code, 1, undefined, nextAction || retryable !== undefined ? {nextAction, retryable} : undefined);
  }
  return payload;
}

function assertRequiredFiles(dir: string, options: ComponentDirectoryValidationOptions = {}): void {
  const missing = REQUIRED_COMPONENT_FILES
    .filter((file) => !(options.allowGeneratedPreviewRootRepair && REPAIRABLE_GENERATED_FILE_PATHS.has(file)))
    .filter((file) => !existsSync(join(dir, file)));
  if (missing.length > 0) {
    fail(`Missing required files: ${missing.join(', ')}`, 'doctor.required_files.missing');
  }
}

function validatePreviewProps(dir: string, manifest: ComponentManifest): void {
  const preview = readPreviewProps(dir);
  assertPreviewEnvelope(preview, 'src/preview-props.json', fail);
  const schemaFacts = evaluatePromptFrameSchemaSource(
    readIfExists(join(dir, manifest.entry.propsSchemaPath)),
  );
  assertStaticSchemaResolved(schemaFacts, manifest.entry.propsSchemaPath);
  assertActionSlotsMatchSchema(manifest, schemaFacts);
  assertPreviewPropsMatchStaticSchema(manifest, preview, schemaFacts);
  assertStaticPropsHaveDescriptions(schemaFacts, manifest.entry.propsSchemaPath);
  let references;
  try { references = collectPromptFrameResourceReferences({ type: 'object', properties: schemaFacts.properties }, preview.props ?? {}); }
  catch { fail('Public preview resource fields must use valid example paths.', 'component_standard.preview.resource_invalid'); }
  if (references.some(row => row.source !== 'public')) fail(
    'Private resource selections belong in resource set drafts; public preview props must use package examples.',
    'component_standard.preview.private_resource_reference');
  validateSourceShowcase({ root: dir, preview: preview as unknown as import('@promptframe/contracts').ComponentShowcasePreview,
    facts: schemaFacts,schemaPath:manifest.entry.propsSchemaPath, fail });
}

function assertActionSlotsMatchSchema(manifest: ComponentManifest, facts: PromptFrameSchemaFacts): void {
  const invalid = validateComponentActionSlotSchemas({type:'object',properties:facts.properties},manifest.actionSlots ?? []);
  if(invalid.length)fail(`Action slot ${invalid[0]!.name} must select a declared numeric prop.`,
    'component.action_slot.numeric_property_required');
}

function readPreviewProps(dir: string): Record<string, unknown> {
  const previewPath = join(dir, 'src/preview-props.json');
  const preview = asRecord(JSON.parse(readFileSync(previewPath, 'utf8')));
  if (!preview) {
    fail('src/preview-props.json must be a JSON object.', 'component_standard.preview.object');
  }
  return preview;
}

function playbackPreviewProps(dir: string, manifest: ComponentManifest): Record<string, unknown> {
  const preview = readPreviewProps(dir);
  const fps = nearestPreviewFps(Number(preview.fps));
  return { ...preview, fps, durationFrames: selectComponentPreviewDurationFrames({
    fps, durationFrames: Number(preview.durationFrames), designedDurationRange: manifest.designedDurationRange,
  }) };
}

function assertPreviewPropsMatchStaticSchema(
  manifest: ComponentManifest,
  preview: Record<string, unknown>,
  schemaFacts: PromptFrameSchemaFacts,
): void {
  const previewProps = asRecord(preview.props) ?? {};
  const previewPropNames = Object.keys(previewProps);
  if (previewPropNames.length === 0) return;
  const schemaKeys = new Set(schemaFacts.propKeys);
  if (schemaKeys.size === 0) return;
  const unknown = previewPropNames.filter((name) => !schemaKeys.has(name));
  if (unknown.length === 0) return;
  fail(
    `src/preview-props.json props include fields not declared in ${manifest.entry.propsSchemaPath}: ${unknown.join(', ')}`,
    'component_standard.preview_props.unknown_prop',
  );
}

function assertStaticSchemaResolved(facts: PromptFrameSchemaFacts, sourcePath: string): void {
  if (facts.status === 'resolved') return;
  const diagnostic = facts.diagnostics.find((item) => item.code !== 'schema.props_schema_not_static');
  // Legacy zero-prop fixtures may omit propsSchema entirely. Preserve that compatibility,
  // while any declared but unresolved schema remains fail-visible.
  if (!diagnostic) return;
  const location = diagnostic ? ` at ${diagnostic.line}:${diagnostic.column}` : '';
  const prop = diagnostic?.propPath ? ` for ${diagnostic.propPath}` : '';
  fail(
    `${sourcePath} could not be resolved by ${facts.evaluatorVersion}${prop}${location}: ${diagnostic?.message ?? 'schema is not static'}`,
    'component_standard.props.schema_unresolved',
    1,
    'Use inline Zod expressions, named static schemas, an official PromptFrame helper, or a locally provable transparent wrapper. Unknown/dynamic wrappers are not executed or guessed.',
  );
}

function assertStaticPropsHaveDescriptions(facts: PromptFrameSchemaFacts, sourcePath: string): void {
  const missingProps = facts.propKeys.filter((key) => !facts.properties[key]?.description?.trim());
  if (missingProps.length === 0) return;
  const missingText = missingProps.join(', ');
  fail(
    `${sourcePath} props must include readable descriptions for: ${missingText}.`,
    'component_standard.props.description_missing',
    1,
    'Add .describe("...") to each public propsSchema field, or provide equivalent metadata.parameterDescriptions before upload.',
  );
}

function evaluateDirectoryReusability(
  dir: string,
  manifest: ComponentManifest,
  uploadTarget: AuthoringUploadTarget,
): ReturnType<typeof evaluateLocalReusability> {
  return evaluateLocalReusability({
    manifest,
    uploadTarget,
    componentSourceText: readIfExists(join(dir, manifest.entry.sourcePath)),
    schemaSourceText: readIfExists(join(dir, manifest.entry.propsSchemaPath)),
    previewProps: readPreviewProps(dir),
  });
}

function assertLayoutPolicyAccepted(
  dir: string,
  manifest: ComponentManifest,
  options: ComponentDirectoryValidationOptions = {},
): void {
  const firstError = layoutPolicyDiagnostics(dir, manifest, options).find((item) => item.severity === 'error');
  if (!firstError) return;
  fail(firstError.message, firstError.code, 1, firstError.repairHint);
}

function layoutPolicyDiagnostics(
  dir: string,
  manifest: ComponentManifest,
  options: ComponentDirectoryValidationOptions = {},
): ComponentDiagnostic[] {
  return layoutPolicyReport({
    manifest,
    componentSourceText: readIfExists(join(dir, manifest.entry.sourcePath)),
    files: collectLayoutPolicyTextFiles(dir, manifest.entry.sourcePath, options),
  }).diagnostics;
}

function collectLayoutPolicyTextFiles(
  dir: string,
  primarySourcePath: string,
  options: ComponentDirectoryValidationOptions = {},
): Array<{ path: string; sourceText: string }> {
  const context=componentSourceWorkspaceContext(dir),prefix=context?context.module.path+'/':'';
  const local=(name:string)=>prefix&&name.startsWith(prefix)?name.slice(prefix.length):name;
  return collectPackageFiles(dir)
    .filter((entry) => entry.name !== prefix+primarySourcePath)
    .filter((entry) => !shouldSkipGeneratedPreviewRoot(local(entry.name), options))
    .filter((entry) => (context&&!entry.name.startsWith(prefix)||/^src\//i.test(local(entry.name)))&&/\.(?:css|tsx?|jsx?)$/i.test(entry.name))
    .map((entry) => ({
      path: entry.name,
      sourceText: entry.data.toString('utf8'),
    }));
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    fail(`Invalid dev port: ${value}`, 'dev.port.invalid');
  }
  return port;
}

function parsePositiveSeconds(value: unknown, flag: string, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    fail(`Invalid ${flag}: ${String(value)}`, 'cli.duration.invalid', 2);
  }
  return seconds;
}

async function runDevServer(dir: string, commandLine: string[]): Promise<void> {
  const [commandName, ...commandArgs] = commandLine;
  const child = spawn(commandName, commandArgs, {
    cwd: dir,
    stdio: 'inherit',
    env: accountRoute ? {...process.env, PROMPTFRAME_ACCOUNT: accountKey(accountRoute.identity),
      PROMPTFRAME_CONFIG: accountRoute.configFile, PROMPTFRAME_API_BASE: accountRoute.endpoint} : process.env,
  });
  const exitCode = await new Promise<number>((resolve) => {
    child.on('close', (code) => resolve(code ?? 0));
  });
  if (exitCode !== 0) {
    fail(`Local dev preview exited with code ${exitCode}.`, 'dev.process.failed', exitCode);
  }
}

/** Package files minus the code the component never imports, such as tools/, tests and vite.config.ts. */
function checkedPackageFiles(dir: string): Array<{ name: string; data: Buffer }> {
  const files = collectPackageFiles(dir), context = componentSourceWorkspaceContext(dir);
  const manifest = parseComponentManifest(normalizeLegacyManifest(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))));
  const code = files.filter(file => /\.[mc]?[jt]sx?$/iu.test(file.name));
  const runtime = runtimeSourcePaths({ code: code.map(file => [file.name, file.data.toString('utf8')]),
    entries: [manifest.entry.sourcePath, manifest.entry.propsSchemaPath, 'src/index.ts']
      .map(name => join(context?.module.path ?? '', name).replaceAll('\\', '/')) });
  return files.filter(file => !code.includes(file) || runtime.has(file.name));
}

function validateSourceSafety(dir: string, programmable: boolean, options: ComponentDirectoryValidationOptions): void {
  const context=componentSourceWorkspaceContext(dir),prefix=context?context.module.path+'/':'';
  const rules = PROMPTFRAME_PUBLIC_STANDARD_POLICY.sourceSafetyRules;
  for (const entry of checkedPackageFiles(dir)) {
    const local=prefix&&entry.name.startsWith(prefix)?entry.name.slice(prefix.length):entry.name;
    if (shouldSkipGeneratedPreviewRoot(local, options)) continue;
    if (!isSourceSafetyScannableFile(context&&!entry.name.startsWith(prefix)?'src/'+entry.name:local)) continue;
    const source = entry.data.toString('utf8');
    for (const violation of matchComponentSourceSafety(entry.name, source, rules)) {
      const rule = rules.find(rule => rule.id === violation.ruleId)!;
      const {location} = violation;
      const sourcePath = location ? `${entry.name}:${location.line}:${location.column}` : entry.name;
      const advisory = SPATIAL_SEEDED_MATH_RANDOM_GUIDANCE;
      if (programmable && rule.id === advisory.ruleId) {
        options.sourceWarnings?.push(diagnostic(rule.id, advisory.severity, `${sourcePath}: ${advisory.message}`, advisory.repairHint));
        continue;
      }
      if (rule.severity === 'warning') {
        options.sourceWarnings?.push(diagnostic(rule.id, rule.severity, `${sourcePath}: ${rule.message}`, rule.repairHint));
        continue;
      }
      fail(`${sourcePath}: ${rule.message} ${rule.repairHint}`, rule.id);
    }
  }
}

function validateSecurityPolicy(dir: string, options: ComponentDirectoryValidationOptions = {}, audioEntry = false): void {
  const context=componentSourceWorkspaceContext(dir),prefix=context?context.module.path+'/':'';
  for (const entry of checkedPackageFiles(dir)) {
    if (shouldSkipGeneratedPreviewRoot(prefix&&entry.name.startsWith(prefix)?entry.name.slice(prefix.length):entry.name, options)) continue;
    if (!isSecurityScannableFile(entry.name)) continue;
    const source = entry.data.toString('utf8');
    const finding = firstBlockingSecurityFindingFromEvaluator(entry.name, source, audioEntry);
    if (!finding) continue;
    fail(formatSecurityFindingFailure(entry.name, finding), finding.ruleId);
  }
}

function firstBlockingSecurityFindingFromEvaluator(file: string, source: string, audioEntry: boolean): PromptFrameSecurityPolicyFinding | undefined {
  const receipt = securityPolicyReceipt({ file, source, ...(audioEntry && { audioEntry }) });
  return receipt.findings.find((finding) => (
    shouldScanSecurityRule(file, finding.ruleId) && finding.action !== 'warn'
  ));
}

/** One line per rule: the first location, plus how many more there are. */
function securityPolicyWarningDiagnostics(dir: string): ComponentDiagnostic[] {
  const warnings = new Map<string, { first: ComponentDiagnostic; more: number }>();
  for (const entry of checkedPackageFiles(dir)) {
    if (!isSecurityScannableFile(entry.name)) continue;
    const source = entry.data.toString('utf8');
    const receipt = securityPolicyReceipt({ file: entry.name, source });
    for (const finding of receipt.findings) {
      if (finding.action !== 'warn' || !shouldScanSecurityRule(entry.name, finding.ruleId)) continue;
      const seen = warnings.get(finding.ruleId);
      if (seen) seen.more += 1;
      else warnings.set(finding.ruleId, { first: securityPolicyWarningDiagnostic(entry.name, finding), more: 0 });
    }
  }
  return [...warnings.values()].map(({ first, more }) => (
    more ? { ...first, message: `${first.message} (and ${more} more)` } : first
  ));
}

function securityPolicyWarningDiagnostic(
  file: string,
  finding: PromptFrameSecurityPolicyFinding,
): ComponentDiagnostic {
  const location = finding.line && finding.column ? `:${finding.line}:${finding.column}` : '';
  return {
    code: finding.ruleId,
    severity: 'warning',
    stage: 'validate',
    message: `${file}${location}: ${finding.message}`,
    repairHint: finding.repairHint ?? finding.recommendation,
  };
}

function formatSecurityFindingFailure(file: string, finding: PromptFrameSecurityPolicyFinding): string {
  const location = finding.line && finding.column ? `:${finding.line}:${finding.column}` : '';
  const recommendation = finding.recommendation ? ` ${finding.recommendation}` : '';
  return `${file}${location}: ${finding.message}${recommendation} (${finding.detectionKind} security policy; ${finding.policyDigest})`;
}

function shouldScanSecurityRule(file: string, ruleId: string): boolean {
  // JSON and Markdown never run, so an API name inside them is only text.
  return ruleId === 'network.remote_url' || !/\.(?:json|mdx?)$/i.test(file);
}

function isSourceSafetyScannableFile(fileName: string): boolean {
  return /^src\//i.test(fileName)
    && !/\.(test|spec)\.[cm]?(tsx?|jsx?)$/i.test(fileName)
    && /\.(tsx?|jsx?|css)$/i.test(fileName);
}

function isSecurityScannableFile(fileName: string): boolean {
  return /\.(?:[cm]?[jt]s|[jt]sx|json|md|mdx)$/i.test(fileName);
}

function shouldSkipGeneratedPreviewRoot(fileName: string, options: ComponentDirectoryValidationOptions): boolean {
  return options.allowGeneratedPreviewRootRepair === true && fileName === GENERATED_PREVIEW_ROOT_PATH;
}

function checkImportBoundary(dir: string): void {
  const files=collectPackageFiles(dir);
  if(componentSourceWorkspaceContext(dir))return; // The shared capture already resolved its complete allowed graph.
  for(const file of files.filter(file=>/\.[mc]?[jt]sx?$/iu.test(file.name)))
    for(const request of componentSourceImportSpecifiers(file.name,file.data.toString('utf8')))
      if(request.startsWith('.')&&!componentSourceRequestCandidates(file.name,request).length)
        fail('A local import leaves the selected component. Declare sharedDirectories and select the workspace component for shared source.','package.no_parent_imports');
}

function normalizeLegacyManifest(input: Record<string, unknown>): Record<string, unknown> {
  if (typeof input.componentType === 'string') return input;
  if (input.layer === 'scene_template' || input.category === 'scene_template') {
    return { ...input, componentType: 'scene_template' };
  }
  return input;
}

function packageZipForUpload(path: string, uploadTarget: AuthoringUploadTarget): ComponentPackageArtifact {
  assertAuthoringZipPackageFreshness(path, uploadTarget);
  validateZipPreviewParameters(path);
  return packageArtifactFromZip(path);
}

function assertSpatialObjectDepth(manifest: ComponentManifest) {
  const entry = manifest.spatialEntry;
  if (entry?.kind !== 'scene_object' || entry.contractVersion !== SPATIAL_COMPONENT_ENTRY_VERSION) return undefined;
  const evidence = evaluateSpatialObjectDepth(entry.object);
  if (!evidence.verified) {
    fail(SPATIAL_OBJECT_DEPTH_MESSAGE, SPATIAL_OBJECT_DEPTH_DIAGNOSTIC, 1, SPATIAL_OBJECT_DEPTH_REPAIR);
  }
  return evidence;
}

function validateZipPreviewParameters(path: string): void {
  const zip = readFileSync(path);
  const layout = readZipComponentSourceLayout(zip);
  const manifestEntry = readZipEntry(zip, layout
    ? name => name === componentSourceEntryPath(layout, 'manifest.json') : isManifestZipEntry);
  if (!manifestEntry) return;
  let manifest: ComponentManifest;
  try {
    manifest = parseComponentManifest(normalizeLegacyManifest(JSON.parse(manifestEntry.toString('utf8')) as Record<string, unknown>));
  } catch {
    return;
  }
  assertSpatialObjectDepth(manifest);
  const schemaEntry = readZipEntry(zip, (entryName) => layout
    ? entryName === componentSourceEntryPath(layout, manifest.entry.propsSchemaPath)
    : isComponentSourceZipEntry(entryName, manifest.entry.propsSchemaPath));
  if (!schemaEntry) return;
  const facts = evaluatePromptFrameSchemaSource(schemaEntry.toString('utf8'));
  assertStaticSchemaResolved(facts, manifest.entry.propsSchemaPath);
  assertActionSlotsMatchSchema(manifest, facts);
  assertStaticPropsHaveDescriptions(facts, manifest.entry.propsSchemaPath);
  const sourceEntry = (relative: string) => readZipEntry(zip, name => layout
    ? name === componentSourceEntryPath(layout, relative) : isComponentSourceZipEntry(name, relative));
  const previewBytes = sourceEntry('src/preview-props.json');
  if (!previewBytes) fail('Missing src/preview-props.json.', 'doctor.required_files.missing');
  let preview: Record<string, unknown> | undefined;
  try { preview = asRecord(JSON.parse(previewBytes.toString('utf8'))) ?? undefined; }
  catch { fail('src/preview-props.json must contain valid JSON.', 'component_standard.preview.object'); }
  assertPreviewEnvelope(preview, 'src/preview-props.json', fail);
  validateShowcasePreview({ declaration: sourceEntry('src/showcase.json')?.toString('utf8'),
    preview: preview as unknown as import('@promptframe/contracts').ComponentShowcasePreview, facts,schemaPath:manifest.entry.propsSchemaPath, fail });
}

function packageArtifactFromZip(path: string): ComponentPackageArtifact {
  const file = readFileSync(path);
  return {
    out: path,
    sizeBytes: file.byteLength,
    sha256: `sha256:${createHash('sha256').update(file).digest('hex')}`,
  };
}

function evaluateDirectoryPublicResources(dir: string): PublicResourceReport {
  const publicRoot = join(dir, 'public');
  const entries: ComponentPublicResourceEntry[] = [];
  const diagnostics: ComponentDiagnostic[] = [];
  const seenPublicPaths = new Set<string>();
  let totalBytes = 0;

  if (!existsSync(publicRoot)) {
    return createPublicResourceReport('empty', entries, totalBytes, diagnostics);
  }

  const rootStat = lstatSync(publicRoot);
  if (!rootStat.isDirectory()) {
    diagnostics.push(publicResourceDiagnostic(
      'component_resources.public.path_rejected',
      'error',
      '`public` must be a directory when component resources are used.',
      'Move resource files into a public/ directory or remove the file named public.',
    ));
    return createPublicResourceReport('blocked', entries, totalBytes, diagnostics);
  }

  function walk(currentDir: string): void {
    for (const entry of readdirSync(currentDir, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const full = join(currentDir, entry.name);
      const relativePath = relative(publicRoot, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        const normalized = normalizePublicResourcePath(relativePath);
        if (!normalized.ok) {
          diagnostics.push(publicResourceDiagnostic(
            'component_resources.public.path_rejected',
            'error',
            `public/${relativePath}: ${normalized.reason}`,
            'Use simple relative resource paths without dot segments, backslashes, URLs, or unsupported characters.',
          ));
          continue;
        }
        walk(full);
        continue;
      }
      if (!entry.isFile()) {
        diagnostics.push(publicResourceDiagnostic(
          'component_resources.public.path_rejected',
          'error',
          `public/${relativePath}: only ordinary files are allowed in public resources.`,
          'Remove symlinks, sockets, devices, and other non-file entries from public/.',
        ));
        continue;
      }

      const normalized = normalizePublicResourcePath(relativePath);
      if (!normalized.ok) {
        diagnostics.push(publicResourceDiagnostic(
          'component_resources.public.path_rejected',
          'error',
          `public/${relativePath}: ${normalized.reason}`,
          'Use simple relative resource paths without dot segments, backslashes, URLs, or unsupported characters.',
        ));
        continue;
      }
      if (seenPublicPaths.has(normalized.publicPath)) {
        diagnostics.push(publicResourceDiagnostic(
          'component_resources.public.path_rejected',
          'error',
          `${normalized.publicPath}: duplicate normalized public resource path.`,
          'Keep one file for each public resource path.',
        ));
        continue;
      }
      seenPublicPaths.add(normalized.publicPath);

      const resourceType = classifyPublicResource(relativePath);
      if (!resourceType) {
        diagnostics.push(publicResourceDiagnostic(
          'component_resources.public.content_type_rejected',
          'error',
          `${normalized.sourcePath}: unsupported public resource file type.`,
          `Use one of the supported extensions: ${supportedPublicResourceExtensions().join(', ')}.`,
        ));
        continue;
      }

      const data = readFileSync(full);
      const sizeBytes = data.byteLength;
      if (sizeBytes > PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxFileBytes) {
        diagnostics.push(publicResourceDiagnostic(
          'component_resources.public.file_too_large',
          'error',
          `${normalized.sourcePath}: file is ${megabytes(sizeBytes)}, above the ${megabytes(PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxFileBytes)} limit for one file.`,
          'Compress or split the file, or pass larger media through platform-managed assets.',
        ));
        continue;
      }
      if (resourceType.contentType === 'image/svg+xml') {
        const svgDiagnostic = unsafeSvgDiagnostic(normalized.sourcePath, data);
        if (svgDiagnostic) {
          diagnostics.push(svgDiagnostic);
          continue;
        }
      }
      if (resourceType.kind === 'model') {
        try { assertSelfContainedGlb(data, PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxFileBytes); }
        catch (error) {
          diagnostics.push(publicResourceDiagnostic(
            'component_resources.public.glb_rejected', 'error',
            `${normalized.sourcePath}: ${error instanceof Error ? error.message : 'model.invalid_glb'}`,
            'Export a self-contained GLB 2.0 with buffers and textures in its BIN chunk; external URIs and decoder downloads are unsupported.',
          ));
          continue;
        }
      }
      totalBytes += sizeBytes;

      entries.push({
        publicPath: normalized.publicPath,
        sourcePath: normalized.sourcePath,
        artifactPath: `resources/public/${normalized.relativePath}`,
        kind: resourceType.kind,
        contentType: resourceType.contentType,
        sizeBytes,
        sha256: sha256Buffer(data),
      });
    }
  }

  walk(publicRoot);

  if (entries.length > PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxFiles) {
    diagnostics.push(publicResourceDiagnostic(
      'component_resources.public.too_many_files',
      'error',
      `public/ contains ${entries.length} accepted resource files, above the ${PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxFiles} file limit.`,
      'Remove unused files, merge small ones, or move media to platform-managed assets.',
    ));
  }
  if (totalBytes > PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxTotalBytes) {
    diagnostics.push(publicResourceDiagnostic(
      'component_resources.public.total_bytes_exceeded',
      'error',
      `public/ resources total ${megabytes(totalBytes)}, above the ${megabytes(PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxTotalBytes)} limit. `
        + largestFiles(entries.map(({ sourcePath: path, sizeBytes }) => ({ path, sizeBytes }))),
      'Reduce bundled resources or move large media to platform-managed assets.',
    ));
  }
  if (entries.length > 0 && !diagnostics.some((item) => item.severity === 'error')) {
    diagnostics.push(publicResourceDiagnostic(
      'component_resources.public.accepted',
      'info',
      `Accepted ${entries.length} public resource file${entries.length === 1 ? '' : 's'} (${totalBytes} bytes).`,
    ));
  }

  return createPublicResourceReport(
    diagnostics.some((item) => item.severity === 'error') ? 'blocked' : entries.length > 0 ? 'accepted' : 'empty',
    entries.sort((left, right) => left.publicPath.localeCompare(right.publicPath)),
    totalBytes,
    diagnostics,
  );
}

function createPublicResourceReport(
  status: PublicResourceReportStatus,
  entries: ComponentPublicResourceEntry[],
  totalBytes: number,
  diagnostics: ComponentDiagnostic[],
): PublicResourceReport {
  return {
    contractVersion: COMPONENT_PUBLIC_RESOURCES_CONTRACT_VERSION,
    policyVersion: PROMPTFRAME_PUBLIC_RESOURCE_POLICY.policyVersion,
    sourceDirectory: 'public',
    status,
    total: entries.length,
    totalBytes,
    entries,
    diagnostics,
  };
}

function writeDevPublicResourceArtifacts(dir: string, publicResources: PublicResourceReport): {
  schemaVersion: typeof DEV_PUBLIC_RESOURCES_SCHEMA_VERSION;
  status: PublicResourceReportStatus;
  reportPath: typeof DEV_PUBLIC_RESOURCES_REPORT_PATH;
  generatedModulePath: typeof DEV_PUBLIC_RESOURCES_MODULE_PATH;
  entries: ComponentPublicResourceEntry[];
  total: number;
  totalBytes: number;
} {
  const payload = {
    schemaVersion: DEV_PUBLIC_RESOURCES_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    contractVersion: publicResources.contractVersion,
    policyVersion: publicResources.policyVersion,
    status: publicResources.status,
    total: publicResources.total,
    totalBytes: publicResources.totalBytes,
    entries: publicResources.entries,
  };
  mkdirSync(join(dir, '.promptframe'), { recursive: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, DEV_PUBLIC_RESOURCES_REPORT_PATH), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  writeFileSync(join(dir, DEV_PUBLIC_RESOURCES_MODULE_PATH), renderDevPublicResourcesModule(publicResources.entries), 'utf8');
  return {
    schemaVersion: DEV_PUBLIC_RESOURCES_SCHEMA_VERSION,
    status: publicResources.status,
    reportPath: DEV_PUBLIC_RESOURCES_REPORT_PATH,
    generatedModulePath: DEV_PUBLIC_RESOURCES_MODULE_PATH,
    entries: publicResources.entries,
    total: publicResources.total,
    totalBytes: publicResources.totalBytes,
  };
}

function renderDevPublicResourcesModule(entries: ComponentPublicResourceEntry[]): string {
  return [
    '// Generated by `promptframe dev`. Do not edit manually.',
    "import type { ComponentPublicResourceKind } from '@promptframe/contracts';",
    '',
    'export type PromptFrameDevPublicResource = {',
    '  publicPath: string;',
    '  sourcePath: string;',
    '  artifactPath: string;',
    '  kind: ComponentPublicResourceKind;',
    '  contentType: string;',
    '  sizeBytes: number;',
    '  sha256: string;',
    '};',
    '',
    `export const promptFrameDevPublicResources: readonly PromptFrameDevPublicResource[] = ${JSON.stringify(entries, null, 2)};`,
    '',
  ].join('\n');
}

function classifyPreviewShell(source: string | undefined): PreviewShellStatus {
  if (!source) return 'missing';
  if (/PromptFramePreviewApp/.test(source)) return 'thin_shell';
  if (/function\s+PreviewApp\b/.test(source) || /previewMessages/.test(source) || /renderLocalResourcePicker/.test(source)) {
    return 'legacy_fat_shell';
  }
  return 'custom_or_unknown';
}

function renderPromptFrameThinPreviewRoot(localResources = false): string {
  const source = `import { Player } from '@remotion/player';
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
const hostResources = { contractVersion: 'component-public-resources.v0.1.0' as const, entries: runtimeEntries };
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

const initialPropsParse = propsSchema.safeParse(preview.props ?? {});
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
`;
  if (!localResources) return source;
  return ("import { promptFrameLocalPreview } from 'virtual:promptframe-local-preview';\n" + source)
    .replace("const hostResources = { contractVersion: 'component-public-resources.v0.1.0' as const, entries: runtimeEntries };", "async function mountPreview() {\nconst localPreview = await promptFrameLocalPreview;\nconst modelResources = 'modelResources' in localPreview && localPreview.modelResources && typeof localPreview.modelResources === 'object' ? localPreview.modelResources : undefined;\nconst hostResources = { ...modelResources, contractVersion: 'component-public-resources.v0.1.0' as const, entries: runtimeEntries };")
    .replace('const initialPropsParse = propsSchema.safeParse(preview.props ?? {});', 'const initialPropsParse = propsSchema.safeParse(localPreview.props ?? preview.props ?? {});')
    .replace('  <StrictMode>\n', '  <StrictMode>\n    {localPreview.issues.length > 0 && <p role="alert" style={{ padding: 12 }}>\n      本地预览素材不可用，当前显示包内示例。请核对所选文件、作品与 CLI 素材读取授权后刷新。\n    </p>}\n')
    + '\n}\nvoid mountPreview();\n';
}

function hasResourcePreviewAdapter(dir: string): boolean {
  const path = join(dir, 'vite.config.ts');
  return existsSync(path) && readFileSync(path, 'utf8').includes('@promptframe/cli/preview');
}

function assertPublicResourcesAccepted(report: PublicResourceReport): void {
  const firstError = report.diagnostics.find((item) => item.severity === 'error');
  if (!firstError) return;
  fail(firstError.message, firstError.code);
}


function classifyPublicResource(relativePath: string): { kind: ComponentPublicResourceKind; contentType: string } | undefined {
  const ext = extname(relativePath).toLowerCase();
  switch (ext) {
    case '.glb':
      return { kind: 'model', contentType: 'model/gltf-binary' };
    case '.png':
      return { kind: 'image', contentType: 'image/png' };
    case '.jpg':
    case '.jpeg':
      return { kind: 'image', contentType: 'image/jpeg' };
    case '.webp':
      return { kind: 'image', contentType: 'image/webp' };
    case '.gif':
      return { kind: 'image', contentType: 'image/gif' };
    case '.avif':
      return { kind: 'image', contentType: 'image/avif' };
    case '.hdr':
      return { kind: 'text', contentType: 'image/vnd.radiance' };
    case '.exr':
      return { kind: 'text', contentType: 'image/x-exr' };
    case '.ktx2':
      return { kind: 'text', contentType: 'image/ktx2' };
    case '.bin':
      return { kind: 'text', contentType: 'application/octet-stream' };
    case '.wasm':
      return { kind: 'text', contentType: 'application/wasm' };
    case '.svg':
      return { kind: 'image', contentType: 'image/svg+xml' };
    case '.mp3':
      return { kind: 'audio', contentType: 'audio/mpeg' };
    case '.wav':
      return { kind: 'audio', contentType: 'audio/wav' };
    case '.m4a':
      return { kind: 'audio', contentType: 'audio/mp4' };
    case '.ogg':
      return { kind: 'audio', contentType: 'audio/ogg' };
    case '.mp4':
      return { kind: 'video', contentType: 'video/mp4' };
    case '.webm':
      return { kind: 'video', contentType: 'video/webm' };
    case '.mov':
      return { kind: 'video', contentType: 'video/quicktime' };
    case '.ttf':
      return { kind: 'font', contentType: 'font/ttf' };
    case '.otf':
      return { kind: 'font', contentType: 'font/otf' };
    case '.woff':
      return { kind: 'font', contentType: 'font/woff' };
    case '.woff2':
      return { kind: 'font', contentType: 'font/woff2' };
    case '.json':
      return { kind: 'json', contentType: 'application/json' };
    case '.txt':
      return { kind: 'text', contentType: 'text/plain; charset=utf-8' };
    case '.csv':
      return { kind: 'text', contentType: 'text/csv; charset=utf-8' };
    case '.md':
      return { kind: 'text', contentType: 'text/markdown; charset=utf-8' };
    default:
      return undefined;
  }
}

function megabytes(bytes: number): string {
  return `${Number((bytes / (1024 * 1024)).toFixed(2))} MB`;
}

function supportedPublicResourceExtensions(): string[] {
  return Object.values(PROMPTFRAME_PUBLIC_RESOURCE_POLICY.allowedExtensions).flat().sort();
}

function unsafeSvgDiagnostic(sourcePath: string, data: Buffer): ComponentDiagnostic | undefined {
  const text = data.toString('utf8');
  if (/<\s*script\b/i.test(text)
    || /<\s*foreignObject\b/i.test(text)
    || /\son[a-z]+\s*=/i.test(text)
    || /\b(?:href|xlink:href)\s*=\s*["']\s*(?:https?:|data:|javascript:)/i.test(text)
    || /\burl\s*\(\s*["']?\s*(?:https?:|data:|javascript:)/i.test(text)) {
    return publicResourceDiagnostic(
      'component_resources.public.svg_rejected',
      'error',
      `${sourcePath}: SVG is outside the PromptFrame safe subset.`,
      'Remove scripts, foreignObject, event handlers, external hrefs and javascript/data URLs, or use a raster image.',
    );
  }
  return undefined;
}

function publicResourceDiagnostic(
  code: string,
  severity: ComponentDiagnostic['severity'],
  message: string,
  repairHint?: string,
): ComponentDiagnostic {
  return {
    code,
    severity,
    stage: 'package',
    message,
    ...(repairHint ? { repairHint } : {}),
  };
}

function readPackageManifestFromZip(path: string): ComponentPackageJson {
  const packageEntry = readPackageJsonEntryFromZip(readFileSync(path));
  if (!packageEntry) return {};
  try {
    return JSON.parse(packageEntry.toString('utf8')) as ComponentPackageJson;
  } catch {
    fail('package.json inside source archive must be valid JSON before upload.', 'upload.package_json.invalid');
  }
}

function readPackageJsonEntryFromZip(zip: Buffer): Buffer | undefined {
  const layout = readZipComponentSourceLayout(zip);
  return readZipEntry(zip, layout
    ? name => name === componentSourceEntryPath(layout, 'package.json') : isPackageJsonZipEntry);
}

function readZipComponentSourceLayout(zip: Buffer): ComponentSourceLayout | undefined {
  const metadata = readZipEntry(zip, name => name === COMPONENT_SOURCE_LAYOUT_FILE, 16 * 1024);
  if (!metadata) return undefined;
  try {
    const layout = componentSourceLayoutSchema.parse(JSON.parse(metadata.toString('utf8')));
    const config = readZipEntry(zip, name => name === 'promptframe-workspace.json', 64 * 1024);
    const manifest = readZipEntry(zip, name => name === componentSourceEntryPath(layout, 'manifest.json'), 1024 * 1024);
    if (!config || !manifest) throw Error();
    return readComponentSourceLayout([
      {path: COMPONENT_SOURCE_LAYOUT_FILE, bytes: metadata},
      {path: 'promptframe-workspace.json', bytes: config},
      {path: componentSourceEntryPath(layout, 'manifest.json'), bytes: manifest},
    ]);
  } catch {
    fail('Source archive workspace layout is invalid or does not match the selected component.', 'workspace.source.layout_invalid');
  }
}

function readZipEntry(zip: Buffer, predicate: (entryName: string) => boolean, maximumBytes = 50 * 1024 * 1024): Buffer | undefined {
  let offset = 0;
  let selected: Buffer | undefined;
  let selectedName: string | undefined;
  while (offset + 30 <= zip.length) {
    const signature = zip.readUInt32LE(offset);
    if (signature === 0x02014b50 || signature === 0x06054b50) break;
    if (signature !== 0x04034b50) {
      offset += 1;
      continue;
    }

    const flags = zip.readUInt16LE(offset + 6);
    const method = zip.readUInt16LE(offset + 8);
    const compressedSize = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const dataEnd = dataStart + compressedSize;
    if (nameStart > zip.length || dataStart > zip.length || dataEnd > zip.length) break;

    const entryName = zip.subarray(nameStart, nameStart + nameLength).toString('utf8').replace(/\\/g, '/');
    if ((flags & 0x08) === 0 && predicate(entryName)) {
      if (entryName === selectedName) fail('Source archive contains a duplicate entry.', 'upload.source.duplicate_entry');
      const data = decodeZipEntry(zip.subarray(dataStart, dataEnd), method, maximumBytes);
      if (!selectedName || entryName.length < selectedName.length) {
        selected = data;
        selectedName = entryName;
      }
    }
    offset = dataEnd;
  }
  return selected;
}

function isManifestZipEntry(entryName: string): boolean {
  return isComponentSourceZipEntry(entryName, 'manifest.json');
}

function isPackageJsonZipEntry(entryName: string): boolean {
  return isComponentSourceZipEntry(entryName, 'package.json');
}

function isComponentSourceZipEntry(entryName: string, expectedPath: string): boolean {
  const normalized = entryName.replace(/^\/+/, '');
  return normalized === expectedPath
    || (
      normalized.endsWith(`/${expectedPath}`)
      && !normalized.includes('/node_modules/')
      && !normalized.includes('/dist/')
      && !normalized.includes('/.git/')
    );
}

function decodeZipEntry(data: Buffer, method: number, maximumBytes: number): Buffer {
  if (method === 0 && data.byteLength <= maximumBytes) return Buffer.from(data);
  if (method === 8) {
    try { return inflateRawSync(data, {maxOutputLength: maximumBytes}); }
    catch { fail('Source archive entry exceeds its byte limit or has invalid compressed data.', 'upload.source.entry_invalid'); }
  }
  if (method === 0) fail('Source archive entry exceeds its byte limit.', 'upload.source.entry_invalid');
  fail(`Unsupported package.json compression method in source archive: ${method}.`, 'upload.package_json.unsupported_zip');
}

function collectPackageFiles(root: string): Array<{ name: string; data: Buffer }> {
  try{const shared=captureRegisteredComponentSource(root);if(shared)return shared;}
  catch(error){if(error instanceof WorkspaceSourceError)fail(error.code,error.code);throw error;}
  const files: Array<{ name: string; data: Buffer }> = [];
  const manifest = parseComponentManifest(normalizeLegacyManifest(JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))));
  const requiredPaths = new Set([
    ...REQUIRED_COMPONENT_FILES,
    manifest.entry.sourcePath,
    manifest.entry.propsSchemaPath,
  ]);
  try {
    for (const name of selectComponentSourceFiles(root, requiredPaths).paths) {
      if (basename(name) === LOCKFILE_EVIDENCE_FILE_NAME || isPackageManagerLockfile(basename(name))) continue;
      files.push({ name, data: readFileSync(join(root, name)) });
    }
  } catch (error) {
    if (error instanceof ComponentFileSelectionError) fail(error.description, error.code);
    throw error;
  }
  const evidence = buildLockfileEvidenceFile(root);
  if (evidence) files.push(evidence);
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

function buildLockfileEvidenceFile(root: string): { name: string; data: Buffer } | undefined {
  const lockfiles = collectPackageManagerLockfileEvidence(root);
  if (lockfiles.length === 0) return undefined;
  const packageJson = readFileSync(join(root, 'package.json'));
  const receipt = {
    schemaVersion: LOCKFILE_EVIDENCE_SCHEMA_VERSION,
    packageJsonSha256: sha256Buffer(packageJson),
    lockfiles: lockfiles.map((lockfile) => ({
      fileName: lockfile.name,
      source: lockfile.source,
      relativePath: lockfile.relativePath,
      sizeBytes: lockfile.data.byteLength,
      sha256: sha256Buffer(lockfile.data),
    })),
  };
  return {
    name: LOCKFILE_EVIDENCE_FILE_NAME,
    data: Buffer.from(`${JSON.stringify(receipt)}\n`, 'utf8'),
  };
}

function collectPackageManagerLockfileEvidence(root: string): PackageManagerLockfileEvidence[] {
  const directLockfiles = collectDirectPackageManagerLockfiles(root);
  if (directLockfiles.length > 0) return directLockfiles;
  const workspaceLockfile = findPnpmWorkspaceRootLockfile(root);
  return workspaceLockfile ? [workspaceLockfile] : [];
}

function collectDirectPackageManagerLockfiles(root: string): PackageManagerLockfileEvidence[] {
  const lockfiles: PackageManagerLockfileEvidence[] = [];
  for (const name of PACKAGE_MANAGER_LOCKFILE_NAMES) {
    const full = join(root, name);
    if (!existsSync(full)) continue;
    lockfiles.push({
      name,
      data: readFileSync(full),
      source: 'component',
      relativePath: name,
    });
  }
  return lockfiles;
}

function findPnpmWorkspaceRootLockfile(root: string): PackageManagerLockfileEvidence | undefined {
  const captured = capturePnpmWorkspaceLock(root);
  if (!captured) return undefined;
  captured.verifyUnchanged();
  return {name: 'pnpm-lock.yaml', data: Buffer.from(captured.lockBytes), source: 'workspace_root', relativePath: captured.relativePath};
}

function sha256Buffer(data: Buffer): string {
  return `sha256:${createHash('sha256').update(data).digest('hex')}`;
}

function isPackageManagerLockfile(fileName: string): boolean {
  return PACKAGE_MANAGER_LOCKFILE_NAME_SET.has(fileName);
}

function buildStoredZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const data = Buffer.from(file.data);
    const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    localParts.push(local, data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    offset += local.length + data.length;
  }
  const centralOffset = offset;
  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, central, end]);
}

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let c = index;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function requiredArg(value: string | undefined, message: string, code: string): string {
  if (!value) fail(message, code, 2);
  return value;
}

function requiredValue(argv: string[], flag: string): string {
  const value = valueAfter(argv, flag);
  if (!value) fail(`${flag} requires a value`, `cli${flag.replaceAll('-', '.')}.missing`, 2);
  return value;
}

function valueAfter(argv: string[], flag: string): string | undefined {
  const inline = argv.find((arg) => arg.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const index = argv.indexOf(flag);
  if (index < 0) return undefined;
  const next = argv[index + 1];
  return next && !next.startsWith('--') ? next : undefined;
}

function valuesAfter(argv: string[], flag: string): string[] {
  const values: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith(`${flag}=`)) {
      const value = arg.slice(flag.length + 1);
      if (value) values.push(value);
      continue;
    }
    if (arg !== flag) continue;
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) values.push(next);
  }
  return values;
}

function firstPositionalArg(argv: string[]): string | undefined {
  return argv.find((arg) => !arg.startsWith('--'));
}

function hasFlag(argv: string[], flag: string): boolean {
  return argv.includes(flag);
}

function readIfExists(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

function normalizeEndpoint(endpoint: string): string {
  return endpoint.replace(/\/+$/, '');
}

function redactConfig(config: Record<string, unknown>): Record<string, unknown> {
  const credential = asRecord(config.credential);
  return compactRecord({
    endpoint: config.endpoint,
    tenantId: config.tenantId,
    userId: config.userId,
    projectId: config.projectId,
    sessionId: config.sessionId,
    credentialTokenId: credential?.tokenId,
    credentialTokenKind: credential?.tokenKind,
    credentialExpiresAt: credential?.expiresAt,
  });
}

function diagnostic(
  code: string,
  severity: 'info' | 'warning' | 'error',
  message: string,
  repairHint?: string,
): { code: string; severity: 'info' | 'warning' | 'error'; message: string; repairHint?: string } {
  return { code, severity, message, ...(repairHint ? { repairHint } : {}) };
}

function printDiagnostics(diagnostics: PrintableDiagnostic[]): void {
  for (const original of diagnostics) {
    const item = terminalDiagnostic(original);
    console.log(`${item.severity.toUpperCase()} ${item.code}: ${item.message}`);
    if (item.repairHint) console.log(`${terminalHeading('Hint', '提示')}: ${item.repairHint}`);
  }
}

function formatPackageFreshnessFailure(
  diagnostics: PackageFreshnessDiagnostic[],
  target: AuthoringUploadTarget,
): string {
  return [
    `PromptFrame authoring package freshness check failed for target=${target}.`,
    ...diagnostics.map((item) => {
      const current = item.current ? ` current=${item.current};` : '';
      return `${item.code}: ${item.packageName}; minimum=${item.minimum};${current} ${item.message}`;
    }),
    'Run promptframe upgrade . --apply, then rerun promptframe check/upload.',
  ].join(' ');
}

function compactRecord(input: Record<string, unknown>): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'string' && value.length > 0) output[key] = value;
  }
  return output;
}

function getBuildId(payload: Record<string, unknown>): string | undefined {
  return stringValue(payload.jobId)
    ?? stringValue(payload.buildId)
    ?? stringValue(asRecord(payload.build)?.buildId)
    ?? stringValue(asRecord(payload.build)?.id);
}

function printBuildSummary(payload: Record<string, unknown>): void {
  const build = asRecord(payload.build);
  if (!build) {
    printJson(payload);
    return;
  }
  console.log(`Build: ${stringValue(build.buildId) ?? stringValue(build.id) ?? 'unknown'}`);
  console.log(`Status: ${stringValue(build.status) ?? 'unknown'}`);
  printStatusUrl(stringValue(payload.endpoint) ?? '', build);
  for (const item of arrayValue(build.diagnostics).slice(0,80)) {
    const diagnosticItem = asRecord(item);
    const stage=stringValue(diagnosticItem?.stage);
    console.log(`${stringValue(diagnosticItem?.severity)?.toUpperCase() ?? 'INFO'}${stage?' ['+stage+']':''} ${stringValue(diagnosticItem?.code) ?? 'unknown'}: ${stringValue(diagnosticItem?.message) ?? ''}`);
    const hint=stringValue(diagnosticItem?.repairHint);if(hint)console.log('Hint: '+hint);
  }
  for(const value of arrayValue(build.logs).slice(0,40)){
    const log=asRecord(value),lines=arrayValue(log?.lines).filter((line):line is string=>typeof line==='string').flatMap(line=>line.split(/\r?\n/u)).slice(0,20);
    if(!lines.length)continue;console.log(`Log: ${stringValue(log?.title)??'Build diagnostic'}`);
    for(const line of lines)console.log(line);
    if(log?.truncated)console.log('[excerpt truncated]');
  }
}

function failIfBuildFailed(payload: Record<string, unknown>): void {
  const status = getBuildStatus(payload);
  if (!status || !['failed', 'cancelled', 'canceled'].includes(status.toLowerCase())) return;
  const buildId = getBuildId(payload) ?? 'unknown';
  const diagnosticItem = firstBuildDiagnostic(payload);
  const diagnosticText = diagnosticItem
    ? `${stringValue(diagnosticItem.code) ?? 'unknown'}: ${stringValue(diagnosticItem.message) ?? ''}`.trim()
    : 'no diagnostic';
  fail(
    `PromptFrame platform build failed: buildId=${buildId} status=${status} diagnostic=${diagnosticText}`,
    'status.build.failed',
    1,
  );
}

function getBuildStatus(payload: Record<string, unknown>): string | undefined {
  return stringValue(asRecord(payload.build)?.status) ?? stringValue(payload.status);
}

function firstBuildDiagnostic(payload: Record<string, unknown>): Record<string, unknown> | undefined {
  const diagnostics = arrayValue(asRecord(payload.build)?.diagnostics)
    .map((item) => asRecord(item))
    .filter((item): item is Record<string, unknown> => Boolean(item));
  return diagnostics.find((item) => item.severity === 'error') ?? diagnostics[0];
}

function printStatusUrl(endpoint: string, payload: Record<string, unknown>): void {
  const statusUrl = stringValue(payload.statusUrl) ?? stringValue(asRecord(payload.build)?.statusUrl);
  if (!statusUrl) return;
  if (/^https?:\/\//i.test(statusUrl)) {
    console.log(`Status URL: ${statusUrl}`);
    return;
  }
  console.log(`Status URL: ${endpoint}${statusUrl.startsWith('/') ? statusUrl : `/${statusUrl}`}`);
}

function printUploadVersionOutcome(payload: Record<string, unknown>): void {
  const outcome = asRecord(payload.versionOutcome);
  if (!outcome) return;
  const requestedVersion = stringValue(outcome.requestedVersion);
  const acceptedVersion = stringValue(outcome.acceptedVersion);
  const reason = stringValue(outcome.reason);
  if (outcome.autoBumped === true || (requestedVersion && acceptedVersion && requestedVersion !== acceptedVersion)) {
    console.log(`Version auto-bumped: ${requestedVersion ?? 'unknown'} -> ${acceptedVersion ?? 'unknown'}`);
    if (reason) console.log(`Version note: ${reason}`);
    return;
  }
  if (acceptedVersion) console.log(`Version: ${acceptedVersion}`);
  if (reason) console.log(`Version note: ${reason}`);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function firstStringValue(...values: unknown[]): string | undefined {
  for (const value of values) {
    const string = stringValue(value);
    if (string) return string;
  }
  return undefined;
}

function requiredPayloadString(payload: Record<string, unknown>, key: string, code: string): string {
  const value = stringValue(payload[key]);
  if (!value) fail(`PromptFrame response did not include ${key}.`, code, 2);
  return value;
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(terminalOutput(value), null, 2));
}

function fail(message: string, code: string, exitCode = 1, repairHint?: string): never {
  throw new PromptFrameCliError(message, code, exitCode, repairHint);
}

function help(subject?: string): void {
  console.log(`PromptFrame CLI${subject ? ` — ${subject}` : ''}

Usage: promptframe ${subject ?? '<command>'} [arguments] [options]
Use --help or -h before -- for CLI help without executing the command.

Commands:
  standard                         Print current public component standard versions
  doctor <dir>                     Check required component files
  validate <dir>                   Validate manifest and basic source boundaries
  check <dir>                      Validate, report rule IDs, and check standard freshness
  upgrade <dir>                    Update PromptFrame package floors (--dry-run by default)
    --check-latest                 Include local scaffold freshness diagnostics without mutating package.json; does not query npm latest
  sync <dir>                       Refresh PromptFrame-generated authoring shell files (--dry-run by default; use --apply)
  preview <dir>                    Validate and print local Remotion preview envelope
    --write-local-report           Write .promptframe/local-previews/preview-report.json
  resource set <dir>               Select a private local preview resource (--prop /field, --file path [--watch for GLB] OR --asset-ref ref --session-id id)
  resource status|clear <dir>      Inspect or clear private preview selections; original files are retained
  dev <dir>                        Start a local preview or workspace checked-module connection
  resource set <dir> --studio-slot <fileTarget> --file <GLB> [--watch]
  resource clear <dir> --studio-slot <fileTarget>
  dev <dir> --resources-only --studio-origin <origin>   Connect selected files without a component workspace
    --studio-origin <origin>        Connect a single component or workspace to the exact Studio origin
    --connection-json              Explicitly print the private pairing descriptor
    --idle-timeout <minutes>        Workspace idle exit (default 30; 0 disables)
    --port <port>                   Workspace default range 24000–24999; single component default 5173
    --replace                       Normally close this workspace's existing instance, then start
  dev stop [dir]                    Normally close this workspace's instance
  dev status [dir]                  List live Studio development instances without credentials
  shot [dir]                        Draw a whole-film project from its source, no work or build needed: one labelled picture with a frame of every beat
    --at storm,rain:0.2,storm:0.1:0.9:4,all:3,12.5   A beat at its middle, at a fraction, four frames across a range, three per beat, a second
    --width <pixels> --cols <n>     Size of one frame and frames per row (default: as large as fits)
  shot [dir...] --url <address> --frames 0,60,120   Save frames of a work as PNG files, drawing the components in dir from their current source
    --out <dir>                     Where to save (default <dir>/.promptframe/shots); the address comes from studio_preview, action shot_link
    Both put a small copy of the pictures into the chat of the work, so the user can see how it is coming along.
    --session-id <id>               Which work that is, when the platform cannot tell
    --no-chat                       Send nothing
  package <dir> --out <zip>        Validate and package a component source zip
  upload <dir|zip>                 Upload component source package to PromptFrame
    --workspace-source-receipt <file>  Preserve workspace identity from the matching package JSON when uploading a ZIP
    --target <target>              Default project_private_generation; explicit marketplace_authoring remains supported
    --target marketplace --strict  Alias for strict external marketplace authoring
  review-clip --from-frame N --frames N --output clip.mp4   Review original audio and motion from --video FILE or --entry FILE --composition ID [--props JSON]
  status <buildId>                 Fetch component build status
  status --zip <original.zip>      Find an uploaded ZIP in the current author's builds
  status --source-sha256 <digest>  Find the original upload using its SHA-256; optionally add --target or --wait
    --wait                        Observe this same build until usable, failed, manual review, or a bounded timeout
    --timeout-seconds <seconds>    --wait budget (default 300, maximum 1800); Ctrl-C stops observation only
    --fail-on-build-failed         Exit nonzero when platform build status is failed/cancelled
  reindex <buildId>                Rebuild component search/evidence indexes
  public-request <buildId>         Request review of this exact ready version, without another upload
    --request-id <id>              Freeze one upload or public-review intent; --reason supplies the review reason
    --session-id <id>              Associate upload with the exact current work; independent project upload omits it
  probe <buildId> --level <level>  Rerun component layout/security probe
  login --endpoint <url>             Start browser login code flow and store a CLI token
    --token <token>                  Verify and store an already issued CLI/CI token
    --with-assets                   Explicitly request asset.read in the normal browser authorization
  whoami                            Show the current PromptFrame CLI identity
  accounts list                     List stored and expired Creation/CLI grants by verified identity
  accounts refresh [--config file]  Register an existing CLI credential from its original configuration
  accounts verify --account <key>   Verify the selected CLI grant with its platform
    --account <identityKey>          Use one account for this operation; --reference-id selects a particular grant
  logout                            Revoke the current CLI token and clear local config
  discovery                         Fetch platform endpoint and self-service capabilities
  init [dir]                        Write secret-free .promptframerc project context
  project list|current              List accessible projects or show the active project
  component list|create             List or declare Project-scoped components
  ci-token create|list|revoke       Manage self-service CI tokens for the current project
  setup-ci [dir] --provider github   Write single-component or incremental workspace CI
    --workspace                      Require a workspace manifest (auto-detected at the target root)
    --upgrade                        Refresh a PromptFrame-managed workflow when its version header is stale
    --dry-run                        Report the workflow action without writing files
  workspace ci-select [dir]          Report check/upload matrices for the GitHub event
  configure --endpoint <url>       Write local CLI endpoint/context config

Endpoint resolution:
  --endpoint, PROMPTFRAME_API_BASE, REMOTION_MEDIA_API_BASE, local config, then .promptframerc.
  The public CLI embeds no production/private endpoint defaults.
Auth context:
  promptframe login, PROMPTFRAME_CI_TOKEN, or PROMPTFRAME_CLI_TOKEN for formal endpoints.
  login/upload --expected-identity <json> binds this operation to the selected account on compatible platforms.
  Targeted login reuses a matching active credential with the requested scopes. A fresh device login prints a one-time browser URL/code.
  --auth-roles / --auth-permissions are local/dev-only smoke helpers.
`);
}

try {
  await run(command, args);
} catch (error) {
  if (error instanceof PromptFrameCliError) {
    if (hasFlag(args, '--json')) {
      console.error(JSON.stringify(terminalOutput({
        success: false,
        command,
        diagnostic: diagnostic(error.code, 'error', error.message, error.repairHint),
        failureReason: error.message,
        retryable: error.platform?.retryable ?? false,
        ...(error.platform?.nextAction ? {nextAction: error.platform.nextAction} : {}),
      }), null, 2));
    } else {
      const translated = terminalDiagnostic({code: error.code, message: error.message, repairHint: error.repairHint});
      console.error(`${error.code}: ${translated.message}`);
      if (translated.repairHint) console.error(`${terminalHeading('Hint', '提示')}: ${translated.repairHint}`);
      const {nextAction, retryable} = error.platform ?? {};
      if (nextAction) console.error(`${terminalHeading('Next action', '下一步')}: ${nextAction}`);
      if (retryable !== undefined) console.error(`${terminalHeading('Retryable unchanged', '能否原样重试')}: ${retryable ? terminalHeading('yes', '能') : terminalHeading('no', '不能')}`);
    }
    process.exit(error.exitCode);
  }
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
