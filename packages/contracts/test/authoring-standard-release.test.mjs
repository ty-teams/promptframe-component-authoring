import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile,readdir } from 'node:fs/promises';
import test from 'node:test';
import {
  AUTHORING_STANDARD_RELEASE_ID,
  authoringStandardFreshnessDecisionSchema,
  authoringStandardReleaseSchema,
  AUTHORING_STANDARD_RELEASE_VERSION,
  canonicalizePromptFramePolicy,
  COMPONENT_PUBLIC_RESOURCES_CONTRACT_VERSION,
  componentPublicResourceManifestSchema,
  componentRuntimeResourceManifestSchema,
  COMPONENT_STANDARD_SOURCE_HASH,
  COMPONENT_STANDARD_VERSION,
  PROMPTFRAME_AUTHORING_STANDARD_RELEASE,
  PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_COHORT,
  PROMPTFRAME_MIN_AUTHORING_PACKAGE_VERSIONS,
  PROMPTFRAME_PUBLIC_RESOURCE_POLICY,
} from '../dist/index.js';

test('authoring standard release exposes one digest-bound package cohort', async () => {
  const release = authoringStandardReleaseSchema.parse(PROMPTFRAME_AUTHORING_STANDARD_RELEASE);

  assert.equal(release.releaseVersion, AUTHORING_STANDARD_RELEASE_VERSION);
  assert.equal(release.releaseId, AUTHORING_STANDARD_RELEASE_ID);
  assert.deepEqual(release.activePackageCohort, PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_COHORT);
  assert.equal(release.standardVersion, COMPONENT_STANDARD_VERSION);
  assert.equal(release.standardSourceHash, COMPONENT_STANDARD_SOURCE_HASH);
  assert.deepEqual(release.uploadTargets.map((target) => target.target), [
    'marketplace_authoring',
    'project_private_generation',
  ]);
  assert.equal(release.uploadTargets[0].requiresHumanPublishApproval, true);
  assert.equal(release.uploadTargets[1].requiresHumanPublishApproval, false);
  assert.deepEqual(release.minPackageVersions, {
    contracts: '0.1.25',
    componentKit: '0.1.19',
    cli: '0.1.57',
    createComponent: '0.1.47',
  });
  assert.deepEqual(release.minPackageVersions, PROMPTFRAME_MIN_AUTHORING_PACKAGE_VERSIONS);
  assert.notDeepEqual(release.recommendedAuthoringPackages, release.minPackageVersions);
  assert.deepEqual(release.recommendedAuthoringPackages, {
    contracts: '0.1.46', componentKit: '0.1.40', cli: '0.1.78', createComponent: '0.1.68',
  });
  const {releaseDigest, ...material} = release;
  assert.equal(releaseDigest, 'sha256:' + createHash('sha256').update(canonicalizePromptFramePolicy(material)).digest('hex'));
});

test('repository release metadata binds the current templates and independently selected package versions', async () => {
  const release = authoringStandardReleaseSchema.parse(JSON.parse(await readFile(new URL('../../../authoring-release.json', import.meta.url), 'utf8')));
  assert.notEqual(release.releaseId, AUTHORING_STANDARD_RELEASE_ID);
  const templates = new URL('../../create-component/templates/', import.meta.url);
  async function mergeFiles(template, entries, prefix = '') {
    for (const item of await readdir(new URL(prefix, template), {withFileTypes: true})) {
      const path = prefix + item.name;
      if (item.isDirectory()) await mergeFiles(template, entries, path + '/');
      else if (item.isFile()) entries.set(path, createHash('sha256').update(await readFile(new URL(path, template))).digest('hex'));
    }
  }
  const base = new Map();
  await mergeFiles(new URL('react-remotion/', templates), base);
  const names = ['react-remotion', 'spatial-object', 'spatial-effect', 'spatial-transition', 'spatial-motion', 'audio', 'spatial-world'];
  assert.deepEqual(release.scaffoldTemplates.map(template => template.name), names);
  for (const [index, name] of names.entries()) {
    const files = new Map(base);
    if (name !== 'react-remotion') await mergeFiles(new URL(name + '/', templates), files);
    const entries = [...files].map(([path, sha256]) => ({path, sha256}))
      .sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    const digest = 'sha256:' + createHash('sha256').update(canonicalizePromptFramePolicy(entries)).digest('hex');
    assert.equal(release.scaffoldTemplates[index].digest, digest, name);
  }

  const packageFiles = {
    contracts: new URL('../package.json', import.meta.url),
    componentKit: new URL('../../component-kit/package.json', import.meta.url),
    cli: new URL('../../cli/package.json', import.meta.url),
    createComponent: new URL('../../create-component/package.json', import.meta.url),
  };
  for (const [key, packageFile] of Object.entries(packageFiles)) {
    const packageJson = JSON.parse(await readFile(packageFile, 'utf8'));
    assert.equal(release.activePackageCohort[key].version, packageJson.version, key);
    assert.equal(release.activePackageCohort[key].name, packageJson.name, key);
  }

  const { releaseDigest, ...digestMaterial } = release;
  const computedDigest = `sha256:${createHash('sha256')
    .update(canonicalizePromptFramePolicy(digestMaterial))
    .digest('hex')}`;
  assert.equal(releaseDigest, computedDigest);
});

test('CLI offline metadata remains bound to its own version without forcing other package upgrades', async () => {
  const release = authoringStandardReleaseSchema.parse(JSON.parse(await readFile(new URL('../../cli/authoring-release.json', import.meta.url), 'utf8')));
  const cli = JSON.parse(await readFile(new URL('../../cli/package.json', import.meta.url), 'utf8'));
  assert.equal(release.activePackageCohort.cli.version, cli.version);
  const {releaseDigest, ...material} = release;
  assert.equal(releaseDigest, 'sha256:' + createHash('sha256').update(canonicalizePromptFramePolicy(material)).digest('hex'));
});

test('freshness decision keeps local and current standard fingerprints separate', () => {
  const decision = authoringStandardFreshnessDecisionSchema.parse({
    status: 'upload_blocking',
    target: 'marketplace_authoring',
    localStandardVersion: 'component-standard.v0.0.9',
    localStandardSourceHash: `sha256:${'0'.repeat(64)}`,
    localReleaseId: 'authoring-release-legacy',
    localReleaseDigest: `sha256:${'1'.repeat(64)}`,
    currentStandardVersion: COMPONENT_STANDARD_VERSION,
    currentStandardSourceHash: COMPONENT_STANDARD_SOURCE_HASH,
    currentReleaseId: PROMPTFRAME_AUTHORING_STANDARD_RELEASE.releaseId,
    currentReleaseDigest: PROMPTFRAME_AUTHORING_STANDARD_RELEASE.releaseDigest,
    currentReleaseStage: 'stable',
    promotionResponsibility: 'platform_release_maintainer',
    minPackageVersions: PROMPTFRAME_AUTHORING_STANDARD_RELEASE.minPackageVersions,
    recommendedAuthoringPackages: PROMPTFRAME_AUTHORING_STANDARD_RELEASE.recommendedAuthoringPackages,
    diagnostic: {
      code: 'standard.freshness.upload_blocking',
      severity: 'error',
      message: 'Local authoring standard is stale.',
    },
    retryable: false,
  });

  assert.equal(decision.status, 'upload_blocking');
  assert.notEqual(decision.localStandardSourceHash, decision.currentStandardSourceHash);
  assert.notEqual(decision.localReleaseDigest, decision.currentReleaseDigest);
  assert.equal(decision.currentReleaseStage, 'stable');
  assert.equal(decision.promotionResponsibility, 'platform_release_maintainer');
  assert.equal(decision.diagnostic.code, 'standard.freshness.upload_blocking');
});

test('public resource policy and schemas describe component public assets', () => {
  assert.equal(PROMPTFRAME_PUBLIC_RESOURCE_POLICY.contractVersion, COMPONENT_PUBLIC_RESOURCES_CONTRACT_VERSION);
  assert.ok(PROMPTFRAME_PUBLIC_RESOURCE_POLICY.allowedExtensions.image.includes('.png'));
  assert.ok(PROMPTFRAME_PUBLIC_RESOURCE_POLICY.allowedExtensions.font.includes('.woff2'));
  assert.equal(PROMPTFRAME_PUBLIC_RESOURCE_POLICY.runtime.injectedProp, 'promptFrameResources');

  const manifest = componentPublicResourceManifestSchema.parse({
    contractVersion: COMPONENT_PUBLIC_RESOURCES_CONTRACT_VERSION,
    basePath: '/',
    entries: [
      {
        publicPath: '/logo.png',
        sourcePath: 'public/logo.png',
        artifactPath: 'resources/public/logo.png',
        kind: 'image',
        contentType: 'image/png',
        sizeBytes: 12,
        sha256: `sha256:${'a'.repeat(64)}`,
      },
    ],
    totalBytes: 12,
    generatedAt: '2026-06-13T00:00:00.000Z',
  });

  const runtime = componentRuntimeResourceManifestSchema.parse({
    contractVersion: COMPONENT_PUBLIC_RESOURCES_CONTRACT_VERSION,
    entries: [
      {
        ...manifest.entries[0],
        url: '/public/component-resources/demo/logo.png',
      },
    ],
  });

  assert.equal(manifest.entries[0].publicPath, '/logo.png');
  assert.equal(runtime.entries[0].url, '/public/component-resources/demo/logo.png');
  assert.throws(() => componentPublicResourceManifestSchema.parse({
    ...manifest,
    entries: [{ ...manifest.entries[0], publicPath: '/../secret.png' }],
  }));
});
