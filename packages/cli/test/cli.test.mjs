import assert from 'node:assert/strict';
import {PROMPTFRAME_AUTHORING_STANDARD_RELEASE} from '../dist/authoring-release.js';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test,{after} from 'node:test';
import { promisify } from 'node:util';
import {
  COMPONENT_STANDARD_SOURCE_HASH,
  PROMPTFRAME_PUBLIC_SECURITY_POLICY,
  PROMPTFRAME_PUBLIC_SECURITY_POLICY_DIGEST,
} from '@promptframe/contracts';

// Each spawned CLI sees only this test's local config and explicit endpoints.
// Personal credentials/config must never turn an offline fixture into a live read.
const testConfigRoot=await mkdtemp(path.join(os.tmpdir(),'promptframe-cli-suite-config-'));
const isolatedKeys=['PROMPTFRAME_CONFIG','PROMPTFRAME_API_BASE','REMOTION_MEDIA_API_BASE','PROMPTFRAME_CLI_TOKEN','PROMPTFRAME_CI_TOKEN',
  'XDG_CONFIG_HOME','PROMPTFRAME_ACCOUNT','PROMPTFRAME_ACCOUNT_DIRECTORY','PROMPTFRAME_AUTH_TOKEN','PROMPTFRAME_LANG'];
const originalEnv=Object.fromEntries(isolatedKeys.map(key=>[key,process.env[key]]));
for(const key of isolatedKeys)delete process.env[key];process.env.PROMPTFRAME_CONFIG=path.join(testConfigRoot,'config.json');
process.env.XDG_CONFIG_HOME=testConfigRoot;
process.env.PROMPTFRAME_LANG='en';
after(async()=>{for(const key of isolatedKeys){if(originalEnv[key]===undefined)delete process.env[key];else process.env[key]=originalEnv[key];}await rm(testConfigRoot,{recursive:true,force:true});});
const execFileAsync = promisify(execFile);
const PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS = PROMPTFRAME_AUTHORING_STANDARD_RELEASE.recommendedAuthoringPackages;
const nextAuthoringVersions = Object.fromEntries(Object.entries(PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS).map(([key, version]) => {
  const [major, minor, patch] = version.split('.').map(Number);
  return [key, `${major}.${minor}.${patch + 1}`];
}));
const cliPath = path.resolve(import.meta.dirname, '../dist/index.js');

function parseStderrJsonLines(stderr) {
  const lines = stderr.trim().split(/\n+/).filter(Boolean);
  const events = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.startsWith('{') && !line.endsWith('}')) {
      events.push(JSON.parse(lines.slice(index).join('\n')));
      break;
    }
    events.push(JSON.parse(line));
  }
  return events;
}

test('public-request reuses one exact version intent without ZIP upload or approval', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-public-request-'));
  const reads = [];
  const server = await createServer(async (req, res) => {
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/components/marketplace/builds/component_build_owned/public-request');
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    assert.deepEqual(body, {auditReason: 'Own exact-version public review'});
    assert.match(req.headers['x-request-id'], /^public-review-[a-f0-9]{64}$/);
    reads.push(req.headers['x-request-id']);
    writeJson(res, {success: true, publication: {publicationId: 'original-review', status: 'public_pending'}});
  });
  try {
    const config = path.join(dir, 'config.json'); await writeFile(config, JSON.stringify({endpoint: server.url, tenantId: 'owned'}));
    for (let i = 0; i < 2; i++) {
      const {stdout} = await execFileAsync('node', [cliPath, 'public-request', 'component_build_owned',
        '--reason', 'Own exact-version public review', '--config', config, '--json']);
      const value = JSON.parse(stdout);
      assert.equal(value.publication.status, 'public_pending');
      assert.equal(value.buildId, 'component_build_owned');
      assert.equal(value.requestId, reads[i]);
    }
    assert.equal(reads.length, 2);
    assert.equal(reads[0], reads[1]);
  } finally { await server.close(); await rm(dir, {recursive: true, force: true}); }
});

test('status resolves endpoint from local config and returns platform payload JSON', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-status-'));
  const server = await createServer(async (req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/components/marketplace/builds/build-123');
    assert.equal(req.headers['x-tenant-id'], 'tenant-a');
    writeJson(res, {
      success: true,
      build: {
        buildId: 'build-123',
        status: 'succeeded',
        statusUrl: '/admin/components/builds/build-123',
        diagnostics: [{ code: 'component_market.build.succeeded', severity: 'info', message: 'ready' }],
      },
    });
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      endpoint: server.url,
      tenantId: 'tenant-a',
    }));
    const { stdout } = await execFileAsync('node', [
      cliPath,
      'status',
      'build-123',
      '--json',
      '--config',
      configPath,
    ]);
    const payload = JSON.parse(stdout);
    assert.equal(payload.success, true);
    assert.equal(payload.build.status, 'succeeded');
    assert.equal(payload.command, 'status');
    assert.equal(payload.endpoint, server.url);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('status fail-on-build-failed gates failed platform builds without changing default read-only status', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-status-gate-'));
  const server = await createServer(async (req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/components/marketplace/builds/build-failed');
    writeJson(res, {
      success: true,
      build: {
        buildId: 'build-failed',
        status: 'failed',
        diagnostics: [{
          code: 'component_market.build.preview_failed',
          severity: 'error',
          message: 'preview probe failed',
        }],
      },
    });
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({ endpoint: server.url }));

    const readOnly = await execFileAsync('node', [
      cliPath,
      'status',
      'build-failed',
      '--json',
      '--config',
      configPath,
    ]);
    const readOnlyPayload = JSON.parse(readOnly.stdout);
    assert.equal(readOnlyPayload.build.status, 'failed');

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'status',
        'build-failed',
        '--json',
        '--fail-on-build-failed',
        '--config',
        configPath,
      ]),
      (error) => {
        assert.equal(error.code, 1);
        assert.equal(JSON.parse(error.stdout).build.status, 'failed');
        assert.match(error.stderr, /status\.build\.failed/);
        assert.match(error.stderr, /component_market\.build\.preview_failed/);
        return true;
      },
    );
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('missing endpoint emits a stable diagnostic code and nonzero exit', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-missing-endpoint-'));
  try {
    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'status',
        'build-123',
        '--config',
        path.join(dir, 'missing.json'),
      ], {
        env: {
          ...process.env,
          PROMPTFRAME_API_BASE: '',
          REMOTION_MEDIA_API_BASE: '',
        },
      }),
      (error) => {
        assert.equal(error.code, 2);
        assert.match(error.stderr, /status\.endpoint\.missing/);
        assert.match(error.stderr, /No default production endpoint/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload, probe, and reindex call platform transport paths with stable JSON', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-transport-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    calls.push({ method: req.method, url: req.url, body });
    if (req.url === '/components/standard') {
      assert.equal(req.method, 'GET');
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      assert.equal(req.method, 'POST');
      assert.equal(req.headers['x-promptframe-upload-target'], 'project_private_generation');
      assert.equal(req.headers['x-promptframe-version-notes'], 'Initial visual polish');
      assert.equal(req.headers['x-promptframe-security-policy-version'], PROMPTFRAME_PUBLIC_SECURITY_POLICY.policyVersion);
      assert.equal(req.headers['x-promptframe-security-policy-digest'], PROMPTFRAME_PUBLIC_SECURITY_POLICY_DIGEST);
      assert.equal(req.headers['x-promptframe-security-evaluator-mode'], 'ast');
      assert.match(body.toString('latin1'), /fake component zip/);
      writeJson(res, { success: true, jobId: 'build-uploaded', status: 'queued' });
      return;
    }
    if (req.url === '/components/marketplace/builds/build-uploaded/probes/run') {
      assert.equal(req.method, 'POST');
      assert.deepEqual(JSON.parse(body.toString('utf8')), { level: 'standard' });
      writeJson(res, { success: true, probe: { level: 'standard', status: 'ready', diagnostics: [] } });
      return;
    }
    if (req.url === '/components/marketplace/builds/build-uploaded/evidence/reindex') {
      assert.equal(req.method, 'POST');
      assert.deepEqual(JSON.parse(body.toString('utf8')), { providerKind: 'cloud_embedding' });
      writeJson(res, { success: true, evidence: [], providers: [] });
      return;
    }
    res.statusCode = 404;
    writeJson(res, { success: false, error: `unexpected ${req.method} ${req.url}` });
  });
  try {
    const zipPath = path.join(dir, 'component.zip');
    await writeFile(zipPath, 'fake component zip');
    const upload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upload',
      zipPath,
      '--endpoint',
      server.url,
      '--target',
      'project_private_generation',
      '--release-notes',
      'Initial visual polish',
      '--json',
    ])).stdout);
    assert.equal(upload.command, 'upload');
    assert.equal(upload.jobId, 'build-uploaded');
    assert.equal(upload.versionNotes, 'Initial visual polish');
    assert.equal(upload.diagnostic.code, 'upload.completed');

    const probe = JSON.parse((await execFileAsync('node', [
      cliPath,
      'probe',
      'build-uploaded',
      '--endpoint',
      server.url,
      '--level',
      'standard',
      '--json',
    ])).stdout);
    assert.equal(probe.command, 'probe');
    assert.equal(probe.probe.status, 'ready');
    assert.equal(probe.diagnostic.code, 'probe.completed');

    const reindex = JSON.parse((await execFileAsync('node', [
      cliPath,
      'reindex',
      'build-uploaded',
      '--endpoint',
      server.url,
      '--provider-kind',
      'cloud_embedding',
      '--json',
    ])).stdout);
    assert.equal(reindex.command, 'reindex');
    assert.equal(reindex.success, true);
    assert.equal(reindex.diagnostic.code, 'reindex.completed');
    assert.deepEqual(calls.map((call) => call.url), [
      '/components/standard',
      '/components/marketplace/upload',
      '/components/marketplace/builds/build-uploaded/probes/run',
      '/components/marketplace/builds/build-uploaded/evidence/reindex',
    ]);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload forwards sanitized version notes from environment fallback', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-version-notes-env-'));
  const expectedNotes = 'Release heading second line with spacing';
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      assert.equal(req.method, 'POST');
      assert.equal(req.headers['x-promptframe-version-notes'], expectedNotes);
      assert.match(body.toString('latin1'), /fake component zip/);
      writeJson(res, { success: true, jobId: 'build-uploaded', status: 'queued' });
      return;
    }
    res.statusCode = 404;
    writeJson(res, { success: false, error: `unexpected ${req.method} ${req.url}` });
  });
  try {
    const zipPath = path.join(dir, 'component.zip');
    await writeFile(zipPath, 'fake component zip');
    const upload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upload',
      zipPath,
      '--endpoint',
      server.url,
      '--target',
      'project_private_generation',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_VERSION_NOTES: 'Release heading\nsecond line   with   spacing',
      },
    })).stdout);
    assert.equal(upload.command, 'upload');
    assert.equal(upload.versionNotes, expectedNotes);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('remote commands forward optional dev auth headers without defaulting production auth', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-auth-headers-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    calls.push({
      method: req.method,
      url: req.url,
      roles: req.headers['x-auth-roles'],
      permissions: req.headers['x-auth-permissions'],
      body,
    });
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, { success: true, jobId: 'build-auth', status: 'queued' });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const zipPath = path.join(dir, 'component.zip');
    await writeFile(zipPath, 'fake component zip');
    const upload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upload',
      zipPath,
      '--endpoint',
      server.url,
      '--target',
      'project_private_generation',
      '--auth-roles',
      'tenant_admin,marketplace_admin',
      '--auth-permissions',
      'component:marketplace:write,component:marketplace:review',
      '--json',
    ])).stdout);

    assert.equal(upload.jobId, 'build-auth');
    assert.deepEqual(calls.map((call) => call.url), ['/components/standard', '/components/marketplace/upload']);
    for (const call of calls) {
      assert.equal(call.roles, 'tenant_admin,marketplace_admin');
      assert.equal(call.permissions, 'component:marketplace:write,component:marketplace:review');
    }
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('login verifies a bearer token, stores a 0600 local credential, and never prints the token secret', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-login-token-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
    });
    if (req.url === '/cli/auth/whoami') {
      assert.equal(req.method, 'GET');
      assert.equal(req.headers.authorization, 'Bearer pf_human_secret_once');
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_human',
        tokenKind: 'human',
        principal: {
          tenantId: 'tenant-a',
          userId: 'user-a',
          projectId: 'project-a',
          displayIdentifier: 'user@example.com',
          permissions: ['component:marketplace:read'],
        },
        scopes: ['component.status.read'],
        expiresAt: '2099-06-10T00:00:00.000Z',
        revoked: false,
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    const { stdout } = await execFileAsync('node', [
      cliPath,
      'login',
      '--endpoint',
      server.url,
      '--token',
      'pf_human_secret_once',
      '--config',
      configPath,
      '--json',
    ]);
    assert.doesNotMatch(stdout, /pf_human_secret_once/);
    const payload = JSON.parse(stdout);
    assert.equal(payload.command, 'login');
    assert.equal(payload.diagnostic.code, 'login.completed');
    assert.equal(payload.credential.tokenId, 'cli_token_human');
    assert.equal(payload.credential.displayIdentifier, 'user@example.com');
    assert.equal(payload.credential.tokenSecret, undefined);
    assert.equal(payload.storage.diagnostic.code, 'cli.auth.file_credential_warning');
    assert.deepEqual(calls.map((call) => call.url), ['/cli/auth/whoami']);

    const saved = JSON.parse(await readFile(configPath, 'utf8'));
    assert.equal(saved.endpoint, server.url);
    assert.equal(saved.credential.tokenSecret, 'pf_human_secret_once');
    assert.equal(saved.credential.endpoint, server.url);
    assert.equal((await stat(configPath)).mode & 0o777, 0o600);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('login completes browser device code flow without printing the token secret', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-login-device-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    calls.push({
      method: req.method,
      url: req.url,
      body: body.length > 0 ? JSON.parse(body.toString('utf8')) : undefined,
    });
    if (req.url === '/cli/auth/device/start') {
      assert.equal(req.method, 'POST');
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        deviceCode: 'device-123',
        userCode: 'PF-1234',
        verificationUri: `${server.url}/cli/device`,
        verificationUriComplete: `${server.url}/cli/device?user_code=PF-1234`,
        expiresAt: '2099-06-09T00:10:00.000Z',
        intervalSeconds: 1,
      }, 201);
      return;
    }
    if (req.url === '/cli/auth/device/poll') {
      assert.equal(req.method, 'POST');
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        status: 'approved',
        credential: {
          contractVersion: 'cli-auth.v0.1.0',
          endpoint: server.url,
          tokenId: 'cli_token_device',
          tokenKind: 'human',
          displayIdentifier: 'author@example.com',
          tenantId: 'tenant-a',
          projectId: 'project-a',
          expiresAt: '2099-07-09T00:00:00.000Z',
          tokenSecret: 'pf_cli_secret_from_poll',
        },
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    const { stdout } = await execFileAsync('node', [
      cliPath,
      'login',
      '--endpoint',
      server.url,
      '--config',
      configPath,
      '--poll-interval-seconds',
      '1',
      '--timeout-seconds',
      '2',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_CLI_TOKEN: '',
        PROMPTFRAME_CI_TOKEN: '',
      },
    });
    assert.doesNotMatch(stdout, /pf_cli_secret_from_poll/);
    const payload = JSON.parse(stdout);
    assert.equal(payload.command, 'login');
    assert.equal(payload.credential.tokenId, 'cli_token_device');
    assert.equal(payload.credential.tokenSecret, undefined);
    assert.equal(payload.device.userCode, 'PF-1234');
    assert.deepEqual(calls.map((call) => call.url), [
      '/cli/auth/device/start',
      '/cli/auth/device/poll',
      '/cli/auth/whoami',
    ]);

    const saved = JSON.parse(await readFile(configPath, 'utf8'));
    assert.equal(saved.endpoint, server.url);
    assert.equal(saved.credential.tokenSecret, 'pf_cli_secret_from_poll');
    assert.equal(saved.credential.endpoint, server.url);
    assert.equal((await stat(configPath)).mode & 0o777, 0o600);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('whoami uses the stored matching endpoint credential as a bearer token', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-whoami-token-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      tenantId: req.headers['x-tenant-id'],
      userId: req.headers['x-user-id'],
      roles: req.headers['x-auth-roles'],
    });
    if (req.url === '/cli/auth/whoami') {
      assert.equal(req.method, 'GET');
      assert.equal(req.headers.authorization, 'Bearer pf_stored_secret');
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_stored',
        tokenKind: 'human',
        principal: {
          tenantId: 'tenant-a',
          userId: 'user-a',
          projectId: 'project-a',
          permissions: ['component:marketplace:read'],
        },
        scopes: ['component.status.read'],
        expiresAt: '2099-06-10T00:00:00.000Z',
        revoked: false,
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      endpoint: server.url,
      credential: {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_stored',
        tokenKind: 'human',
        displayIdentifier: 'user@example.com',
        tenantId: 'tenant-a',
        projectId: 'project-a',
        expiresAt: '2099-06-10T00:00:00.000Z',
        tokenSecret: 'pf_stored_secret',
      },
    }, null, 2));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'whoami',
      '--config',
      configPath,
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'whoami');
    assert.equal(payload.tokenId, 'cli_token_stored');
    assert.equal(payload.principal.tenantId, 'tenant-a');
    assert.equal(payload.diagnostic.code, 'whoami.completed');
    assert.equal(payload.tokenSecret, undefined);
    const humanOutput = (await execFileAsync('node', [
      cliPath,
      'whoami',
      '--config',
      configPath,
    ])).stdout;
    assert.match(humanOutput, /Token: human cli_token_stored \/ expires 2099-06-10T00:00:00\.000Z \(server\)/);
    assert.equal(humanOutput.includes('pf_stored_secret'), false);

    assert.deepEqual(calls, [{
      method: 'GET',
      url: '/cli/auth/whoami',
      authorization: 'Bearer pf_stored_secret',
      tenantId: undefined,
      userId: undefined,
      roles: undefined,
    }, {
      method: 'GET',
      url: '/cli/auth/whoami',
      authorization: 'Bearer pf_stored_secret',
      tenantId: undefined,
      userId: undefined,
      roles: undefined,
    }]);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('logout revokes the current bearer token and clears the stored credential', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-logout-token-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
    });
    if (req.url === '/cli/auth/logout') {
      assert.equal(req.method, 'POST');
      assert.equal(req.headers.authorization, 'Bearer pf_logout_secret');
      writeJson(res, {
        success: true,
        token: {
          tokenId: 'cli_token_logout',
          revokedAt: '2026-06-09T00:00:00.000Z',
        },
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      endpoint: server.url,
      credential: {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_logout',
        tokenKind: 'human',
        tenantId: 'tenant-a',
        projectId: 'project-a',
        expiresAt: '2099-06-10T00:00:00.000Z',
        tokenSecret: 'pf_logout_secret',
      },
    }, null, 2));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'logout',
      '--config',
      configPath,
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'logout');
    assert.equal(payload.diagnostic.code, 'logout.completed');
    assert.equal(payload.clearedLocalCredential, true);
    assert.equal(payload.token.tokenId, 'cli_token_logout');
    assert.doesNotMatch(JSON.stringify(payload), /pf_logout_secret/);
    assert.deepEqual(calls.map((call) => call.url), ['/cli/auth/logout']);
    const saved = JSON.parse(await readFile(configPath, 'utf8'));
    assert.equal(saved.endpoint, server.url);
    assert.equal(saved.credential, undefined);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('whoami without a bearer credential emits a stable login-required diagnostic', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-whoami-missing-token-'));
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      endpoint: 'https://promptframe.example/api-proxy',
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'whoami',
        '--config',
        configPath,
        '--json',
      ], {
        env: {
          ...process.env,
          PROMPTFRAME_CI_TOKEN: '',
          PROMPTFRAME_CLI_TOKEN: '',
        },
      }),
      (error) => {
        assert.equal(error.code, 2);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'whoami');
        assert.equal(payload.diagnostic.code, 'cli.auth.login_required');
        assert.equal(payload.retryable, false);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('discovery and project commands fetch self-service context without owner overrides', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-discovery-projects-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      tenantId: req.headers['x-tenant-id'],
      userId: req.headers['x-user-id'],
      projectId: req.headers['x-project-id'],
    });
    if (req.url === '/cli/discovery') {
      assert.equal(req.method, 'GET');
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        endpointProfile: 'local',
        authRequired: true,
        projectDiscoveryRequiresAuth: true,
        selfCiTokensSupported: true,
        uploadTargets: ['marketplace_authoring', 'project_private_generation'],
      });
      return;
    }
    if (req.url === '/cli/projects') {
      assert.equal(req.method, 'GET');
      assert.equal(req.headers.authorization, 'Bearer pf_self_secret');
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        currentProjectId: 'project-a',
        selectionRequired: false,
        projects: [
          {
            tenantId: 'tenant-a',
            projectId: 'project-a',
            name: 'Project A',
            visibility: 'shared',
            role: 'editor',
            source: 'invite',
            status: 'active',
            isCurrent: true,
          },
        ],
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      endpoint: server.url,
      credential: {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_self',
        tokenKind: 'human',
        tenantId: 'tenant-a',
        projectId: 'project-a',
        expiresAt: '2099-06-10T00:00:00.000Z',
        tokenSecret: 'pf_self_secret',
      },
    }, null, 2));

    const discovery = JSON.parse((await execFileAsync('node', [
      cliPath,
      'discovery',
      '--config',
      configPath,
      '--json',
    ])).stdout);
    assert.equal(discovery.command, 'discovery');
    assert.equal(discovery.endpoint, server.url);
    assert.equal(discovery.selfCiTokensSupported, true);
    assert.deepEqual(discovery.uploadTargets, ['marketplace_authoring', 'project_private_generation']);
    assert.equal(discovery.diagnostic.code, 'discovery.completed');

    const list = JSON.parse((await execFileAsync('node', [
      cliPath,
      'project',
      'list',
      '--config',
      configPath,
      '--json',
    ])).stdout);
    assert.equal(list.command, 'project.list');
    assert.equal(list.currentProjectId, 'project-a');
    assert.equal(list.projects[0].projectId, 'project-a');
    assert.equal(list.projects[0].isCurrent, true);

    const current = JSON.parse((await execFileAsync('node', [
      cliPath,
      'project',
      'current',
      '--config',
      configPath,
      '--json',
    ])).stdout);
    assert.equal(current.command, 'project.current');
    assert.equal(current.currentProject.projectId, 'project-a');

    assert.equal(JSON.stringify(discovery).includes('pf_self_secret'), false);
    assert.equal(JSON.stringify(list).includes('pf_self_secret'), false);
    assert.equal(JSON.stringify(current).includes('pf_self_secret'), false);
    for (const call of calls) {
      assert.equal(call.tenantId, undefined);
      assert.equal(call.userId, undefined);
      assert.equal(call.projectId, undefined);
    }
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('init retains the canonical project namespace when it differs from the project id', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-init-namespace-'));
  const server = await createServer(async (_req, res) => writeJson(res, {
    contractVersion: 'cli-auth.v0.1.0', currentProjectId: 'opaque-project-id', selectionRequired: false,
    projects: [{ tenantId: 'tenant-a', projectId: 'opaque-project-id', namespace: 'author-project', isCurrent: true }],
  }));
  try {
    const result = JSON.parse((await execFileAsync('node', [cliPath, 'init', dir, '--endpoint', server.url, '--json'])).stdout);
    assert.equal(result.context.projectId, 'opaque-project-id');
    assert.equal(result.context.projectNamespace, 'author-project');
  } finally { await server.close(); await rm(dir, { recursive: true, force: true }); }
});

test('init writes a secret-free promptframe project context from current project', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-project-context-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      tenantId: req.headers['x-tenant-id'],
      userId: req.headers['x-user-id'],
      projectId: req.headers['x-project-id'],
    });
    if (req.url === '/cli/projects') {
      assert.equal(req.method, 'GET');
      assert.equal(req.headers.authorization, 'Bearer pf_self_secret');
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        currentProjectId: 'project-a',
        selectionRequired: false,
        projects: [
          {
            tenantId: 'tenant-a',
            projectId: 'project-a',
            projectNamespace: 'project-a',
            name: 'Project A',
            visibility: 'shared',
            role: 'editor',
            source: 'invite',
            status: 'active',
            isCurrent: true,
          },
        ],
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      credential: {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_self',
        tokenKind: 'human',
        tenantId: 'tenant-a',
        projectId: 'project-a',
        expiresAt: '2099-06-10T00:00:00.000Z',
        tokenSecret: 'pf_self_secret',
      },
    }, null, 2));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'init',
      dir,
      '--endpoint',
      server.url,
      '--config',
      configPath,
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'init');
    assert.equal(payload.contextPath, path.join(dir, '.promptframerc'));
    assert.equal(payload.project.projectId, 'project-a');
    assert.equal(payload.diagnostic.code, 'project_context.init.completed');

    const promptframeRc = JSON.parse(await readFile(path.join(dir, '.promptframerc'), 'utf8'));
    assert.deepEqual(promptframeRc, {
      schemaVersion: 'promptframe-project-context.v0.1.0',
      endpoint: server.url,
      tenantId: 'tenant-a',
      projectId: 'project-a',
      projectNamespace: 'project-a',
      defaultUploadTarget: 'project_private_generation',
      workspaceConfig: 'promptframe-workspace.json',
    });
    assert.equal(JSON.stringify(promptframeRc).includes('pf_self_secret'), false);
    assert.equal(JSON.stringify(promptframeRc).includes('tokenSecret'), false);
    for (const call of calls) {
      assert.equal(call.tenantId, undefined);
      assert.equal(call.userId, undefined);
      assert.equal(call.projectId, undefined);
    }
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('component commands use promptframerc endpoint and avoid owner override fields', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-component-commands-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    calls.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      tenantId: req.headers['x-tenant-id'],
      userId: req.headers['x-user-id'],
      projectId: req.headers['x-project-id'],
      body,
    });
    if (req.url === '/components/marketplace/self/components' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'Bearer pf_self_secret');
      const payload = JSON.parse(body.toString('utf8'));
      assert.deepEqual(payload, {
        componentId: '@project-a/hero-panel',
        displayName: 'Hero Panel',
        description: 'Reusable hero panel for launch videos.',
      });
      writeJson(res, {
        success: true,
        declaration: {
          contractVersion: 'component-project-registry.v0.1.0',
          tenantId: 'tenant-a',
          projectId: 'project-a',
          userId: 'user-a',
          projectNamespace: 'project-a',
          componentId: '@project-a/hero-panel',
          componentSlug: 'hero-panel',
          displayName: 'Hero Panel',
          description: 'Reusable hero panel for launch videos.',
          status: 'declared',
          createdAt: '2026-06-17T00:00:00.000Z',
          updatedAt: '2026-06-17T00:00:00.000Z',
        },
      }, 201);
      return;
    }
    if (req.url === '/components/marketplace/self/components' && req.method === 'GET') {
      assert.equal(req.headers.authorization, 'Bearer pf_self_secret');
      writeJson(res, {
        success: true,
        declarations: [
          {
            contractVersion: 'component-project-registry.v0.1.0',
            tenantId: 'tenant-a',
            projectId: 'project-a',
            userId: 'user-a',
            projectNamespace: 'project-a',
            componentId: '@project-a/hero-panel',
            componentSlug: 'hero-panel',
            displayName: 'Hero Panel',
            status: 'declared',
            createdAt: '2026-06-17T00:00:00.000Z',
            updatedAt: '2026-06-17T00:00:00.000Z',
          },
        ],
        components: [],
        items: [],
        builds: [],
        page: {
          cursor: null,
          nextCursor: null,
          hasNextPage: false,
          pageSize: 25,
          totalCount: 0,
        },
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.method} ${req.url}` }, 404);
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      credential: {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_self',
        tokenKind: 'human',
        tenantId: 'tenant-a',
        projectId: 'project-a',
        expiresAt: '2099-06-10T00:00:00.000Z',
        tokenSecret: 'pf_self_secret',
      },
    }, null, 2));
    await writeFile(path.join(dir, '.promptframerc'), JSON.stringify({
      schemaVersion: 'promptframe-project-context.v0.1.0',
      endpoint: server.url,
      tenantId: 'tenant-a',
      projectId: 'project-a',
      projectNamespace: 'project-a',
      defaultUploadTarget: 'marketplace_authoring',
      workspaceConfig: 'promptframe-workspace.json',
    }, null, 2));

    const created = JSON.parse((await execFileAsync('node', [
      cliPath,
      'component',
      'create',
      '@project-a/hero-panel',
      '--display-name',
      'Hero Panel',
      '--description',
      'Reusable hero panel for launch videos.',
      '--config',
      configPath,
      '--json',
    ], { cwd: dir })).stdout);
    assert.equal(created.command, 'component.create');
    assert.equal(created.endpoint, server.url);
    assert.equal(created.declaration.componentId, '@project-a/hero-panel');
    assert.equal(JSON.stringify(created).includes('pf_self_secret'), false);

    const listed = JSON.parse((await execFileAsync('node', [
      cliPath,
      'component',
      'list',
      '--config',
      configPath,
      '--json',
    ], { cwd: dir })).stdout);
    assert.equal(listed.command, 'component.list');
    assert.equal(listed.endpoint, server.url);
    assert.deepEqual(listed.declarations.map((item) => item.componentId), ['@project-a/hero-panel']);
    assert.equal(JSON.stringify(listed).includes('pf_self_secret'), false);

    assert.deepEqual(calls.map((call) => `${call.method} ${call.url}`), [
      'POST /components/marketplace/self/components',
      'GET /components/marketplace/self/components',
    ]);
    for (const call of calls) {
      assert.equal(call.tenantId, undefined);
      assert.equal(call.userId, undefined);
      assert.equal(call.projectId, undefined);
    }
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('component commands reject secret-bearing promptframe project context', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-project-context-secret-'));
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      credential: {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: 'http://127.0.0.1:9/api-proxy',
        tokenId: 'cli_token_self',
        tokenKind: 'human',
        tenantId: 'tenant-a',
        projectId: 'project-a',
        expiresAt: '2099-06-10T00:00:00.000Z',
        tokenSecret: 'pf_self_secret',
      },
    }, null, 2));
    await writeFile(path.join(dir, '.promptframerc'), JSON.stringify({
      schemaVersion: 'promptframe-project-context.v0.1.0',
      endpoint: 'http://127.0.0.1:9/api-proxy',
      projectId: 'project-a',
      projectNamespace: 'project-a',
      tokenSecret: 'pf_must_not_live_in_repo',
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'component',
        'list',
        '--config',
        configPath,
        '--json',
      ], { cwd: dir }),
      (error) => {
        assert.equal(error.code, 2);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'component');
        assert.equal(payload.diagnostic.code, 'project_context.secret_field_forbidden');
        assert.match(payload.failureReason, /tokenSecret/);
        assert.equal(payload.failureReason.includes('pf_must_not_live_in_repo'), false);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('ci-token self-service commands create list and revoke without owner override fields', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-self-ci-token-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    calls.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      body,
    });
    if (req.url === '/cli/tokens/self' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'Bearer pf_self_secret');
      const payload = JSON.parse(body.toString('utf8'));
      assert.equal(payload.name, 'GitHub release');
      assert.deepEqual(payload.scopes, ['component.upload', 'component.status.read']);
      assert.deepEqual(payload.allowedUploadTargets, ['marketplace_authoring']);
      assert.equal(payload.tenantId, undefined);
      assert.equal(payload.projectId, undefined);
      assert.equal(payload.userId, undefined);
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        token: {
          contractVersion: 'cli-auth.v0.1.0',
          tokenId: 'ci_token_self',
          tokenKind: 'ci',
          name: 'GitHub release',
          endpoint: server.url,
          endpointProfile: 'local',
          tenantId: 'tenant-a',
          projectId: 'project-a',
          createdByUserId: 'user-a',
          scopes: ['component.upload', 'component.status.read'],
          allowedUploadTargets: ['marketplace_authoring'],
          expiresAt: '2099-07-01T00:00:00.000Z',
          createdReason: 'release automation',
          createdAt: '2026-06-14T00:00:00.000Z',
        },
        tokenSecret: 'pf_ci_secret_once',
      }, 201);
      return;
    }
    if (req.url === '/cli/tokens/self?status=active' && req.method === 'GET') {
      assert.equal(req.headers.authorization, 'Bearer pf_self_secret');
      writeJson(res, {
        contractVersion: 'cli-auth.v0.1.0',
        items: [
          {
            contractVersion: 'cli-auth.v0.1.0',
            tokenId: 'ci_token_self',
            tokenKind: 'ci',
            name: 'GitHub release',
            endpoint: server.url,
            endpointProfile: 'local',
            tenantId: 'tenant-a',
            projectId: 'project-a',
            createdByUserId: 'user-a',
            scopes: ['component.upload'],
            allowedUploadTargets: ['marketplace_authoring'],
            expiresAt: '2099-07-01T00:00:00.000Z',
            createdReason: 'release automation',
            createdAt: '2026-06-14T00:00:00.000Z',
          },
        ],
        tokens: [],
        page: {
          cursor: null,
          nextCursor: null,
          hasNextPage: false,
          pageSize: 25,
          totalCount: 1,
        },
        filtersApplied: { status: 'active' },
      });
      return;
    }
    if (req.url === '/cli/tokens/self/ci_token_self/revoke' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'Bearer pf_self_secret');
      assert.deepEqual(JSON.parse(body.toString('utf8')), {
        contractVersion: 'cli-auth.v0.1.0',
        reason: 'rotate release credential',
      });
      writeJson(res, {
        success: true,
        token: {
          contractVersion: 'cli-auth.v0.1.0',
          tokenId: 'ci_token_self',
          tokenKind: 'ci',
          name: 'GitHub release',
          endpoint: server.url,
          endpointProfile: 'local',
          tenantId: 'tenant-a',
          projectId: 'project-a',
          createdByUserId: 'user-a',
          scopes: ['component.upload'],
          allowedUploadTargets: ['marketplace_authoring'],
          expiresAt: '2099-07-01T00:00:00.000Z',
          createdReason: 'release automation',
          createdAt: '2026-06-14T00:00:00.000Z',
          revokedAt: '2026-06-14T00:10:00.000Z',
        },
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.method} ${req.url}` }, 404);
  });
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      endpoint: server.url,
      credential: {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_self',
        tokenKind: 'human',
        tenantId: 'tenant-a',
        projectId: 'project-a',
        expiresAt: '2099-06-10T00:00:00.000Z',
        tokenSecret: 'pf_self_secret',
      },
    }, null, 2));

    const created = JSON.parse((await execFileAsync('node', [
      cliPath,
      'ci-token',
      'create',
      '--name',
      'GitHub release',
      '--scope',
      'component.upload',
      '--scope',
      'component.status.read',
      '--upload-target',
      'marketplace_authoring',
      '--expires-at',
      '2099-07-01T00:00:00.000Z',
      '--reason',
      'release automation',
      '--config',
      configPath,
      '--json',
    ])).stdout);
    assert.equal(created.command, 'ci-token.create');
    assert.equal(created.token.tokenId, 'ci_token_self');
    assert.equal(created.tokenSecret, 'pf_ci_secret_once');

    const list = JSON.parse((await execFileAsync('node', [
      cliPath,
      'ci-token',
      'list',
      '--status',
      'active',
      '--config',
      configPath,
      '--json',
    ])).stdout);
    assert.equal(list.command, 'ci-token.list');
    assert.equal(list.items[0].tokenId, 'ci_token_self');
    assert.equal(JSON.stringify(list).includes('pf_ci_secret_once'), false);

    const revoked = JSON.parse((await execFileAsync('node', [
      cliPath,
      'ci-token',
      'revoke',
      'ci_token_self',
      '--reason',
      'rotate release credential',
      '--config',
      configPath,
      '--json',
    ])).stdout);
    assert.equal(revoked.command, 'ci-token.revoke');
    assert.equal(revoked.token.revokedAt, '2026-06-14T00:10:00.000Z');
    assert.equal(JSON.stringify(revoked).includes('pf_ci_secret_once'), false);

    assert.deepEqual(calls.map((call) => `${call.method} ${call.url}`), [
      'POST /cli/tokens/self',
      'GET /cli/tokens/self?status=active',
      'POST /cli/tokens/self/ci_token_self/revoke',
    ]);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('formal endpoints reject dev-header auth before remote transport', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-formal-dev-header-'));
  try {
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(configPath, JSON.stringify({
      endpoint: 'https://promptframe.example/api-proxy',
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'status',
        'build-123',
        '--config',
        configPath,
        '--auth-roles',
        'tenant_admin',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'status');
        assert.equal(payload.diagnostic.code, 'cli.auth.dev_header_formal_endpoint_forbidden');
        assert.match(payload.failureReason, /promptframe login --endpoint https:\/\/promptframe\.example\/api-proxy/);
        assert.match(payload.failureReason, /PROMPTFRAME_CI_TOKEN/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('setup-ci writes a GitHub workflow without embedding endpoint or token secrets', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-setup-ci-'));
  try {
    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'setup-ci',
      dir,
      '--provider',
      'github',
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'setup-ci');
    assert.equal(payload.provider, 'github');
    assert.equal(payload.diagnostic.code, 'setup_ci.github.completed');
    assert.equal(payload.workflowPath, path.join(dir, '.github/workflows/promptframe-component.yml'));
    assert.deepEqual(payload.requiredSecrets, ['PROMPTFRAME_CI_TOKEN']);
    assert.deepEqual(payload.requiredVariables, ['PROMPTFRAME_API_BASE']);

    const workflow = await readFile(payload.workflowPath, 'utf8');
    assert.match(workflow, /# promptframe-workflow-version: 3/);
    const {parse} = await import('yaml');
    const parsed = parse(workflow);
    const steps = Object.values(parsed.jobs).flatMap(job => job.steps || []);
    const review = steps.find(step => step.name === 'Request public review of this exact ready version');
    assert.ok(review);
    assert.match(review.if, /startsWith\(github.ref, 'refs\/tags\/'\)/);
    assert.match(review.if, /PROMPTFRAME_REQUEST_PUBLIC_ON_TAG == 'true'/);
    assert.equal(review.env.PROMPTFRAME_CI_TOKEN, '\u0024{{ secrets.PROMPTFRAME_PUBLIC_REVIEW_TOKEN }}');
    assert.equal(review.env.PROMPTFRAME_BUILD_ID, '\u0024{{ steps.upload.outputs.build_id }}');
    assert.match(review.run, /promptframe public-request/);
    assert.doesNotMatch(review.run, /promptframe upload/);
    assert.ok(steps.some(step => step.id === 'upload'));

    assert.match(workflow, /pull_request:/);
    assert.match(workflow, /branches: \[main\]/);
    assert.match(workflow, /\$\{\{ secrets\.PROMPTFRAME_CI_TOKEN \}\}/);
    assert.match(workflow, /\$\{\{ vars\.PROMPTFRAME_API_BASE \}\}/);
    assert.match(workflow, /promptframe check \. --json/);
    assert.match(workflow, /PROMPTFRAME_VERSION_NOTES=/);
    assert.match(workflow, /promptframe upload \. --endpoint "\$PROMPTFRAME_API_BASE" --release-notes "\$PROMPTFRAME_VERSION_NOTES" --json/);
    assert.match(workflow, /promptframe status "\$BUILD_ID" --endpoint "\$PROMPTFRAME_API_BASE" --json --fail-on-build-failed/);
    assert.match(workflow, /STATUS_EXIT=\$\{PIPESTATUS\[0\]\}/);
    assert.match(workflow, /::error title=PromptFrame platform build failed::/);
    assert.match(workflow, /exit "\$STATUS_EXIT"/);
    assert.match(workflow, /GITHUB_STEP_SUMMARY/);
    assert.match(workflow, /::warning title=/);
    assert.doesNotMatch(workflow, /pf_(?:ci|human|cli)_[A-Za-z0-9_-]+/);
    assert.doesNotMatch(workflow, /promptframe-beta|tail0fae3a|100\.\d+\.\d+\.\d+/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('setup-ci detects and upgrades stale managed GitHub workflows', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-setup-ci-upgrade-'));
  try {
    const workflowPath = path.join(dir, '.github/workflows/promptframe-component.yml');
    await mkdir(path.dirname(workflowPath), { recursive: true });
    await writeFile(workflowPath, [
      'name: PromptFrame Component',
      'on: push',
      'jobs: {}',
    ].join('\n'));

    const dryRun = JSON.parse((await execFileAsync('node', [
      cliPath,
      'setup-ci',
      dir,
      '--provider',
      'github',
      '--upgrade',
      '--dry-run',
      '--json',
    ])).stdout);

    assert.equal(dryRun.command, 'setup-ci');
    assert.equal(dryRun.diagnostic.code, 'setup_ci.workflow.upgrade_available');
    assert.equal(dryRun.dryRun, true);
    assert.equal(dryRun.workflow.currentVersion, null);
    assert.equal(dryRun.workflow.latestVersion, 3);
    assert.match(dryRun.workflow.repairCommand, /promptframe setup-ci .* --upgrade/);
    assert.equal(await readFile(workflowPath, 'utf8'), 'name: PromptFrame Component\non: push\njobs: {}');

    const upgraded = JSON.parse((await execFileAsync('node', [
      cliPath,
      'setup-ci',
      dir,
      '--provider',
      'github',
      '--upgrade',
      '--json',
    ])).stdout);

    assert.equal(upgraded.diagnostic.code, 'setup_ci.workflow.upgraded');
    assert.equal(upgraded.workflow.previousVersion, null);
    assert.equal(upgraded.workflow.latestVersion, 3);
    assert.match(await readFile(workflowPath, 'utf8'), /# promptframe-workflow-version: 3/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('setup-ci --workspace reports version-one workflows as stale before rewriting', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-setup-ci-workspace-upgrade-'));
  try {
    const componentDir = path.join(dir, 'components/motion-intro/image-particle-remotion');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [{
        id: '@demo/fixture-component',
        path: 'components/motion-intro/image-particle-remotion',
      }],
    }, null, 2));
    const workflowPath = path.join(dir, '.github/workflows/promptframe-workspace.yml');
    await mkdir(path.dirname(workflowPath), { recursive: true });
    await writeFile(workflowPath, [
      '# promptframe-workflow-version: 1',
      '# Generated by promptframe setup-ci --workspace. Keep this header when editing manually.',
      'name: PromptFrame Component Workspace',
    ].join('\n'));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'setup-ci',
      dir,
      '--provider',
      'github',
      '--workspace',
      '--upgrade',
      '--dry-run',
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'setup-ci');
    assert.equal(payload.workspace, true);
    assert.equal(payload.diagnostic.code, 'setup_ci.workflow.upgrade_available');
    assert.equal(payload.workflow.currentVersion, 1);
    assert.equal(payload.workflow.latestVersion, 4);
    assert.match(payload.workflow.message, /workflow 模板已过期/);
    assert.match(await readFile(workflowPath, 'utf8'), /# promptframe-workflow-version: 1/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check reports stale PromptFrame workflow templates as actionable diagnostics', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-check-stale-workflow-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const workflowPath = path.join(componentDir, '.github/workflows/promptframe-component.yml');
    await mkdir(path.dirname(workflowPath), { recursive: true });
    await writeFile(workflowPath, [
      '# promptframe-workflow-version: 1',
      '# Generated by promptframe setup-ci. Keep this header when editing manually.',
      'name: PromptFrame Component',
    ].join('\n'));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
      },
    })).stdout);

    const workflowDiagnostic = payload.diagnostics.find((item) => item.code === 'setup_ci.workflow.stale');
    assert.equal(workflowDiagnostic.severity, 'warning');
    assert.match(workflowDiagnostic.message, /workflow 模板已过期/);
    assert.match(workflowDiagnostic.repairHint, /promptframe setup-ci .* --upgrade/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('workspace validate reports component paths and manifest IDs', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-workspace-'));
  try {
    const componentDir = path.join(dir, 'components/motion-intro/image-particle-remotion');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [{
        id: '@demo/fixture-component',
        path: 'components/motion-intro/image-particle-remotion',
      }],
    }, null, 2));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'workspace',
      'validate',
      dir,
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'workspace.validate');
    assert.equal(payload.diagnostic.code, 'workspace.validate.completed');
    assert.equal(payload.workspace.configPath, path.join(dir, 'promptframe-workspace.json'));
    assert.equal(payload.components[0].id, '@demo/fixture-component');
    assert.equal(payload.components[0].path, 'components/motion-intro/image-particle-remotion');
    assert.equal(payload.components[0].manifest.id, '@demo/fixture-component');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('workspace validate reports unresolved workspace shared packages before generic dependency policy', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-workspace-shared-missing-'));
  try {
    const componentDir = path.join(dir, 'components/motion-intro/image-particle-remotion');
    await writeFixtureComponent(componentDir);
    const packageJson = JSON.parse(await readFile(path.join(componentDir, 'package.json'), 'utf8'));
    packageJson.dependencies['@demo/shared-utils'] = 'workspace:*';
    await writeFile(path.join(componentDir, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`);
    await writeFile(path.join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - "components/*"\n  - "packages/*"\n');
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [{
        id: '@demo/fixture-component',
        path: 'components/motion-intro/image-particle-remotion',
      }],
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'workspace',
        'validate',
        dir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'workspace');
        assert.equal(payload.diagnostic.code, 'workspace.shared_package.missing');
        assert.match(payload.failureReason, /共享包/);
        assert.match(payload.failureReason, /@demo\/shared-utils/);
        assert.match(payload.failureReason, /packages\/shared-utils\/package\.json/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('workspace validate blocks existing workspace shared packages with an explicit unsupported-inlining diagnostic', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-workspace-shared-unsupported-'));
  try {
    const componentDir = path.join(dir, 'components/motion-intro/image-particle-remotion');
    await writeFixtureComponent(componentDir);
    const packageJson = JSON.parse(await readFile(path.join(componentDir, 'package.json'), 'utf8'));
    packageJson.dependencies['@demo/shared-utils'] = 'workspace:*';
    await writeFile(path.join(componentDir, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`);
    await writeFile(path.join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - "components/*"\n  - "packages/*"\n');
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [{
        id: '@demo/fixture-component',
        path: 'components/motion-intro/image-particle-remotion',
      }],
    }, null, 2));
    await writeFileTree(path.join(dir, 'packages/shared-utils'), {
      'package.json': JSON.stringify({
        name: '@demo/shared-utils',
        version: '0.1.0',
        type: 'module',
      }, null, 2),
      'src/index.ts': 'export const tone = "warm";',
    });

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'workspace',
        'validate',
        dir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'workspace');
        assert.equal(payload.diagnostic.code, 'workspace.shared_package.inline_unsupported');
        assert.match(payload.failureReason, /暂不支持自动内联/);
        assert.match(payload.failureReason, /@demo\/shared-utils/);
        assert.match(payload.failureReason, /packages\/shared-utils/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('workspace validate rejects manifest id mismatches before upload', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-workspace-mismatch-'));
  try {
    const componentDir = path.join(dir, 'components/motion-intro/image-particle-remotion');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [{
        id: '@demo/wrong-component',
        path: 'components/motion-intro/image-particle-remotion',
      }],
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'workspace',
        'validate',
        dir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'workspace');
        assert.equal(payload.diagnostic.code, 'workspace.component.manifest_id_mismatch');
        assert.match(payload.failureReason, /@demo\/wrong-component/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('setup-ci auto-detects a workspace and separates hosted checks from scoped uploads', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-setup-ci-workspace-'));
  try {
    const componentDir = path.join(dir, 'components/motion-intro/image-particle-remotion');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [{
        id: '@demo/fixture-component',
        path: 'components/motion-intro/image-particle-remotion',
      }],
    }, null, 2));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'setup-ci',
      dir,
      '--provider',
      'github',
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'setup-ci');
    assert.equal(payload.provider, 'github');
    assert.equal(payload.workspace, true);
    assert.equal(payload.workflowPath, path.join(dir, '.github/workflows/promptframe-workspace.yml'));
    assert.deepEqual(payload.components, [{
      id: '@demo/fixture-component',
      path: 'components/motion-intro/image-particle-remotion',
    }]);
    assert.deepEqual(payload.optionalVariables, ['RUNNER_LABELS', 'PROMPTFRAME_CI_ENVIRONMENT']);

    const workflow = await readFile(payload.workflowPath, 'utf8');
    assert.match(workflow, /# promptframe-workflow-version: 4/);
    const {parse} = await import('yaml');
    const parsed = parse(workflow);
    const steps = Object.values(parsed.jobs).flatMap(job => job.steps || []);
    const review = steps.find(step => step.name === 'Request public review of this exact ready version');
    assert.ok(review);
    assert.match(review.if, /startsWith\(github.ref, 'refs\/tags\/'\)/);
    assert.match(review.if, /PROMPTFRAME_REQUEST_PUBLIC_ON_TAG == 'true'/);
    assert.equal(review.env.PROMPTFRAME_CI_TOKEN, '\u0024{{ secrets.PROMPTFRAME_PUBLIC_REVIEW_TOKEN }}');
    assert.equal(review.env.PROMPTFRAME_BUILD_ID, '\u0024{{ steps.upload.outputs.build_id }}');
    assert.match(review.run, /promptframe public-request/);
    assert.doesNotMatch(review.run, /promptframe upload/);
    assert.ok(steps.some(step => step.id === 'upload'));

    assert.equal(parsed.jobs.discover['runs-on'], 'ubuntu-latest');
    assert.equal(parsed.jobs.check['runs-on'], 'ubuntu-latest');
    assert.equal(parsed.on.workflow_dispatch.inputs.upload.default, false);
    assert.doesNotMatch(JSON.stringify([parsed.jobs.discover, parsed.jobs.check]), /PROMPTFRAME_CI_TOKEN|RUNNER_LABELS|PROMPTFRAME_API_BASE/);
    assert.match(parsed.jobs.upload.environment, /PROMPTFRAME_CI_ENVIRONMENT/);
    assert.match(parsed.jobs.upload.if, /github\.ref_protected/);
    assert.ok(!parsed.jobs.upload.steps.some(step => step.uses?.startsWith('actions/checkout')));
    for (const step of steps.filter(step => step.run)) {
      const script = path.join(dir, 'workflow-step.sh');
      await writeFile(script, step.run);
      await execFileAsync('bash', ['-n', script]);
    }
    assert.match(workflow, /promptframe workspace ci-select \./);
    assert.match(workflow, /matrix: \$\{\{ fromJSON\(needs\.discover\.outputs\.matrix\) \}\}/);
    assert.match(workflow, /COMPONENT_ID: \$\{\{ matrix\.componentId \}\}/);
    assert.match(workflow, /COMPONENT_PATH: \$\{\{ matrix\.componentPath \}\}/);
    assert.match(workflow, /vars\.RUNNER_LABELS/);
    assert.match(workflow, /npm install -g pnpm@10/);
    assert.match(workflow, /pnpm install --frozen-lockfile/);
    assert.match(workflow, /npm ci --prefix/);
    assert.match(workflow, /promptframe check \. --workspace-component "\$COMPONENT_ID" --json/);
    assert.match(workflow, /PROMPTFRAME_VERSION_NOTES=/);
    assert.match(workflow, /promptframe upload component\.zip --workspace-source-receipt component-source\.json --target project_private_generation --endpoint "\$PROMPTFRAME_API_BASE" --release-notes "\$PROMPTFRAME_VERSION_NOTES" --json/);
    assert.match(workflow, /promptframe status "\$BUILD_ID" --wait --endpoint "\$PROMPTFRAME_API_BASE" --json --fail-on-build-failed/);
    assert.match(workflow, /promptframe-check-\$\{\{ matrix\.artifactName \}\}/);
    assert.match(workflow, /promptframe-upload-\$\{\{ matrix\.artifactName \}\}/);
    assert.doesNotMatch(workflow, /Link lockfile for workspace components/);
    assert.doesNotMatch(workflow, /pf_(?:ci|human|cli)_[A-Za-z0-9_-]+/);
    assert.doesNotMatch(workflow, /promptframe-beta|tail0fae3a|100\.\d+\.\d+\.\d+/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload --workspace-component sends explicit source metadata headers', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-workspace-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    calls.push({ method: req.method, url: req.url, headers: req.headers, body });
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      assert.equal(req.headers['x-promptframe-source-mode'], 'workspace');
      assert.equal(req.headers['x-promptframe-source-workspace-config'], 'promptframe-workspace.json');
      assert.equal(req.headers['x-promptframe-source-workspace-component-id'], '@demo/fixture-component');
      assert.equal(req.headers['x-promptframe-source-component-path'], 'components/motion-intro/image-particle-remotion');
      assert.equal(req.headers['x-promptframe-source-manifest-id'], '@demo/fixture-component');
      assert.match(body.toString('latin1'), /manifest\.json/);
      writeJson(res, { success: true, buildId: 'build-workspace', status: 'queued' });
      return;
    }
    res.statusCode = 404;
    writeJson(res, { success: false, error: `unexpected ${req.method} ${req.url}` });
  });
  try {
    const componentDir = path.join(dir, 'components/motion-intro/image-particle-remotion');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [{
        id: '@demo/fixture-component',
        path: 'components/motion-intro/image-particle-remotion',
      }],
    }, null, 2));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upload',
      dir,
      '--workspace-component',
      '@demo/fixture-component',
      '--endpoint',
      server.url,
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'upload');
    assert.equal(payload.jobId, 'build-workspace');
    assert.equal(payload.source.mode, 'workspace');
    assert.equal(payload.source.workspaceComponentId, '@demo/fixture-component');
    assert.equal(payload.source.componentPath, 'components/motion-intro/image-particle-remotion');
    assert.deepEqual(calls.map((call) => call.url), [
      '/components/standard',
      '/components/marketplace/upload',
    ]);
    const archive = path.join(dir, 'checked.zip');
    const receipt = path.join(dir, 'source-receipt.json');
    const checked = (await execFileAsync('node', [cliPath, 'package', dir, '--workspace-component',
      '@demo/fixture-component', '--out', archive])).stdout;
    await writeFile(receipt, checked);
    const archiveUpload = [cliPath, 'upload', archive, '--workspace-source-receipt', receipt, '--endpoint', server.url, '--json'];
    const uploaded = JSON.parse((await execFileAsync('node', archiveUpload)).stdout);
    assert.deepEqual(uploaded.source, payload.source);
    assert.equal(uploaded.package.sha256, JSON.parse(checked).sha256);
    const editedReceipt = JSON.parse(checked);
    editedReceipt.sha256 = 'sha256:' + '0'.repeat(64);
    await writeFile(receipt, JSON.stringify(editedReceipt));
    await assert.rejects(execFileAsync('node', archiveUpload), /workspace\.ci\.receipt_mismatch/);
    assert.equal(calls.filter(call => call.method === 'POST').length, 2);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('check auto-detects a workspace root and checks configured components', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-check-workspace-root-'));
  try {
    await writeWorkspaceFixtureComponent(path.join(dir, 'components/alpha-motion'), '@demo/alpha-motion');
    await writeWorkspaceFixtureComponent(path.join(dir, 'components/beta-motion'), '@demo/beta-motion');
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [
        { id: '@demo/alpha-motion', path: 'components/alpha-motion' },
        { id: '@demo/beta-motion', path: 'components/beta-motion' },
      ],
    }, null, 2));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      dir,
      '--json',
    ])).stdout);

    assert.equal(payload.command, 'check');
    assert.equal(payload.workspace, true);
    assert.equal(payload.source.mode, 'workspace');
    assert.equal(payload.diagnostic.code, 'check.workspace.completed');
    assert.deepEqual(payload.components.map((component) => component.id), [
      '@demo/alpha-motion',
      '@demo/beta-motion',
    ]);
    assert.deepEqual(payload.components.map((component) => component.source.componentPath), [
      'components/alpha-motion',
      'components/beta-motion',
    ]);
    assert.ok(payload.components.every((component) => component.diagnostic.code === 'check.completed'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

function fixtureIdentity(label, platform = 'platform') {
  const digest = value => 'sha256:' + createHash('sha256').update(value).digest('hex');
  return {
    contractVersion: 'promptframe-account-identity/v1',
    platformDigest: digest(platform),
    accountDigest: digest(label),
  };
}

async function targetedFixture(t, overrides = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'promptframe-targeted-account-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const config = path.join(root, 'config.json');
  const component = path.join(root, 'component');
  await writeFixtureComponent(component);
  const identityA = fixtureIdentity('A');
  const state = {
    starts: [], uploads: [], calls: [], polls: 0, unsupported: false, approved: 'A',
    scopes: ['component.status.read', 'component.upload'], ...overrides,
  };
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const credential = id => ({
    endpoint: server.url, tokenSecret: 'fixture-' + id, tokenId: 'session-' + id,
    tokenKind: 'human', tenantId: 'test-tenant', projectId: 'same-project', expiresAt,
  });
  const store = id => writeFile(config, JSON.stringify({ endpoint: server.url, credential: credential(id) }));
  const server = await createServer(async (req, res) => {
    state.calls.push(req.url);
    const authorization = req.headers.authorization;
    if (req.url === '/cli/discovery') {
      assert.equal(authorization, undefined);
      const binding = {
        contractVersion: identityA.contractVersion,
        platformDigest: identityA.platformDigest,
        deviceStartField: 'expectedIdentity',
        credentialIdentityField: state.credentialIdentityField ?? 'accountIdentity',
        uploadHeader: state.uploadHeader ?? 'X-PromptFrame-Expected-Identity',
      };
      return writeJson(res, { accountIdentityBinding: state.unsupported ? undefined : binding });
    }
    if (req.url === '/cli/auth/whoami') {
      assert.deepEqual(JSON.parse(req.headers['x-promptframe-expected-identity']), identityA);
      const id = authorization === 'Bearer fixture-A' ? 'A' : 'B';
      // Also exercise the client's own comparison when the server returns the observed identity.
      return writeJson(res, {
        ...credential(id), tokenSecret: undefined, accountIdentity: fixtureIdentity(id), revoked: false,
        principal: { tenantId: 'test-tenant', userId: id, projectId: 'same-project' },
        scopes: state.scopes, allowedUploadTargets: ['project_private_generation'],
      });
    }
    if (req.url === '/cli/auth/device/start') {
      state.starts.push(JSON.parse((await readRequestBody(req)).toString()));
      return writeJson(res, {
        deviceCode: 'fixture-device', userCode: 'fixture-code', verificationUri: server.url + '/cli/device',
      });
    }
    if (req.url === '/cli/auth/device/poll') {
      state.polls++;
      return writeJson(res, { status: 'approved', credential: credential(state.approved) });
    }
    if (req.url === '/components/standard') {
      if (state.changeConfig) await store('B');
      return writeJson(res, { success: true, sourceHash: COMPONENT_STANDARD_SOURCE_HASH });
    }
    assert.equal(req.url, '/components/marketplace/upload');
    const body = await readRequestBody(req);
    state.uploads.push({ authorization, bytes: body.length, expected: req.headers['x-promptframe-expected-identity'] });
    if (state.rejectUpload) {
      res.statusCode = 403;
      return writeJson(res, { success: false, errorCode: 'cli.auth.account_mismatch' });
    }
    writeJson(res, { success: true, buildId: 'fixture-build' });
  });
  t.after(() => server.close());
  const run = (args, expected = identityA) => execFileAsync(process.execPath, [
    cliPath, ...args, '--expected-identity', typeof expected === 'string' ? expected : JSON.stringify(expected),
    '--endpoint', server.url, '--config', config, '--json',
  ], { env: { PATH: process.env.PATH, HOME: root } });
  return { config, component, identityA, expiresAt, state, store, run };
}

function targetedError(code) {
  return error => {
    const lines = parseStderrJsonLines(error.stderr);
    assert.equal(lines.at(-1).diagnostic.code, code);
    assert.doesNotMatch(error.stdout + error.stderr, /fixture-(A|B|device)\b/u);
    return true;
  };
}

test('targeted login reuses its existing personal grant and the upload sends exactly one matching archive', async t => {
  const f = await targetedFixture(t, { changeConfig: true });
  await f.store('A');
  const before = await readFile(f.config, 'utf8');
  const login = JSON.parse((await f.run(['login'])).stdout);
  assert.equal(login.reused, true);
  assert.equal(login.credential.expiresAt, f.expiresAt);
  assert.deepEqual(login.accountIdentity, f.identityA);
  assert.equal(await readFile(f.config, 'utf8'), before);
  const result = JSON.parse((await f.run(['upload', f.component])).stdout);
  assert.equal(result.jobId, 'fixture-build');
  assert.equal(f.state.starts.length, 0);
  assert.equal(f.state.uploads.length, 1);
  assert.equal(f.state.uploads[0].authorization, 'Bearer fixture-A');
  assert.deepEqual(JSON.parse(f.state.uploads[0].expected), f.identityA);
  assert.ok(f.state.uploads[0].bytes > 0);
  assert.equal(result.auth.tokenId, 'session-A');
});

test('targeted login and upload reject the other valid account in the same project before any ZIP transfer', async t => {
  const f = await targetedFixture(t);
  await f.store('B');
  const before = await readFile(f.config, 'utf8');
  for (const args of [['login'], ['login', '--token', 'fixture-B'], ['upload', f.component]]) {
    await assert.rejects(() => f.run(args), targetedError('cli.auth.account_mismatch'));
  }
  assert.equal(await readFile(f.config, 'utf8'), before);
  assert.equal(f.state.starts.length, 0);
  assert.equal(f.state.uploads.length, 0);
  assert.ok(!f.state.calls.includes('/components/standard'));
});

test('targeted operations stop on old platforms, another platform or malformed identity without sending credentials', async t => {
  const f = await targetedFixture(t, { unsupported: true });
  await f.store('A');
  for (const args of [['login'], ['upload', f.component]]) {
    await assert.rejects(() => f.run(args), targetedError('cli.auth.identity_binding_unsupported'));
  }
  f.state.unsupported = false;
  await assert.rejects(() => f.run(['upload', f.component], fixtureIdentity('A', 'other')), targetedError('cli.auth.platform_mismatch'));
  f.state.uploadHeader = 'different-header';
  await assert.rejects(() => f.run(['upload', f.component]), targetedError('cli.auth.identity_binding_unsupported'));
  delete f.state.uploadHeader;
  f.state.credentialIdentityField = 'different-field';
  await assert.rejects(() => f.run(['login']), targetedError('cli.auth.identity_binding_unsupported'));
  await assert.rejects(() => f.run(['login'], {}), targetedError('cli.auth.identity_invalid'));
  await assert.rejects(() => f.run(['login'], ''), targetedError('cli.auth.identity_invalid'));
  assert.deepEqual(f.state.calls, Array(5).fill('/cli/discovery'));
});

test('new device login carries the intended account and verifies the issued credential before saving it', async t => {
  const f = await targetedFixture(t, { approved: 'B' });
  await assert.rejects(() => f.run(['login']), targetedError('cli.auth.account_mismatch'));
  await assert.rejects(() => stat(f.config), { code: 'ENOENT' });
  f.state.approved = 'A';
  const result = JSON.parse((await f.run(['login'])).stdout);
  assert.deepEqual(result.accountIdentity, f.identityA);
  assert.equal(JSON.parse(await readFile(f.config, 'utf8')).credential.tokenId, 'session-A');
  assert.equal(f.state.starts.length, 2);
  for (const start of f.state.starts) assert.deepEqual(start.expectedIdentity, f.identityA);
  assert.equal(f.state.polls, 2);
});

test('targeted upload checks scope and retains a definitive server rejection without resubmission', async t => {
  const f = await targetedFixture(t, { scopes: ['component.status.read'] });
  await f.store('A');
  await assert.rejects(() => f.run(['upload', f.component]), targetedError('cli.auth.scope_missing'));
  assert.equal(f.state.uploads.length, 0);
  f.state.scopes.push('component.upload');
  f.state.rejectUpload = true;
  await assert.rejects(() => f.run(['upload', f.component]), targetedError('cli.auth.account_mismatch'));
  assert.equal(f.state.uploads.length, 1);
});

test('an upload keeps the selected credential and its receipt when another process changes the config', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'promptframe-upload-account-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const config = path.join(root, 'config.json');
  const component = path.join(root, 'component');
  await writeFixtureComponent(component);
  const headers = [];
  const select = (id) => writeFile(config, JSON.stringify({
    endpoint: server.url,
    credential: {endpoint: server.url, tokenSecret: 'fixture-'+id, tokenId: id, tokenKind: 'human'},
  }));
  const server = await createServer(async (req, res) => {
    headers.push([req.url, req.headers.authorization]);
    assert.equal(req.headers['x-promptframe-client-observation'], undefined);
    if (req.url === '/cli/auth/whoami') {
      res.statusCode = 404;
      return writeJson(res, {success:false});
    }
    if (req.url === '/components/standard') {
      await select('b');
      return writeJson(res, {success: true, sourceHash: COMPONENT_STANDARD_SOURCE_HASH});
    }
    assert.equal(req.url, '/components/marketplace/upload');
    assert.ok((await readRequestBody(req)).length > 0);
    writeJson(res, {success: true, buildId: 'original', status: 'queued'});
  });
  t.after(() => server.close());
  await select('a');
  const {stdout} = await execFileAsync(process.execPath,
    [cliPath, 'upload', component, '--endpoint', server.url, '--config', config, '--json'],
    {env: {PATH: process.env.PATH, HOME: root}});
  assert.deepEqual(headers, [
    ['/cli/auth/whoami', 'Bearer fixture-a'],
    ['/components/standard', 'Bearer fixture-a'],
    ['/components/marketplace/upload', 'Bearer fixture-a'],
  ]);
  assert.equal(JSON.parse(stdout).auth.tokenId, 'a');
  assert.equal(JSON.parse(await readFile(config, 'utf8')).credential.tokenId, 'b');
});

test('upload auto-detects a workspace root and uploads configured components', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-workspace-root-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    calls.push({ method: req.method, url: req.url, headers: req.headers, body });
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      const componentId = req.headers['x-promptframe-source-workspace-component-id'];
      writeJson(res, {
        success: true,
        buildId: componentId === '@demo/alpha-motion' ? 'build-alpha' : 'build-beta',
        status: 'queued',
      });
      return;
    }
    res.statusCode = 404;
    writeJson(res, { success: false, error: `unexpected ${req.method} ${req.url}` });
  });
  try {
    await writeWorkspaceFixtureComponent(path.join(dir, 'components/alpha-motion'), '@demo/alpha-motion');
    await writeWorkspaceFixtureComponent(path.join(dir, 'components/beta-motion'), '@demo/beta-motion');
    await writeFile(path.join(dir, 'promptframe-workspace.json'), JSON.stringify({
      schemaVersion: 'promptframe-workspace.v0.1.0',
      components: [
        { id: '@demo/alpha-motion', path: 'components/alpha-motion' },
        { id: '@demo/beta-motion', path: 'components/beta-motion' },
      ],
    }, null, 2));

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upload',
      dir,
      '--endpoint',
      server.url,
      '--json',
    ])).stdout);

    const uploadCalls = calls.filter((call) => call.url === '/components/marketplace/upload');
    assert.equal(payload.command, 'upload');
    assert.equal(payload.workspace, true);
    assert.equal(payload.diagnostic.code, 'upload.workspace.completed');
    assert.deepEqual(payload.uploads.map((upload) => upload.jobId), ['build-alpha', 'build-beta']);
    assert.deepEqual(uploadCalls.map((call) => call.headers['x-promptframe-source-workspace-component-id']), [
      '@demo/alpha-motion',
      '@demo/beta-motion',
    ]);
    assert.deepEqual(uploadCalls.map((call) => call.headers['x-promptframe-source-component-path']), [
      'components/alpha-motion',
      'components/beta-motion',
    ]);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload rejects unknown public authoring targets before network transport', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-target-'));
  try {
    const zipPath = path.join(dir, 'component.zip');
    await writeFile(zipPath, 'fake component zip');
    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'upload',
        zipPath,
        '--endpoint',
        'https://promptframe.invalid/api-proxy',
        '--target',
        'raw_esm_direct',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'upload');
        assert.equal(payload.diagnostic.code, 'upload.target.invalid');
        assert.equal(payload.retryable, false);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload blocks stale marketplace authoring packages before network transport', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-freshness-'));
  let calls = 0;
  const server = await createServer(async (_req, res) => {
    calls += 1;
    writeJson(res, { success: false, error: 'upload should not reach network' });
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({
      name: 'fixture-component',
      version: '0.1.0',
      dependencies: {
        '@promptframe/contracts': '^0.1.4',
        '@promptframe/component-kit': '^0.1.5',
        remotion: '^4.0.0',
        react: '^19.0.0',
        zod: '^3.24.0',
      },
      devDependencies: {
        '@promptframe/cli': '^0.1.5',
      },
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'upload',
        componentDir,
        '--endpoint',
        server.url,
        '--target',
        'marketplace_authoring',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const stderrEvents = parseStderrJsonLines(error.stderr);
        assert.deepEqual(stderrEvents.slice(0, -1).map((event) => event.phase), ['package']);
        const payload = stderrEvents.at(-1);
        assert.equal(payload.command, 'upload');
        assert.equal(payload.diagnostic.code, 'component_standard.authoring_package.contracts.min_version');
        assert.equal(payload.retryable, false);
        return true;
      },
    );
    assert.equal(calls, 0);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload blocks stale marketplace authoring packages inside zip before network transport', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-zip-freshness-'));
  let calls = 0;
  const server = await createServer(async (_req, res) => {
    calls += 1;
    writeJson(res, { success: true, buildId: 'should-not-upload', status: 'queued' });
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({
      name: 'fixture-component',
      version: '0.1.0',
      dependencies: {
        '@promptframe/contracts': '^0.1.4',
        '@promptframe/component-kit': '^0.1.5',
        remotion: '^4.0.0',
        react: '^19.0.0',
        zod: '^3.24.0',
      },
      devDependencies: {
        '@promptframe/cli': '^0.1.5',
      },
    }, null, 2));
    const zipPath = path.join(dir, 'component.zip');
    await execFileAsync('node', [
      cliPath,
      'package',
      componentDir,
      '--out',
      zipPath,
    ]);

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'upload',
        zipPath,
        '--endpoint',
        server.url,
        '--target',
        'marketplace_authoring',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const stderrEvents = parseStderrJsonLines(error.stderr);
        assert.deepEqual(stderrEvents.slice(0, -1).map((event) => event.phase), ['archive']);
        const payload = stderrEvents.at(-1);
        assert.equal(payload.command, 'upload');
        assert.equal(payload.diagnostic.code, 'component_standard.authoring_package.contracts.min_version');
        assert.equal(payload.retryable, false);
        return true;
      },
    );
    assert.equal(calls, 0);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload blocks stale remote standard source hash before package upload transport', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-sourcehash-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push(req.url);
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: `sha256:${'9'.repeat(64)}`,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, { success: true, buildId: 'should-not-upload', status: 'queued' });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'upload',
        componentDir,
        '--endpoint',
        server.url,
        '--target',
        'marketplace_authoring',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const stderrEvents = parseStderrJsonLines(error.stderr);
        assert.deepEqual(stderrEvents.slice(0, -1).map((event) => event.phase), ['package', 'standard']);
        const payload = stderrEvents.at(-1);
        assert.equal(payload.command, 'upload');
        assert.equal(payload.diagnostic.code, 'standard.freshness.upload_blocking');
        assert.equal(payload.retryable, false);
        return true;
      },
    );
    assert.deepEqual(calls, ['/components/standard']);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload explains platform-behind standard skew without telling authors to upgrade again', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-platform-behind-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push(req.url);
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: `sha256:${'8'.repeat(64)}`,
        authoringStandardRelease: {
          minPackageVersions: {
            contracts: '0.1.5',
            componentKit: '0.1.6',
            cli: '0.1.6',
            createComponent: '0.1.4',
          },
        },
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, { success: true, buildId: 'should-not-upload', status: 'queued' });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'upload',
        componentDir,
        '--endpoint',
        server.url,
        '--target',
        'marketplace_authoring',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const stderrEvents = parseStderrJsonLines(error.stderr);
        const payload = stderrEvents.at(-1);
        assert.equal(payload.command, 'upload');
        assert.equal(payload.diagnostic.code, 'standard.freshness.platform_behind');
        assert.match(payload.diagnostic.message, /newer than this platform deployment/i);
        assert.doesNotMatch(payload.diagnostic.message, /Run promptframe upgrade/i);
        return true;
      },
    );
    assert.deepEqual(calls, ['/components/standard']);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('same-sourceHash platform floor increase blocks dev check and upload with the promoted cohort command', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-same-hash-floor-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push(req.url);
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
        authoringStandardRelease: {
          releaseId: 'authoring-release-remote-floor',
          releaseDigest: `sha256:${'9'.repeat(64)}`,
          minPackageVersions: nextAuthoringVersions,
          recommendedAuthoringPackages: nextAuthoringVersions,
        },
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    for (const command of ['dev', 'check']) {
      await assert.rejects(
        execFileAsync('node', [
          cliPath,
          command,
          componentDir,
          '--endpoint',
          server.url,
          ...(command === 'dev' ? ['--dry-run'] : []),
          '--json',
        ]),
        (error) => {
          assert.equal(error.code, 1);
          const payload = JSON.parse(error.stderr);
          assert.equal(payload.command, command);
          assert.equal(payload.diagnostic.code, 'standard.freshness.local_below_floor');
          assert.match(payload.diagnostic.message, /below this platform deployment minimum/i);
          assert.ok(payload.diagnostic.message.includes(`@promptframe/cli@${nextAuthoringVersions.cli}`));
          assert.match(payload.diagnostic.message, /promptframe sync \. --apply/);
          return true;
        },
      );
    }

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'upload',
        componentDir,
        '--endpoint',
        server.url,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const events = parseStderrJsonLines(error.stderr);
        const payload = events.at(-1);
        assert.equal(payload.command, 'upload');
        assert.equal(payload.diagnostic.code, 'standard.freshness.local_below_floor');
        return true;
      },
    );

    assert.deepEqual(calls, ['/components/standard', '/components/standard', '/components/standard']);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('same-sourceHash recommended-only update stays non-blocking and is actionable in human output', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-same-hash-recommended-'));
  const server = await createServer(async (req, res) => {
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
        authoringStandardRelease: {
          releaseId: 'authoring-release-remote-recommended',
          releaseDigest: `sha256:${'9'.repeat(64)}`,
          minPackageVersions: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS,
          recommendedAuthoringPackages: nextAuthoringVersions,
        },
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, { success: true, buildId: 'recommended-upload', status: 'queued' });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const packageFile = path.join(componentDir, 'package.json');
    const packageJson = JSON.parse(await readFile(packageFile, 'utf8'));
    packageJson.dependencies['@promptframe/contracts'] = '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts;
    packageJson.dependencies['@promptframe/component-kit'] = '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit;
    packageJson.devDependencies['@promptframe/cli'] = '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli;
    await writeFile(packageFile, JSON.stringify(packageJson));


    const jsonDev = JSON.parse((await execFileAsync('node', [
      cliPath,
      'dev',
      componentDir,
      '--endpoint',
      server.url,
      '--dry-run',
      '--json',
    ])).stdout);
    assert.equal(jsonDev.freshness.status, 'warning');
    assert.equal(jsonDev.freshness.diagnostic.code, 'standard.freshness.recommended_update');
    assert.equal(jsonDev.freshness.localReleaseId, PROMPTFRAME_AUTHORING_STANDARD_RELEASE.releaseId);
    assert.match(jsonDev.freshness.localReleaseDigest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(jsonDev.freshness.currentReleaseId, 'authoring-release-remote-recommended');
    assert.equal(jsonDev.freshness.currentReleaseDigest, `sha256:${'9'.repeat(64)}`);
    assert.deepEqual(jsonDev.freshness.recommendedAuthoringPackages, nextAuthoringVersions);

    const humanDev = await execFileAsync('node', [
      cliPath,
      'dev',
      componentDir,
      '--endpoint',
      server.url,
      '--dry-run',
    ]);
    assert.match(humanDev.stdout, /Freshness: warning/);
    assert.match(humanDev.stdout, /WARNING standard\.freshness\.recommended_update:/);
    assert.ok(humanDev.stdout.includes(`@promptframe/cli@${nextAuthoringVersions.cli}`));

    const humanCheck = await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--endpoint',
      server.url,
    ]);
    assert.match(humanCheck.stdout, /WARNING standard\.freshness\.recommended_update:/);
    assert.match(humanCheck.stdout, /promptframe sync \. --apply/);

    const upload = await execFileAsync('node', [
      cliPath,
      'upload',
      componentDir,
      '--endpoint',
      server.url,
      '--json',
    ]);
    const uploadPayload = JSON.parse(upload.stdout);
    assert.equal(uploadPayload.command, 'upload');
    assert.equal(uploadPayload.jobId, 'recommended-upload');
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('independent package recommendations do not reject a compatible mixed combination', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-independent-versions-'));
  let belowFloor = false;
  const server = await createServer(async (req, res) => {
    assert.equal(req.url, '/components/standard');
    writeJson(res, {success: true, sourceHash: COMPONENT_STANDARD_SOURCE_HASH, authoringStandardRelease: {
      ...PROMPTFRAME_AUTHORING_STANDARD_RELEASE,
      minPackageVersions: belowFloor ? {...PROMPTFRAME_AUTHORING_STANDARD_RELEASE.minPackageVersions, contracts: nextAuthoringVersions.contracts}
        : PROMPTFRAME_AUTHORING_STANDARD_RELEASE.minPackageVersions,
      recommendedAuthoringPackages: {...PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS,
        contracts: '0.1.25', componentKit: nextAuthoringVersions.componentKit},
    }});
  });
  try {
    const componentDir = path.join(dir, 'component'); await writeFixtureComponent(componentDir);
    const response = await execFileAsync('node', [cliPath, 'check', componentDir, '--endpoint', server.url, '--json']);
    const result = JSON.parse(response.stdout);
    assert.equal(result.freshness.diagnostic.code, 'standard.freshness.recommended_update');
    assert.ok(result.freshness.diagnostic.message.includes('@promptframe/contracts@' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts));
    assert.ok(!result.freshness.diagnostic.message.includes('@promptframe/contracts@0.1.25'));
    belowFloor = true;
    const failed = await execFileAsync('node', [cliPath, 'check', componentDir, '--endpoint', server.url, '--json']).catch(error => error);
    assert.equal(failed.code, 1);
    assert.equal(JSON.parse(failed.stderr).diagnostic.code, 'standard.freshness.local_below_floor');
  } finally {await server.close(); await rm(dir, {recursive: true, force: true});}
});

test('project kit minimums use its declared dependency rather than the CLI offline recommendation', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-project-kit-floor-'));
  const server = await createServer(async (req, res) => {
    assert.equal(req.url, '/components/standard');
    writeJson(res, {success: true, sourceHash: COMPONENT_STANDARD_SOURCE_HASH, authoringStandardRelease: {
      ...PROMPTFRAME_AUTHORING_STANDARD_RELEASE,
      minPackageVersions: {...PROMPTFRAME_AUTHORING_STANDARD_RELEASE.minPackageVersions, componentKit: nextAuthoringVersions.componentKit},
      recommendedAuthoringPackages: {...PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS, componentKit: nextAuthoringVersions.componentKit},
    }});
  });
  try {
    const componentDir = path.join(dir, 'component'); await writeFixtureComponent(componentDir);
    const file = path.join(componentDir, 'package.json'), manifest = JSON.parse(await readFile(file, 'utf8'));
    manifest.dependencies['@promptframe/component-kit'] = '^' + nextAuthoringVersions.componentKit;
    await writeFile(file, JSON.stringify(manifest));
    const valid = await execFileAsync('node', [cliPath, 'check', componentDir, '--endpoint', server.url, '--json']);
    assert.equal(JSON.parse(valid.stdout).freshness.status, 'warning');
    manifest.dependencies['@promptframe/component-kit'] = '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit;
    await writeFile(file, JSON.stringify(manifest));
    const rejected = await execFileAsync('node', [cliPath, 'check', componentDir, '--endpoint', server.url, '--json']).catch(error => error);
    assert.equal(rejected.code, 1);
    assert.equal(JSON.parse(rejected.stderr).diagnostic.code, 'component_standard.authoring_package.component_kit.min_version');
  } finally {await server.close(); await rm(dir, {recursive: true, force: true});}
});

test('a newer scaffold is not judged against an older CLI template hash', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-newer-scaffold-'));
  try {
    const componentDir = path.join(dir, 'component'); await writeFixtureComponent(componentDir);
    await mkdir(path.join(componentDir, '.promptframe'), {recursive: true});
    await writeFile(path.join(componentDir, '.promptframe/scaffold.json'), JSON.stringify({
      schemaVersion: 'promptframe.scaffold.v0.1.0', createdByPackage: 'create-promptframe-component',
      createdByVersion: nextAuthoringVersions.createComponent, templateName: 'react-remotion',
      templateDigest: 'sha256:' + 'c'.repeat(64), createdAt: '2026-11-15T00:00:00.000Z',
    }));
    const result = JSON.parse((await execFileAsync('node', [cliPath, 'doctor', componentDir, '--json'])).stdout);
    assert.equal(result.diagnostics.some(item => item.code === 'scaffold.template.stale'), false);
  } finally {await rm(dir, {recursive: true, force: true});}
});

test('candidate promotion stage is non-blocking but never reports stable current', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-candidate-promoting-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push(req.url);
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
        authoringStandardRelease: {
          releaseId: 'authoring-release-2026-11-14.4',
          releaseDigest: `sha256:${'7'.repeat(64)}`,
          minPackageVersions: {
            contracts: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts,
            componentKit: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit,
            cli: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli,
            createComponent: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.createComponent,
          },
          recommendedAuthoringPackages: {
            contracts: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts,
            componentKit: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit,
            cli: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli,
            createComponent: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.createComponent,
          },
        },
        releasePromotion: {
          stage: 'candidate',
          responsibility: 'platform_release_maintainer',
        },
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, { success: true, buildId: 'candidate-upload', status: 'queued' });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const packageFile = path.join(componentDir, 'package.json');
    const packageJson = JSON.parse(await readFile(packageFile, 'utf8'));
    packageJson.dependencies['@promptframe/contracts'] = '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts;
    packageJson.dependencies['@promptframe/component-kit'] = '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit;
    packageJson.devDependencies['@promptframe/cli'] = '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli;
    await writeFile(packageFile, JSON.stringify(packageJson));


    const dev = JSON.parse((await execFileAsync('node', [
      cliPath,
      'dev',
      componentDir,
      '--endpoint',
      server.url,
      '--dry-run',
      '--json',
    ])).stdout);
    assert.equal(dev.freshness.status, 'warning');
    assert.equal(dev.freshness.diagnostic.code, 'standard.release.promoting');
    assert.equal(dev.freshness.currentReleaseStage, 'candidate');
    assert.equal(dev.freshness.promotionResponsibility, 'platform_release_maintainer');
    assert.ok(dev.freshness.diagnostic.message.includes(`contracts=${PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts}`));
    assert.ok(dev.freshness.diagnostic.message.includes(`cli=${PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli}`));
    assert.match(dev.freshness.diagnostic.message, /does not claim stable\/current release completion/);

    const upload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upload',
      componentDir,
      '--endpoint',
      server.url,
      '--json',
    ])).stdout);
    assert.equal(upload.jobId, 'candidate-upload');
    assert.deepEqual(calls, [
      '/components/standard',
      '/components/standard',
      '/components/marketplace/upload',
    ]);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('check reports offline degraded freshness when no platform endpoint is configured', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-check-offline-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    const check = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'project_private_generation',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
        PROMPTFRAME_CONFIG: path.join(dir, 'missing-config.json'),
      },
    })).stdout);
    assert.equal(check.command, 'check');
    assert.equal(check.freshness.status, 'warning');
    assert.equal(check.freshness.diagnostic.code, 'standard.freshness.offline_degraded');
    assert.equal(check.freshness.retryable, true);

    const humanCheck = await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'project_private_generation',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
        PROMPTFRAME_CONFIG: path.join(dir, 'missing-config.json'),
      },
    });
    assert.match(humanCheck.stdout, /Freshness: warning/);
    assert.match(humanCheck.stdout, /WARNING standard\.freshness\.offline_degraded:/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check reports local reusability diagnostics for low-reuse marketplace authoring components', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-check-reuse-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    const check = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'marketplace_authoring',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
        PROMPTFRAME_CONFIG: path.join(dir, 'missing-config.json'),
      },
    })).stdout);

    assert.equal(check.localReusability.contractVersion, 'component-reusability.v0.1.0');
    assert.equal(check.localReusability.uploadTarget, 'marketplace_authoring');
    assert.equal(check.localReusability.recommendation, 'warn');
    assert.ok(check.localReusability.score < 0.55);
    assert.ok(check.localReusability.signals.some((signal) => signal.id === 'propsRichness'));
    assert.equal(check.diagnostics[0].code, 'component_market.reusability.schema_advisory');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check warns marketplace authors when public metadata lacks bilingual coverage', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-metadata-locale-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    const marketplaceCheck = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'marketplace_authoring',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
        PROMPTFRAME_CONFIG: path.join(dir, 'missing-config.json'),
      },
    })).stdout);

    assert.ok(marketplaceCheck.diagnostics.some((item) => (
      item.code === 'component_metadata.locale.bilingual_recommended'
      && item.severity === 'warning'
    )));

    const privateCheck = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'project_private_generation',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
        PROMPTFRAME_CONFIG: path.join(dir, 'missing-config.json'),
      },
    })).stdout);

    assert.equal(privateCheck.diagnostics.some((item) => (
      item.code === 'component_metadata.locale.bilingual_recommended'
    )), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate and check accept author-declared style props without the retired custom-style warning', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-style-props-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/schema.ts'), [
      "import { z } from 'zod';",
      'export const propsSchema = z.object({',
      "  title: z.string().describe('Primary title text shown in the scene.'),",
      "  theme: z.string().describe('Custom visual theme name for the component.').optional(),",
      "  foregroundColor: z.string().describe('Custom foreground color override.').optional(),",
      '  styleIntent: z.object({',
      '    accentColor: z.string().optional(),',
      "  }).describe('Nested style intent object used by the component.').optional(),",
      '});',
      'export type ComponentProps = z.infer<typeof propsSchema>;',
    ].join('\n'));

    const previewFile = path.join(componentDir, 'src/preview-props.json');
    const preview = JSON.parse(await readFile(previewFile, 'utf8'));
    await writeFile(previewFile, JSON.stringify({ ...preview, props: { ...preview.props, title: 'Title' } }));

    const validate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(validate.command, 'validate');
    assert.equal(validate.checkedRuleIds.includes('component.style.unknown_custom_style_prop'),false);
    assert.equal(validate.diagnostics.some(item=>item.code==='component.style.unknown_custom_style_prop'),false);

    const check = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'project_private_generation',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
        PROMPTFRAME_CONFIG: path.join(dir, 'missing-config.json'),
      },
    })).stdout);
    assert.equal(check.diagnostics.some(item=>item.code==='component.style.unknown_custom_style_prop'),false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate and check hard-fail missing layout manifest and fixed root dimensions', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-layout-policy-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    const manifestPath = path.join(componentDir, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    delete manifest.layout;
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'validate',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.success, false);
        assert.equal(payload.command, 'validate');
        assert.equal(payload.diagnostic.code, 'component.layout.manifest_required');
        assert.match(payload.failureReason, /layout capability/i);
        return true;
      },
    );

    manifest.layout = fixtureLayoutCapability();
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';",
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      '  return <AbsoluteFill style={{ width: 440, height: 290 }} />;',
      '}',
    ].join('\n'));

    const checked = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'project_private_generation',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
        PROMPTFRAME_CONFIG: path.join(dir, 'missing-config.json'),
      },
    })).stdout);
    const fixedSize = checked.diagnostics.find((item) => item.code === 'component.layout.root_fixed_size');
    assert.equal(fixedSize.severity, 'warning');
    assert.match(fixedSize.message, /fixed final width\/height/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate ignores fixed local PreviewRoot shell while enforcing component layout policy', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-layout-previewroot-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/PreviewRoot.tsx'), [
      "import { Player } from '@remotion/player';",
      'export function PreviewRoot() {',
      '  return <main style={{ height: "100vh", width: 1280, gap: 24 }}><Player /></main>;',
      '}',
    ].join('\n'));

    const result = await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ]);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.command, 'validate');
    assert.equal(payload.diagnostic.code, 'validate.completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate uses AST layout contexts for SVG coordinates, zero and unitless line height', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-layout-ast-'));
  try {
    await writeFixtureComponent(dir);
    const sourcePath = path.join(dir, 'src/Component.tsx');
    await writeFile(sourcePath, [
      'const geometry = {width:640,height:360,left:24};',
      'export default ()=> <div style={{padding:0,lineHeight:1.2}}><svg viewBox="0 0 640 360"><rect {...geometry}/></svg></div>;',
    ].join('\n'));
    const result = await execFileAsync('node', [cliPath, 'validate', dir, '--json']);
    assert.equal(JSON.parse(result.stdout).diagnostic.code, 'validate.completed');
    await writeFile(sourcePath, 'export default ()=> <div style={{padding:0,gap:64}}/>;');
    const warned = JSON.parse((await execFileAsync('node', [cliPath, 'validate', dir, '--json'])).stdout);
    const pixels = warned.diagnostics.find((item) => item.code === 'component.layout.naked_px_high_risk');
    assert.equal(pixels.severity, 'warning');
    assert.match(pixels.message, /src\/Component\.tsx:1:\d+/);
  } finally { await rm(dir, {recursive:true,force:true}); }
});

test('check blocks stale remote standard source hash when endpoint is configured', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-check-sourcehash-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push(req.url);
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: `sha256:${'8'.repeat(64)}`,
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'check',
        componentDir,
        '--endpoint',
        server.url,
        '--target',
        'marketplace_authoring',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'check');
        assert.equal(payload.diagnostic.code, 'standard.freshness.upload_blocking');
        return true;
      },
    );
    assert.deepEqual(calls, ['/components/standard']);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload accepts marketplace strict target alias before platform transport', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-strict-alias-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    const body = await readRequestBody(req);
    calls.push({ method: req.method, url: req.url, target: req.headers['x-promptframe-upload-target'], body });
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, { success: true, jobId: 'build-strict', status: 'queued' });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const upload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upload',
      componentDir,
      '--endpoint',
      server.url,
      '--target',
      'marketplace',
      '--strict',
      '--json',
    ])).stdout);
    assert.equal(upload.command, 'upload');
    assert.equal(upload.uploadTarget, 'marketplace_authoring');
    assert.equal(upload.jobId, 'build-strict');
    assert.deepEqual(calls.map((call) => call.url), ['/components/standard', '/components/marketplace/upload']);
    assert.equal(calls[1].target, 'marketplace_authoring');
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('directory upload returns local reusability diagnostics with the accepted platform response', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-reuse-'));
  const server = await createServer(async (req, res) => {
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, { success: true, jobId: 'build-reuse', status: 'queued' });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const upload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upload',
      componentDir,
      '--endpoint',
      server.url,
      '--target',
      'marketplace_authoring',
      '--json',
    ])).stdout);

    assert.equal(upload.command, 'upload');
    assert.equal(upload.jobId, 'build-reuse');
    assert.equal(upload.localReusability.recommendation, 'warn');
    assert.equal(upload.diagnostics[0].code, 'component_market.reusability.schema_advisory');
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('after the upload response is lost the printed digest recovers that build with no second upload', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-lost-upload-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const zip = path.join(dir, 'component.zip');
  await writeFile(zip, 'test component source');
  let build;
  const calls = [];
  const server = await createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    calls.push([req.method, pathname]);
    if (pathname === '/components/standard') return writeJson(res, {success: true, sourceVersion: 'component-standard.v0.1.0', sourceHash: COMPONENT_STANDARD_SOURCE_HASH});
    if (req.method === 'POST' && pathname === '/components/marketplace/upload') {
      const form = await new Response(req, {headers: req.headers}).formData();
      const bytes = Buffer.from(await form.get('file').arrayBuffer());
      build = {buildId: 'accepted-once', sourceArchive: {sha256: 'sha256:' + createHash('sha256').update(bytes).digest('hex')}, admission: {uploadTarget: 'project_private_generation'}};
      res.destroy();
      return;
    }
    if (pathname === '/components/marketplace/self/builds') return writeJson(res, {success: true, items: [build], page: {hasNextPage: false}});
    if (pathname === '/components/marketplace/builds/accepted-once') return writeJson(res, {success: true, build});
    res.writeHead(404).end();
  });
  t.after(() => server.close());
  const options = ['--endpoint', server.url, '--json'];
  let sent;
  await assert.rejects(execFileAsync('node', [cliPath, 'upload', zip, ...options]), error => {
    assert.match(error.stderr, /upload\.outcome_unconfirmed/);
    sent = error.stderr.trim().split('\n').filter(line => line.startsWith('{"type":"upload.progress"')).map(line => JSON.parse(line)).find(event => event.phase === 'upload');
    return sent?.sourceSha256 === build.sourceArchive.sha256;
  });
  const result = await execFileAsync('node', [cliPath, 'status', '--source-sha256', sent.sourceSha256, '--target', sent.uploadTarget, ...options]);
  assert.equal(JSON.parse(result.stdout).buildId, build.buildId);
  assert.deepEqual(calls, [
    ['GET', '/components/standard'], ['POST', '/components/marketplace/upload'],
    ['GET', '/components/marketplace/self/builds'], ['GET', '/components/marketplace/builds/accepted-once'],
  ]);
});

test('upload --json redacts public-unsafe platform response fields', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-json-safe-'));
  const server = await createServer(async (req, res) => {
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, {
        success: true,
        buildId: 'build-safe-json',
        status: 'succeeded',
        statusUrl: '/admin/components/builds/build-safe-json',
        providerUsageReceipt: { provider: 'internal' },
        vectorRef: 'minio://private/vector',
        retryKey: 'retry-secret',
        sourceHash: 'sha256:source-secret',
        build: {
          buildId: 'build-safe-json',
          status: 'succeeded',
          statusUrl: '/admin/components/builds/build-safe-json',
          sourceHash: 'sha256:nested-source-secret',
          diagnostics: [{ code: 'component.internal', severity: 'info', message: 'Internal REQ-150 note' }],
        },
        evidence: [{
          evidenceId: 'evidence-secret',
          vectorRef: 'minio://private/evidence-vector',
          providerUsageReceipt: { provider: 'internal' },
        }],
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const zipPath = path.join(dir, 'component.zip');
    await writeFile(zipPath, 'fake component zip');
    const { stdout, stderr } = await execFileAsync('node', [
      cliPath,
      'upload',
      zipPath,
      '--endpoint',
      server.url,
      '--target',
      'project_private_generation',
      '--json',
    ]);
    const payload = JSON.parse(stdout);
    const progressEvents = stderr
      .trim()
      .split(/\n+/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));

    assert.equal(payload.command, 'upload');
    assert.equal(payload.jobId, 'build-safe-json');
    const uploadStep = progressEvents.find(event => event.phase === 'upload');
    assert.equal(uploadStep.sourceSha256, payload.package.sha256);
    assert.equal(uploadStep.uploadTarget, 'project_private_generation');
    assert.deepEqual(progressEvents.map((event) => event.type), [
      'upload.progress',
      'upload.progress',
      'upload.progress',
      'upload.progress',
    ]);
    assert.deepEqual(progressEvents.map((event) => event.phase), [
      'archive',
      'standard',
      'upload',
      'accepted',
    ]);
    assert.match(progressEvents[0].message, /source archive/i);
    assert.match(progressEvents[1].message, /component standard/i);
    assert.match(progressEvents[2].message, /source package/i);
    assert.match(progressEvents[3].message, /accepted/i);
    assert.equal(payload.build.status, 'succeeded');
    assert.equal(payload.evidence, undefined);
    assert.equal(payload.providerUsageReceipt, undefined);
    assert.equal(payload.build.sourceHash, undefined);
    assert.equal(stdout.includes('providerUsageReceipt'), false);
    assert.equal(stdout.includes('vectorRef'), false);
    assert.equal(stdout.includes('retry-secret'), false);
    assert.equal(stdout.includes('REQ-150'), false);
    assert.equal(stdout.includes('sha256:source-secret'), false);
    assert.equal(stdout.includes('evidence-secret'), false);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('upload default output prints status link and next status command', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-upload-human-output-'));
  const server = await createServer(async (req, res) => {
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: COMPONENT_STANDARD_SOURCE_HASH,
      });
      return;
    }
    if (req.url === '/components/marketplace/upload') {
      writeJson(res, {
        success: true,
        buildId: 'build-human',
        status: 'succeeded',
        statusUrl: '/admin/components/builds/build-human',
        requestedVersion: '0.1.0',
        acceptedVersion: '0.1.1',
        versionBumped: true,
        versionBumpReason: 'Existing component version was already used.',
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const zipPath = path.join(dir, 'component.zip');
    const configPath = path.join(dir, 'promptframe-config.json');
    await writeFile(zipPath, 'fake component zip');
    await writeFile(configPath, JSON.stringify({
      endpoint: server.url,
      credential: {
        contractVersion: 'cli-auth.v0.1.0',
        endpoint: server.url,
        tokenId: 'cli_token_upload_human',
        tokenKind: 'human',
        tenantId: 'tenant-a',
        projectId: 'project-a',
        expiresAt: '2099-06-10T00:00:00.000Z',
        tokenSecret: 'pf_upload_secret',
      },
    }, null, 2));
    const { stdout, stderr } = await execFileAsync('node', [
      cliPath,
      'upload',
      zipPath,
      '--endpoint',
      server.url,
      '--target',
      'project_private_generation',
      '--config',
      configPath,
    ]);

    assert.match(stdout, /Upload accepted/);
    assert.match(stdout, /Build: build-human/);
    assert.match(stdout, /Status: succeeded/);
    assert.match(stdout, /Token: human cli_token_upload_human \/ expires 2099-06-10T00:00:00\.000Z \(stored\)/);
    assert.equal(stdout.includes('pf_upload_secret'), false);
    assert.match(stdout, /Version auto-bumped: 0\.1\.0 -> 0\.1\.1/);
    assert.match(stdout, /Existing component version was already used/);
    assert.match(stdout, new RegExp(`Status URL: ${server.url}/admin/components/builds/build-human`));
    assert.match(stdout, new RegExp(`Next: promptframe status build-human --endpoint ${server.url}`));
    assert.match(stderr, /PromptFrame upload progress/);
    assert.match(stderr, /Checking platform component standard/);
    assert.match(stderr, /Uploading source package/);
    assert.match(stderr, /Platform accepted upload/);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('package applies root and nested gitignore rules while retaining public resources and lockfile evidence', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-ignore-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFileTree(componentDir, {
      '.gitignore': '/local-renders/\n*.fixture.ts\n!/keep.fixture.ts\npnpm-lock.yaml\n',
      'local-renders/frame.ts': 'eval("not component source");',
      'src/skip.fixture.ts': 'eval("not component source");',
      'keep.fixture.ts': 'export const retained = true;',
      'src/.gitignore': '!keep.fixture.ts\n',
      'src/keep.fixture.ts': 'export const retained = true;',
      'public/logo.png': 'fixture image',
    });
    const out = path.join(dir, 'component.zip');
    await execFileAsync('node', [cliPath, 'package', componentDir, '--out', out, '--json']);
    const names = zipEntryNames(await readFile(out));
    for (const name of ['manifest.json', 'src/Component.tsx', 'src/schema.ts', 'public/logo.png', 'keep.fixture.ts', 'src/keep.fixture.ts', 'promptframe-lockfile-evidence.json']) assert.equal(names.includes(name), true, name);
    for (const name of ['local-renders/frame.ts', 'src/skip.fixture.ts', 'pnpm-lock.yaml']) assert.equal(names.includes(name), false, name);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('gitignore cannot reinclude a file below an ignored directory or follow a symlinked rules file', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-ignore-boundary-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFileTree(componentDir, { '.gitignore': 'blocked/\n!blocked/keep.ts', 'blocked/keep.ts': 'eval("excluded");' });
    const out = path.join(dir, 'component.zip');
    await execFileAsync('node', [cliPath, 'package', componentDir, '--out', out, '--json']);
    assert.equal(zipEntryNames(await readFile(out)).includes('blocked/keep.ts'), false);
    await rm(path.join(componentDir, '.gitignore'));
    await writeFile(path.join(dir, 'external-ignore'), 'src/');
    await symlink(path.join(dir, 'external-ignore'), path.join(componentDir, '.gitignore'));
    await assert.rejects(execFileAsync('node', [cliPath, 'package', componentDir, '--out', out, '--json']), (error) => {
      assert.equal(JSON.parse(error.stderr).diagnostic.code, 'package.gitignore.invalid');
      return true;
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('package rejects ignored required files and public resources instead of silently shipping an incomplete component', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-ignore-required-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFileTree(componentDir, { 'public/logo.png': 'fixture image' });
    for (const pattern of ['manifest.json', 'src/', 'src/schema.ts', 'public/']) {
      await writeFile(path.join(componentDir, '.gitignore'), `${pattern}\n`);
      await assert.rejects(execFileAsync('node', [cliPath, 'package', componentDir, '--out', path.join(dir, 'component.zip'), '--json']), (error) => {
        assert.equal(JSON.parse(error.stderr).diagnostic.code, 'package.required_file.ignored');
        return true;
      });
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('code the component imports is checked; an author script it never imports is not', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-ignore-safety-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFileTree(componentDir, { '.gitignore': '/local-renders/', 'tools/plan.mjs': 'import fs from "node:fs"; eval("plan"); export default fs;' });
    const pack = () => execFileAsync('node', [cliPath, 'package', componentDir, '--out', path.join(dir, 'component.zip'), '--json']);
    await pack();
    const index = path.join(componentDir, 'src/index.ts');
    const original = await readFile(index, 'utf8');
    for (const line of ["import '../tools/plan.mjs';", "import code from '../tools/plan.mjs?raw'; void code;"]) {
      await writeFile(index, `${original}\n${line}\n`);
      await assert.rejects(pack(), (error) => {
        assert.match(JSON.parse(error.stderr).diagnostic.code, /eval/, line);
        return true;
      });
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('directory upload uses the same gitignore selection as package', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-ignore-upload-'));
  let uploaded;
  const server = await createServer(async (req, res) => {
    if (req.url === '/components/standard') {
      writeJson(res, { success: true, sourceHash: COMPONENT_STANDARD_SOURCE_HASH, authoringStandardRelease: PROMPTFRAME_AUTHORING_STANDARD_RELEASE });
    } else if (req.url === '/components/marketplace/upload') {
      uploaded = await readRequestBody(req);
      writeJson(res, { success: true, buildId: 'fixture-build', status: 'queued' });
    } else writeJson(res, { success: false }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFileTree(componentDir, { '.gitignore': '/local-renders/', 'local-renders/test.ts': 'eval("local test only");', 'public/logo.png': 'fixture image' });
    const out = path.join(dir, 'component.zip');
    await execFileAsync('node', [cliPath, 'package', componentDir, '--out', out, '--json']);
    const response = JSON.parse((await execFileAsync('node', [cliPath, 'upload', componentDir, '--target', 'project_private_generation', '--endpoint', server.url, '--json'])).stdout);
    assert.equal(response.success, true);
    assert.deepEqual(zipEntryNames(uploaded), zipEntryNames(await readFile(out)));
    assert.equal(zipEntryNames(uploaded).includes('local-renders/test.ts'), false);
  } finally { await server.close(); await rm(dir, { recursive: true, force: true }); }
});

test('package validates a component folder and writes a platform zip artifact', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-package-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const out = path.join(dir, 'component.zip');
    const { stdout } = await execFileAsync('node', [
      cliPath,
      'package',
      componentDir,
      '--out',
      out,
    ]);
    const payload = JSON.parse(stdout);
    assert.equal(payload.command, 'package');
    assert.equal(payload.diagnostic.code, 'package.completed');
    assert.equal(payload.out, out);
    assert.match(payload.sha256, /^sha256:[a-f0-9]{64}$/);
    const zip = await readFile(out);
    assert.equal(zip.readUInt32LE(0), 0x04034b50);
    assert.match(zip.toString('latin1'), /manifest\.json/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate check and package report accepted public resources deterministically', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-public-resources-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await mkdir(path.join(componentDir, 'public/assets'), { recursive: true });
    await writeFile(path.join(componentDir, 'public/data.json'), JSON.stringify({ label: 'Demo' }));
    await writeFile(path.join(componentDir, 'public/assets/logo.png'), 'fake png bytes');

    const validate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(validate.publicResources.status, 'accepted');
    assert.equal(validate.publicResources.total, 2);
    assert.deepEqual(validate.publicResources.entries.map((entry) => entry.publicPath), [
      '/assets/logo.png',
      '/data.json',
    ]);
    assert.ok(validate.diagnostics.some((item) => item.code === 'component_resources.public.accepted'));

    const check = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'project_private_generation',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
        PROMPTFRAME_CONFIG: path.join(dir, 'missing-config.json'),
      },
    })).stdout);
    assert.equal(check.publicResources.contractVersion, 'component-public-resources.v0.1.0');
    assert.equal(check.publicResources.total, 2);

    const out = path.join(dir, 'component.zip');
    const packaged = JSON.parse((await execFileAsync('node', [
      cliPath,
      'package',
      componentDir,
      '--out',
      out,
    ])).stdout);
    assert.equal(packaged.publicResources.status, 'accepted');
    assert.equal(packaged.publicResources.entries[0].sourcePath, 'public/assets/logo.png');
    const names = zipEntryNames(await readFile(out));
    assert.equal(names.includes('public/assets/logo.png'), true);
    assert.equal(names.includes('public/data.json'), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate rejects unsafe SVG public resources before upload', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-public-resource-svg-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await mkdir(path.join(componentDir, 'public'), { recursive: true });
    await writeFile(path.join(componentDir, 'public/unsafe.svg'), '<svg><script>alert(1)</script></svg>');

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'validate',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(error.stderr, /component_resources\.public\.svg_rejected/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('package excludes local preview cases from .promptframe while keeping canonical preview props', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-package-local-previews-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await mkdir(path.join(componentDir, '.promptframe/local-previews'), { recursive: true });
    await writeFile(
      path.join(componentDir, '.promptframe/local-previews/wide.json'),
      JSON.stringify({ marker: 'LOCAL_PREVIEW_SHOULD_NOT_SHIP' }),
    );
    const out = path.join(dir, 'component.zip');
    await execFileAsync('node', [
      cliPath,
      'package',
      componentDir,
      '--out',
      out,
    ]);
    const zipText = (await readFile(out)).toString('latin1');
    assert.match(zipText, /src\/preview-props\.json/);
    assert.doesNotMatch(zipText, /\.promptframe\/local-previews/);
    assert.doesNotMatch(zipText, /LOCAL_PREVIEW_SHOULD_NOT_SHIP/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('package excludes raw package manager lockfiles but includes sanitized lockfile evidence', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-package-lockfiles-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'package-lock.json'), JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': {
          name: 'fixture-component',
          dependencies: {
            '@promptframe/contracts': '^0.1.5',
          },
        },
        'node_modules/@promptframe/contracts': {
          resolved: 'https://registry.npmjs.org/@promptframe/contracts/-/contracts-0.1.6.tgz',
        },
      },
    }, null, 2));
    await writeFile(path.join(componentDir, 'pnpm-lock.yaml'), [
      'lockfileVersion: "9.0"',
      'packages:',
      '  remotion@4.0.0:',
      '    resolution: {integrity: sha512-demo}',
    ].join('\n'));

    const validate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(validate.command, 'validate');
    assert.equal(validate.diagnostic.code, 'validate.completed');

    const out = path.join(dir, 'component.zip');
    await execFileAsync('node', [
      cliPath,
      'package',
      componentDir,
      '--out',
      out,
    ]);
    const zip = await readFile(out);
    const zipText = zip.toString('latin1');
    const names = zipEntryNames(zip);
    assert.equal(names.includes('package-lock.json'), false);
    assert.equal(names.includes('pnpm-lock.yaml'), false);
    assert.equal(names.includes('promptframe-lockfile-evidence.json'), true);
    assert.match(zipText, /"schemaVersion":"promptframe\.lockfile-evidence\.v0\.1\.0"/);
    assert.match(zipText, /"fileName":"package-lock\.json"/);
    assert.match(zipText, /"fileName":"pnpm-lock\.yaml"/);
    assert.match(zipText, /"sha256":"sha256:[a-f0-9]{64}"/);
    assert.doesNotMatch(zipText, /registry\.npmjs\.org/);
    assert.doesNotMatch(zipText, /resolution: \{integrity:/);
    assert.doesNotMatch(zipText, /lockfileVersion: "9\.0"/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('package accepts pnpm workspace root lockfile evidence without component symlink', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-package-workspace-lockfile-'));
  try {
    const componentDir = path.join(dir, 'components/fixture-component');
    await writeFixtureComponent(componentDir);
    await rm(path.join(componentDir, 'pnpm-lock.yaml'), { force: true });
    await writeFile(path.join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - "components/*"\n');
    const pkg = JSON.parse(await readFile(path.join(componentDir, 'package.json'), 'utf8'));
    const importer = {};
    for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) if (pkg[group]) {
      importer[group] = Object.fromEntries(Object.entries(pkg[group]).map(([name, specifier]) => [name, {specifier, version: specifier.replace(/^[~^]/, '')}]));
    }
    await writeFile(path.join(dir, 'pnpm-lock.yaml'), JSON.stringify({lockfileVersion: '9.0',
      importers: {'components/fixture-component': importer}, packages: {'remotion@4.0.0': {resolution: {integrity: 'sha512-workspace-demo'}}}}));

    const validate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(validate.command, 'validate');
    assert.equal(validate.diagnostic.code, 'validate.completed');

    const out = path.join(dir, 'component.zip');
    await execFileAsync('node', [
      cliPath,
      'package',
      componentDir,
      '--out',
      out,
    ]);
    const zip = await readFile(out);
    const zipText = zip.toString('latin1');
    const names = zipEntryNames(zip);
    assert.equal(names.includes('pnpm-lock.yaml'), false);
    assert.equal(names.includes('promptframe-lockfile-evidence.json'), true);
    assert.match(zipText, /"fileName":"pnpm-lock\.yaml"/);
    assert.match(zipText, /"source":"workspace_root"/);
    assert.match(zipText, /"relativePath":"\.\.\/\.\.\/pnpm-lock\.yaml"/);
    assert.doesNotMatch(zipText, /workspace-demo/);
    assert.doesNotMatch(zipText, /lockfileVersion: "9\.0"/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate blocks install scripts before package or upload transport', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-dependency-install-script-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({
      name: 'fixture-component',
      version: '0.1.0',
      scripts: {
        postinstall: 'node scripts/install.js',
      },
      dependencies: {
        react: '^19.1.0',
        '@promptframe/contracts': '^0.1.8',
        '@promptframe/component-kit': '^0.1.7',
      },
      devDependencies: {
        '@promptframe/cli': '^0.1.23',
      },
    }, null, 2));
    await writeFile(path.join(componentDir, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\n');

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'validate',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'validate');
        assert.equal(payload.diagnostic.code, 'dependency.install.script_forbidden');
        assert.equal(payload.retryable, false);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check reports dependency quarantine without marking it public searchable', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-dependency-quarantine-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({
      name: 'fixture-component',
      version: '0.1.0',
      dependencies: {
        react: '^19.1.0',
        remotion: '^4.0.0',
        '@unknown/visual-engine': '1.2.3',
        '@promptframe/contracts': '^0.1.33',
        '@promptframe/component-kit': '^0.1.25',
      },
      devDependencies: {
        '@promptframe/cli': '^0.1.64',
      },
    }, null, 2));
    await writeFile(path.join(componentDir, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\n');

    const payload = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
      },
    })).stdout);

    assert.equal(payload.command, 'check');
    assert.equal(payload.dependencyPolicy.status, 'manual_review');
    assert.equal(payload.dependencyPolicy.quarantine, true);
    assert.equal(payload.dependencyPolicy.publicSearchableAllowed, false);
    assert.ok(payload.diagnostics.some((item) => item.code === 'dependency.catalog.unknown_dependency'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate ignores pure dev catalog entries but rejects runtime imports from dev-only packages', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-runtime-deps-'));
  try {
    await writeFixtureComponent(dir);
    const packagePath = path.join(dir,'package.json'), pkg = JSON.parse(await readFile(packagePath,'utf8'));
    pkg.devDependencies.vite = '^7.0.0'; pkg.devDependencies['unknown-test-tool'] = '1.0.0';
    await writeFile(packagePath,JSON.stringify(pkg));
    const result = await execFileAsync('node',[cliPath,'validate',dir,'--json']);
    assert.equal(JSON.parse(result.stdout).diagnostic.code,'validate.completed');
    await writeFile(path.join(dir,'src/Component.tsx'),'import tool from "unknown-test-tool";export default ()=> <div>{tool}</div>;');
    await assert.rejects(execFileAsync('node',[cliPath,'validate',dir,'--json']), error => {
      assert.equal(JSON.parse(error.stderr).diagnostic.code,'dependency.runtime.dev_only_import');return true;
    });
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('preview selects declared maximum and caps long designs without modifying source props', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(),'promptframe-cli-duration-'));
  try {
    await writeFixtureComponent(dir);
    const manifestPath=path.join(dir,'manifest.json'), manifest=JSON.parse(await readFile(manifestPath,'utf8'));
    manifest.designedDurationRange={min:30,max:1200};await writeFile(manifestPath,JSON.stringify(manifest));
    const before=await readFile(path.join(dir,'src/preview-props.json'),'utf8');
    const result=await execFileAsync('node',[cliPath,'preview',dir,'--json']);
    assert.equal(JSON.parse(result.stdout).preview.durationFrames,900);
    assert.equal(await readFile(path.join(dir,'src/preview-props.json'),'utf8'),before);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('preview exposes a local Remotion preview envelope without a platform endpoint', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-preview-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    const { stdout } = await execFileAsync('node', [
      cliPath,
      'preview',
      componentDir,
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
      },
    });
    const payload = JSON.parse(stdout);

    assert.equal(payload.command, 'preview');
    assert.equal(payload.dir, componentDir);
    assert.equal(payload.diagnostic.code, 'preview.ready');
    assert.equal(payload.renderingSystem, 'remotion');
    assert.equal(payload.preview.durationFrames, 120);
    assert.equal(payload.preview.fps, 30);
    assert.equal(payload.preview.width, 1280);
    assert.equal(payload.preview.height, 720);
    assert.deepEqual(payload.preview.props, {});
    assert.deepEqual(payload.localDevCommand, ['npm', 'run', 'dev']);
    assert.equal(payload.previewSource, 'src/preview-props.json');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('preview writes a local preview report for canonical and saved cases', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-preview-report-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await mkdir(path.join(componentDir, '.promptframe/local-previews'), { recursive: true });
    await writeFile(path.join(componentDir, '.promptframe/local-previews/square.json'), JSON.stringify({
      name: 'Square stress',
      durationFrames: 60,
      fps: 30,
      width: 720,
      height: 720,
      props: { title: 'Saved local case' },
    }, null, 2));

    const { stdout } = await execFileAsync('node', [
      cliPath,
      'preview',
      componentDir,
      '--write-local-report',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
      },
    });
    const payload = JSON.parse(stdout);
    const reportPath = path.join(componentDir, '.promptframe/local-previews/preview-report.json');
    const report = JSON.parse(await readFile(reportPath, 'utf8'));

    assert.equal(payload.command, 'preview');
    assert.equal(payload.localPreviewReport.path, reportPath);
    assert.equal(payload.localPreviewReport.caseCount, 2);
    assert.equal(payload.localPreviewReport.diagnostic.code, 'preview.local_report.written');
    assert.equal(report.reportVersion, 'promptframe-local-preview-report.v1');
    assert.equal(report.component.id, '@demo/fixture-component');
    assert.deepEqual(report.cases.map((previewCase) => previewCase.source), [
      'src/preview-props.json',
      '.promptframe/local-previews/square.json',
    ]);
    assert.ok(report.cases.every((previewCase) => previewCase.envelopeHash.startsWith('sha256:')));
    assert.ok(report.cases.every((previewCase) => previewCase.propsHash.startsWith('sha256:')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('dev prepares a real Remotion Player local preview command', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-dev-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await mkdir(path.join(componentDir, 'public/assets'), { recursive: true });
    await writeFile(path.join(componentDir, 'public/assets/logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const { stdout } = await execFileAsync('node', [
      cliPath,
      'dev',
      componentDir,
      '--host',
      '127.0.0.1',
      '--port',
      '5321',
      '--dry-run',
      '--json',
    ], {
      env: {
        ...process.env,
        PROMPTFRAME_API_BASE: '',
        REMOTION_MEDIA_API_BASE: '',
      },
    });
    const payload = JSON.parse(stdout);

    assert.equal(payload.command, 'dev');
    assert.equal(payload.renderingSystem, 'remotion-player');
    assert.equal(payload.previewSource, 'src/preview-props.json');
    assert.equal(payload.devPublicResources.status, 'accepted');
    assert.equal(payload.devPublicResources.reportPath, '.promptframe/dev-public-resources.json');
    assert.equal(payload.devPublicResources.generatedModulePath, 'src/promptframe-dev-public-resources.generated.ts');
    assert.deepEqual(payload.devPublicResources.entries.map((entry) => entry.publicPath), ['/assets/logo.png']);
    assert.equal(payload.devServer.url, 'http://127.0.0.1:5321');
    assert.deepEqual(payload.devServer.command, [
      'npm',
      'run',
      'dev',
      '--',
      '--host',
      '127.0.0.1',
      '--port',
      '5321',
    ]);
    assert.equal(payload.diagnostic.code, 'dev.ready');

    const report = JSON.parse(await readFile(path.join(componentDir, '.promptframe/dev-public-resources.json'), 'utf8'));
    assert.equal(report.status, 'accepted');
    assert.equal(report.entries[0].publicPath, '/assets/logo.png');
    const generated = await readFile(path.join(componentDir, 'src/promptframe-dev-public-resources.generated.ts'), 'utf8');
    assert.match(generated, /promptFrameDevPublicResources/);
    assert.ok(generated.includes('"/assets/logo.png"'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('dev and check warn instead of blocking when the platform standard is behind local authoring', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-platform-behind-dev-'));
  const calls = [];
  const server = await createServer(async (req, res) => {
    calls.push(req.url);
    if (req.url === '/components/standard') {
      writeJson(res, {
        success: true,
        sourceVersion: 'component-standard.v0.1.0',
        sourceHash: `sha256:${'8'.repeat(64)}`,
        authoringStandardRelease: {
          minPackageVersions: {
            contracts: '0.1.5',
            componentKit: '0.1.6',
            cli: '0.1.6',
            createComponent: '0.1.4',
          },
        },
      });
      return;
    }
    writeJson(res, { success: false, error: `unexpected path: ${req.url}` }, 404);
  });
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    const dev = JSON.parse((await execFileAsync('node', [
      cliPath,
      'dev',
      componentDir,
      '--endpoint',
      server.url,
      '--dry-run',
      '--json',
    ])).stdout);
    assert.equal(dev.command, 'dev');
    assert.equal(dev.freshness.status, 'warning');
    assert.equal(dev.freshness.diagnostic.code, 'standard.freshness.platform_behind');
    assert.match(dev.freshness.diagnostic.message, /newer than this platform deployment/i);
    assert.equal(dev.diagnostic.code, 'dev.ready');

    const check = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--endpoint',
      server.url,
      '--target',
      'marketplace_authoring',
      '--json',
    ])).stdout);
    assert.equal(check.command, 'check');
    assert.equal(check.freshness.status, 'warning');
    assert.equal(check.freshness.diagnostic.code, 'standard.freshness.platform_behind');
    assert.match(check.freshness.diagnostic.message, /wait for platform rollout/i);
    assert.equal(check.diagnostic.code, 'check.completed');

    assert.deepEqual(calls, ['/components/standard', '/components/standard']);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('dev and check block missing marketplace authoring package floors', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-freshness-check-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({
      name: 'fixture-component',
      version: '0.1.0',
      dependencies: { remotion: '^4.0.0' },
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'dev',
        componentDir,
        '--target',
        'marketplace_authoring',
        '--dry-run',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'dev');
        assert.equal(payload.diagnostic.code, 'component_standard.authoring_package.contracts.missing');
        return true;
      },
    );

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'check',
        componentDir,
        '--target',
        'marketplace_authoring',
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.command, 'check');
        assert.equal(payload.diagnostic.code, 'component_standard.authoring_package.contracts.missing');
        return true;
      },
    );

    const projectPrivateCheck = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'project_private_generation',
      '--json',
    ])).stdout);
    assert.equal(projectPrivateCheck.command, 'check');
    assert.equal(projectPrivateCheck.freshness.target, 'project_private_generation');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('local standard, doctor, and validate expose stable JSON diagnostics', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-local-json-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    const standard = JSON.parse((await execFileAsync('node', [
      cliPath,
      'standard',
      '--json',
    ])).stdout);
    assert.equal(standard.command, 'standard');
    assert.equal(standard.platform.status, 'offline');
    assert.match(standard.localCliVersion, /^\d+\.\d+\.\d+$/);
    assert.equal(standard.diagnostic.code, 'standard.completed');
    assert.deepEqual(standard.supportedComponentTypes, [
      'scene_template',
      'contained_widget',
      'overlay',
      'transition_effect',
    ]);
    assert.equal(standard.authoringStandardRelease.releaseVersion, 'authoring-standard-release.v0.1.0');
    assert.equal(standard.authoringStandardRelease.releaseId, PROMPTFRAME_AUTHORING_STANDARD_RELEASE.releaseId);
    assert.match(standard.authoringStandardRelease.releaseDigest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(standard.authoringStandardRelease.standardVersion, 'component-standard.v0.1.0');
    assert.match(standard.authoringStandardRelease.standardSourceHash, /^sha256:[a-f0-9]{64}$/);
    assert.deepEqual(standard.recommendedAuthoringPackages, {
      contracts: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts,
      componentKit: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit,
      cli: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli,
      createComponent: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.createComponent,
    });
    assert.deepEqual(
      standard.recommendedAuthoringPackages,
      standard.authoringStandardRelease.recommendedAuthoringPackages,
    );
    assert.deepEqual(standard.authoringStandardRelease.uploadTargets.map((target) => target.target), [
      'marketplace_authoring',
      'project_private_generation',
    ]);
    assert.equal(standard.freshness.status, 'current');
    assert.equal(standard.freshness.target, 'marketplace_authoring');
    assert.equal(standard.freshness.currentStandardSourceHash, standard.authoringStandardRelease.standardSourceHash);
    assert.equal(standard.freshness.currentReleaseId, standard.authoringStandardRelease.releaseId);
    assert.equal(standard.freshness.currentReleaseDigest, standard.authoringStandardRelease.releaseDigest);
    assert.equal(standard.securityEvaluatorMode, 'ast');
    assert.match(standard.securityPolicyDigest, /^component-security-policy-digest\.v0\.1:/);

    const doctor = JSON.parse((await execFileAsync('node', [
      cliPath,
      'doctor',
      '--json',
    ], { cwd: componentDir })).stdout);
    assert.equal(doctor.command, 'doctor');
    assert.equal(doctor.dir, componentDir);
    assert.equal(doctor.diagnostic.code, 'doctor.completed');
    assert.deepEqual(doctor.requiredFiles, [
      'manifest.json',
      'package.json',
      'src/Component.tsx',
      'src/schema.ts',
      'src/index.ts',
      'src/preview-props.json',
    ]);

    const validate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(validate.command, 'validate');
    assert.equal(validate.dir, componentDir);
    assert.equal(validate.diagnostic.code, 'validate.completed');
    assert.equal(validate.manifest.id, '@demo/fixture-component');
    assert.equal(validate.manifest.componentType, 'scene_template');
    assert.equal(validate.securityEvaluatorMode, 'ast');
    assert.equal(validate.securityPolicyDigest, standard.securityPolicyDigest);
    assert.deepEqual(validate.checkedRuleIds, [
      'manifest.identity.version',
      'manifest.component_type.supported',
      'component.layout.manifest_required',
      'component.layout.manifest_invalid',
      'component.layout.root_fixed_size',
      'component.layout.root_viewport_unit',
      'component.layout.naked_px_high_risk',
      'component.layout.naked_px_medium_risk',
      'component.layout.source_parse_unresolved',
      'component.style.global_css_forbidden',
      'component.animation.css_timeline_forbidden',
      'evidence.schema_source_hash_present',
      'runtime.deterministic.remotion',
      'runtime.deterministic.fps_hardcoded_timing',
      'security.forbidden.browser_apis',
      'security.no_raw_remote_url_import',
      'package.no_parent_imports',
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check and upgrade expose freshness and package floor diagnostics', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-check-upgrade-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);

    const check = JSON.parse((await execFileAsync('node', [
      cliPath,
      'check',
      componentDir,
      '--target',
      'project_private_generation',
      '--json',
    ])).stdout);
    assert.equal(check.command, 'check');
    assert.equal(check.diagnostic.code, 'check.completed');
    assert.equal(check.freshness.target, 'project_private_generation');
    assert.equal(check.freshness.status, 'warning');
    assert.equal(check.freshness.diagnostic.code, 'standard.freshness.offline_degraded');
    assert.equal(check.securityEvaluatorMode, 'ast');
    assert.match(check.securityPolicyDigest, /^component-security-policy-digest\.v0\.1:/);
    assert.deepEqual(check.checkedRuleIds, [
      'manifest.identity.version',
      'manifest.component_type.supported',
      'component.layout.manifest_required',
      'component.layout.manifest_invalid',
      'component.layout.root_fixed_size',
      'component.layout.root_viewport_unit',
      'component.layout.naked_px_high_risk',
      'component.layout.naked_px_medium_risk',
      'component.layout.source_parse_unresolved',
      'component.style.global_css_forbidden',
      'component.animation.css_timeline_forbidden',
      'evidence.schema_source_hash_present',
      'runtime.deterministic.remotion',
      'runtime.deterministic.fps_hardcoded_timing',
      'security.forbidden.browser_apis',
      'security.no_raw_remote_url_import',
      'package.no_parent_imports',
    ]);

    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({
      name: 'fixture-component',
      version: '0.1.0',
      dependencies: {
        '@promptframe/contracts': '^0.1.4',
        '@promptframe/component-kit': '^0.1.5',
        remotion: '^4.0.0',
        react: '^19.0.0',
        zod: '^3.24.0',
      },
      devDependencies: {
        '@promptframe/cli': '0.1.5',
      },
    }, null, 2));
    const upgrade = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upgrade',
      componentDir,
      '--dry-run',
      '--json',
    ])).stdout);
    assert.equal(upgrade.command, 'upgrade');
    assert.equal(upgrade.diagnostic.code, 'upgrade.dry_run');
    assert.equal(upgrade.apply, false);
    assert.ok(upgrade.packageChanges.some((change) => (
      change.name === '@promptframe/contracts'
      && change.current === '^0.1.4'
      && change.next === '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts
    )));
    assert.ok(upgrade.packageChanges.some((change) => (
      change.name === '@promptframe/component-kit'
      && change.next === '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit
    )));
    assert.ok(upgrade.packageChanges.some((change) => (
      change.name === '@promptframe/cli'
      && change.next === '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli
    )));

    const applied = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upgrade',
      componentDir,
      '--apply',
      '--json',
    ])).stdout);
    assert.equal(applied.command, 'upgrade');
    assert.equal(applied.diagnostic.code, 'upgrade.applied');
    assert.equal(applied.apply, true);
    assert.ok(applied.packageChanges.some((change) => change.name === '@promptframe/contracts'));
    const appliedPackageJson = JSON.parse(await readFile(path.join(componentDir, 'package.json'), 'utf8'));
    assert.equal(appliedPackageJson.dependencies['@promptframe/contracts'], '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts);
    assert.equal(appliedPackageJson.dependencies['@promptframe/component-kit'], '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit);
    assert.equal(appliedPackageJson.devDependencies['@promptframe/cli'], '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli);

    await writeFile(path.join(componentDir, 'package.json'), JSON.stringify({
      name: 'fixture-component',
      version: '0.1.0',
      dependencies: {
        '@promptframe/contracts': '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.contracts,
        '@promptframe/component-kit': '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.componentKit,
      },
      devDependencies: {
        '@promptframe/cli': '^' + PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.cli,
      },
    }, null, 2));
    const current = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upgrade',
      componentDir,
      '--dry-run',
      '--json',
    ])).stdout);
    assert.deepEqual(current.packageChanges, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('doctor and upgrade --check-latest expose stale scaffold template metadata', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-scaffold-freshness-'));
  try {
    const componentDir = path.join(dir, 'component');
    const currentReactRemotionTemplateDigest = PROMPTFRAME_AUTHORING_STANDARD_RELEASE.scaffoldTemplates.find(row => row.name === 'react-remotion').digest;
    await writeFixtureComponent(componentDir);
    await mkdir(path.join(componentDir, '.promptframe'), { recursive: true });
    await writeFile(path.join(componentDir, '.promptframe/scaffold.json'), `${JSON.stringify({
      schemaVersion: 'promptframe.scaffold.v0.1.0',
      createdByPackage: 'create-promptframe-component',
      createdByVersion: '0.1.0',
      templateName: 'react-remotion',
      templateDigest: `sha256:${'a'.repeat(64)}`,
      createdAt: '2026-07-01T00:00:00.000Z',
    }, null, 2)}\n`);

    const doctor = JSON.parse((await execFileAsync('node', [
      cliPath,
      'doctor',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(doctor.command, 'doctor');
    const doctorDiagnostic = doctor.diagnostics.find((item) => item.code === 'scaffold.template.stale');
    assert.equal(doctorDiagnostic.severity, 'warning');
    assert.equal(doctorDiagnostic.current, '0.1.0');
    assert.equal(doctorDiagnostic.minimum, PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.createComponent);
    assert.equal(doctorDiagnostic.expectedTemplateDigest, currentReactRemotionTemplateDigest);
    assert.match(doctorDiagnostic.repairHint, /local scaffold freshness/);

    const packageBefore = await readFile(path.join(componentDir, 'package.json'), 'utf8');
    const upgrade = JSON.parse((await execFileAsync('node', [
      cliPath,
      'upgrade',
      componentDir,
      '--check-latest',
      '--dry-run',
      '--json',
    ])).stdout);
    assert.equal(upgrade.command, 'upgrade');
    assert.equal(upgrade.apply, false);
    assert.equal(upgrade.checkLatest, true);
    assert.equal(upgrade.checkLatestMode, 'local_scaffold_freshness');
    const upgradeDiagnostic = upgrade.diagnostics.find((item) => item.code === 'scaffold.template.stale');
    assert.equal(upgradeDiagnostic.severity, 'warning');
    assert.equal(upgradeDiagnostic.templateName, 'react-remotion');
    assert.equal(await readFile(path.join(componentDir, 'package.json'), 'utf8'), packageBefore);

    await writeFile(path.join(componentDir, '.promptframe/scaffold.json'), `${JSON.stringify({
      schemaVersion: 'promptframe.scaffold.v0.1.0',
      createdByPackage: 'create-promptframe-component',
      createdByVersion: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.createComponent,
      templateName: 'react-remotion',
      templateDigest: `sha256:${'b'.repeat(64)}`,
      createdAt: '2026-07-01T00:00:00.000Z',
    }, null, 2)}\n`);
    const sameVersionWrongDigest = JSON.parse((await execFileAsync('node', [
      cliPath,
      'doctor',
      componentDir,
      '--json',
    ])).stdout);
    const sameVersionDiagnostic = sameVersionWrongDigest.diagnostics.find((item) => item.code === 'scaffold.template.stale');
    assert.equal(sameVersionDiagnostic.severity, 'warning');
    assert.equal(sameVersionDiagnostic.current, PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.createComponent);
    assert.equal(sameVersionDiagnostic.templateDigest, `sha256:${'b'.repeat(64)}`);
    assert.equal(sameVersionDiagnostic.expectedTemplateDigest, currentReactRemotionTemplateDigest);
    assert.match(sameVersionDiagnostic.message, /templateDigest/i);

    await writeFile(path.join(componentDir, '.promptframe/scaffold.json'), `${JSON.stringify({
      schemaVersion: 'promptframe.scaffold.v0.1.0',
      createdByPackage: 'create-promptframe-component',
      createdByVersion: PROMPTFRAME_ACTIVE_AUTHORING_PACKAGE_VERSIONS.createComponent,
      templateName: 'react-remotion',
      templateDigest: currentReactRemotionTemplateDigest,
      createdAt: '2026-07-01T00:00:00.000Z',
    }, null, 2)}\n`);
    const currentTemplate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'doctor',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(currentTemplate.diagnostics.some((item) => item.code === 'scaffold.template.stale'), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('sync refreshes legacy fat preview shell without overwriting author component files', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-sync-preview-shell-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const componentPath = path.join(componentDir, 'src/Component.tsx');
    const previewRootPath = path.join(componentDir, 'src/PreviewRoot.tsx');
    const originalComponent = await readFile(componentPath, 'utf8');
    await writeFile(previewRootPath, [
      "import { useState } from 'react';",
      'const previewMessages = { en: { preview: "Preview" } };',
      'const previewLocale = navigator.languages?.[0] ?? "en";',
      'function PreviewApp() {',
      '  useState({});',
      '  return previewLocale ? null : null;',
      '}',
    ].join('\n'));

    const dryRun = JSON.parse((await execFileAsync('node', [
      cliPath,
      'sync',
      componentDir,
      '--dry-run',
      '--json',
    ])).stdout);
    assert.equal(dryRun.command, 'sync');
    assert.equal(dryRun.apply, false);
    assert.equal(dryRun.previewShell.status, 'legacy_fat_shell');
    assert.equal(dryRun.files.some((file) => file.path === 'src/PreviewRoot.tsx' && file.action === 'would_update'), true);
    assert.match(dryRun.diagnostic.message, /thin PreviewRoot/);
    assert.match(await readFile(previewRootPath, 'utf8'), /function PreviewApp/);

    const applied = JSON.parse((await execFileAsync('node', [
      cliPath,
      'sync',
      componentDir,
      '--apply',
      '--json',
    ])).stdout);
    assert.equal(applied.command, 'sync');
    assert.equal(applied.apply, true);
    assert.equal(applied.previewShell.status, 'legacy_fat_shell');
    assert.equal(applied.files.some((file) => file.path === 'src/PreviewRoot.tsx' && file.action === 'updated'), true);
    assert.equal(await readFile(componentPath, 'utf8'), originalComponent);

    const previewRoot = await readFile(previewRootPath, 'utf8');
    const generatedResources = await readFile(path.join(componentDir, 'src/promptframe-dev-public-resources.generated.ts'), 'utf8');
    assert.match(previewRoot, /PromptFramePreviewApp/);
    assert.match(previewRoot, /renderStage/);
    assert.doesNotMatch(previewRoot, /navigator\.languages|navigatorLanguages/);
    assert.doesNotMatch(previewRoot, /function PreviewApp/);
    assert.doesNotMatch(previewRoot, /useState/);
    assert.match(generatedResources, /ComponentPublicResourceKind/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('sync still blocks security violations in author component source', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-sync-component-security-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/PreviewRoot.tsx'), [
      'const previewLocale = localStorage.getItem("locale") ?? "en";',
      'export function PreviewRoot() {',
      '  return previewLocale ? null : null;',
      '}',
    ].join('\n'));
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill } from 'remotion';",
      "export function Component() {",
      "  const locale = localStorage.getItem('locale');",
      "  return <AbsoluteFill>{locale}</AbsoluteFill>;",
      "}",
    ].join('\n'));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'sync',
        componentDir,
        '--apply',
        '--json',
      ]),
      (error) => {
        const output = `${error.stdout ?? ''}\n${error.stderr ?? ''}`;
        assert.match(output, /storage\.browser_storage/);
        assert.match(output, /src\/Component\.tsx/);
        assert.doesNotMatch(output, /src\/PreviewRoot\.tsx/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('local JSON failures expose diagnostic failure reasons', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-local-json-failure-'));
  try {
    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'doctor',
        '--json',
      ], { cwd: dir }),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.success, false);
        assert.equal(payload.command, 'doctor');
        assert.equal(payload.diagnostic.code, 'doctor.required_files.missing');
        assert.match(payload.failureReason, /Missing required files/);
        assert.equal(payload.retryable, false);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('doctor requires the public standard component entrypoint file', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-required-files-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await rm(path.join(componentDir, 'src/index.ts'), { force: true });

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'doctor',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.success, false);
        assert.equal(payload.command, 'doctor');
        assert.equal(payload.diagnostic.code, 'doctor.required_files.missing');
        assert.match(payload.failureReason, /src\/index\.ts/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate accepts a preview larger, longer and faster than what is shown', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-preview-policy-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/preview-props.json'), JSON.stringify({
      durationFrames: 1200,
      fps: 60,
      width: 1920,
      height: 1080,
      props: {},
    }));

    await execFileAsync('node', [cliPath, 'validate', componentDir, '--json']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate rejects preview props fields that are not declared in schema.ts', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-preview-schema-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/schema.ts'), [
      "import { z } from 'zod';",
      'export const propsSchema = z.object({',
      "  title: z.string().describe('Primary title text shown in the scene.'),",
      "  background: z.string().describe('Background color for the scene.').optional(),",
      '});',
      'export type ComponentProps = z.infer<typeof propsSchema>;',
    ].join('\n'));
    await writeFile(path.join(componentDir, 'src/preview-props.json'), JSON.stringify({
      durationFrames: 60,
      fps: 30,
      width: 1280,
      height: 720,
      props: {
        title: 'Known title',
        unexpectedMediaUrl: 'https://example.invalid/video.mp4',
      },
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'validate',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.success, false);
        assert.equal(payload.command, 'validate');
        assert.equal(payload.diagnostic.code, 'component_standard.preview_props.unknown_prop');
        assert.match(payload.failureReason, /unexpectedMediaUrl/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate rejects public props without schema descriptions', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-prop-description-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/schema.ts'), [
      "import { z } from 'zod';",
      'export const propsSchema = z.object({',
      "  title: z.string().default('Hero'),",
      "  foreground: z.string().default('#ffffff'),",
      '});',
      'export type ComponentProps = z.infer<typeof propsSchema>;',
    ].join('\n'));
    await writeFile(path.join(componentDir, 'src/preview-props.json'), JSON.stringify({
      durationFrames: 60,
      fps: 30,
      width: 1280,
      height: 720,
      props: {
        title: 'Hero',
        foreground: '#ffffff',
      },
    }, null, 2));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'validate',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.success, false);
        assert.equal(payload.command, 'validate');
        assert.equal(payload.diagnostic.code, 'component_standard.props.description_missing');
        assert.match(payload.failureReason, /title, foreground/);
        assert.match(payload.diagnostic.repairHint ?? '', /describe|parameterDescriptions/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate resolves described named fields through a proven transparent resource wrapper', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-schema-transparent-wrapper-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/schema.ts'), [
      "import { z } from 'zod';",
      'const imageResourceSlot = { kinds: [\'image\'], accept: [\'image/*\'] } as const;',
      'function withImageResourceSlot<T extends z.ZodTypeAny>(schema: T): T {',
      '  const def = (schema as { _def?: Record<string, unknown> })._def;',
      '  if (def) def.promptFrameResource = imageResourceSlot;',
      '  return schema;',
      '}',
      'const heroImageField = withImageResourceSlot(',
      "  z.string().describe('Hero background image path under public/.'),",
      ');',
      'export const propsSchema = z.object({',
      "  heroImage: heroImageField.default('/aurora-hero.svg'),",
      "  title: z.string().describe('Visible title.').default('Aurora'),",
      '});',
      'export type ComponentProps = z.infer<typeof propsSchema>;',
    ].join('\n'));
    await writeFile(path.join(componentDir, 'src/preview-props.json'), JSON.stringify({
      durationFrames: 60,
      fps: 30,
      width: 1280,
      height: 720,
      props: {
        heroImage: '/aurora-hero.svg',
        title: 'Aurora',
      },
    }, null, 2));

    const result = await execFileAsync('node', [cliPath, 'validate', componentDir, '--json']);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.diagnostic.code, 'validate.completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate rejects wrappers with conditional returns or destructive side effects', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-schema-wrapper-attacks-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const wrappers = [
      [
        'function wrapSchema(schema) {',
        '  if (schema) return schema;',
        '}',
      ],
      [
        'function wrapSchema(schema) {',
        '  delete schema._def;',
        '  return schema;',
        '}',
      ],
    ];
    for (const wrapper of wrappers) {
      await writeFile(path.join(componentDir, 'src/schema.ts'), [
        "import { z } from 'zod';",
        ...wrapper,
        'export const propsSchema = z.object({',
        "  title: wrapSchema(z.string().describe('Visible title.')),",
        '});',
        'export type ComponentProps = z.infer<typeof propsSchema>;',
      ].join('\n'));

      await assert.rejects(
        execFileAsync('node', [cliPath, 'validate', componentDir, '--json']),
        (error) => {
          assert.equal(error.code, 1);
          const payload = JSON.parse(error.stderr);
          assert.equal(payload.diagnostic.code, 'component_standard.props.schema_unresolved');
          assert.match(payload.failureReason, /wrapSchema|schema\.wrapper_unresolved|transparent schema wrapper/);
          return true;
        },
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate fails visibly instead of unwrapping an unknown schema helper', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-schema-unknown-wrapper-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/schema.ts'), [
      "import { z } from 'zod';",
      "import { wrapSchema } from 'third-party';",
      'export const propsSchema = z.object({',
      "  title: wrapSchema(z.string().describe('Visible title.')),",
      '});',
      'export type ComponentProps = z.infer<typeof propsSchema>;',
    ].join('\n'));

    await assert.rejects(
      execFileAsync('node', [cliPath, 'validate', componentDir, '--json']),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.diagnostic.code, 'component_standard.props.schema_unresolved');
        assert.match(payload.failureReason, /wrapSchema|schema\.wrapper_unresolved|transparent schema wrapper/);
        assert.match(payload.diagnostic.repairHint ?? '', /Unknown\/dynamic wrappers|not executed|not guessed/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate compares preview props against propsSchema when helper z.object definitions appear first', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-preview-schema-root-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/schema.ts'), [
      "import { z } from 'zod';",
      'const dataPoint = z.object({',
      '  label: z.string(),',
      '  value: z.number(),',
      '});',
      'export const propsSchema = z.object({',
      "  title: z.string().describe('Primary title text shown above the chart.'),",
      "  dataPoints: z.array(dataPoint).describe('Data points rendered by the chart component.'),",
      '});',
      'export type ComponentProps = z.infer<typeof propsSchema>;',
    ].join('\n'));
    await writeFile(path.join(componentDir, 'src/preview-props.json'), JSON.stringify({
      durationFrames: 60,
      fps: 30,
      width: 1280,
      height: 720,
      props: {
        title: 'Known title',
        dataPoints: [
          { label: 'A', value: 1 },
        ],
      },
    }, null, 2));

    const result = await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ]);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.command, 'validate');
    assert.equal(payload.diagnostic.code, 'validate.completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate rejects deterministic source and security policy violations', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-source-policy-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';",
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      '  const value = Math.random();',
      '  return <AbsoluteFill style={{ width: "100%", height: "100%" }}>{value}</AbsoluteFill>;',
      '}',
    ].join('\n'));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'validate',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.success, false);
        assert.equal(payload.command, 'validate');
        assert.equal(payload.diagnostic.code, 'component_standard.source.no_math_random');
        assert.match(payload.failureReason, /Math\.random/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('check and package diagnose author timing calls in locally imported source', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-clock-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    const sourceFile = path.join(componentDir, 'src/Component.tsx');
    const original = await readFile(sourceFile, 'utf8');
    await writeFile(sourceFile, 'import "./clock";\n' + original);
    const helper = path.join(componentDir, 'src/clock.ts');
    for (const [call, code, api] of [
      ['Math.random()', 'no_math_random', /Math\.random/],
      ['globalThis.Date.now()', 'no_date_now', /Date\.now/],
      ['self["performance"].now()', 'no_performance_now', /performance\.now/],
    ]) {
      await writeFile(helper, `// author helper\nexport const start = ${call};\n`);
      for (const command of ['check', 'package']) {
        await assert.rejects(execFileAsync('node', [cliPath, command, componentDir, '--json']), error => {
          const diagnostic = JSON.parse(error.stderr);
          assert.equal(diagnostic.diagnostic.code, 'component_standard.source.' + code);
          assert.match(diagnostic.failureReason, /src\/clock\.ts:2:22/);
          assert.match(diagnostic.failureReason, api);
          return true;
        });
      }
    }
    await writeFile(helper, 'export const performance = {now: () => 3}; export const value = performance.now();\n');
    const {stdout} = await execFileAsync('node', [cliPath, 'check', componentDir, '--json']);
    assert.equal(JSON.parse(stdout).diagnostic.code, 'check.completed');
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

test('validate accepts Remotion Img while still rejecting native img tags', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-img-policy-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, Img, useCurrentFrame, useVideoConfig } from 'remotion';",
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      '  return <AbsoluteFill style={{ width: "100%", height: "100%" }}><Img src="/demo.png" /></AbsoluteFill>;',
      '}',
    ].join('\n'));

    const validate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(validate.command, 'validate');
    assert.equal(validate.diagnostic.code, 'validate.completed');

    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';",
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      '  return <AbsoluteFill style={{ width: "100%", height: "100%" }}><img src="/demo.png" alt="" /></AbsoluteFill>;',
      '}',
    ].join('\n'));

    const warned = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(warned.diagnostics.find((item) => item.code === 'component_standard.source.no_native_img')?.severity, 'warning');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate ignores tool config text when checking deterministic component source', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-source-config-text-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'eslint.config.js'), [
      'export default [{',
      '  rules: {',
      '    "no-restricted-syntax": ["error", { message: "Use remotion random(seed) instead of Math.random()." }],',
      '  },',
      '}];',
    ].join('\n'));

    const validate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(validate.command, 'validate');
    assert.equal(validate.diagnostic.code, 'validate.completed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate rejects deterministic security gate violations', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-security-policy-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';",
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      "  eval('console.log(1)');",
      '  return <AbsoluteFill style={{ width: "100%", height: "100%" }} />;',
      '}',
    ].join('\n'));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'validate',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.success, false);
        assert.equal(payload.command, 'validate');
        assert.equal(payload.diagnostic.code, 'code.eval');
        assert.match(payload.failureReason, /eval/);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate rejects high-risk browser capability policy violations with stable rule IDs', async () => {
  const cases = [
    {
      code: 'browser.broadcast_channel',
      keyword: /BroadcastChannel/i,
      source: "const channel = new BroadcastChannel('promptframe'); channel.close();",
    },
    {
      code: 'browser.webrtc',
      keyword: /WebRTC|RTCPeerConnection/i,
      source: 'const peer = new RTCPeerConnection(); peer.close();',
    },
    {
      code: 'browser.service_worker',
      keyword: /Service Worker|serviceWorker/i,
      source: "void navigator.serviceWorker.register('/sw.js');",
    },
    {
      code: 'browser.window_open',
      keyword: /window\.open|new browsing context/i,
      source: "window.open('https://evil.example', '_blank');",
    },
    {
      code: 'browser.cross_context_message',
      keyword: /postMessage|cross-context/i,
      source: "parent.postMessage({ ok: true }, '*');",
    },
    {
      code: 'browser.dynamic_script',
      keyword: /script/i,
      source: "document.createElement('script');",
    },
    {
      code: 'browser.iframe_escape',
      keyword: /iframe/i,
      source: "document.createElement('iframe');",
    },
    {
      code: 'storage.browser_storage',
      keyword: /storage|cookie/i,
      source: 'void document.cookie;',
    },
  ];

  for (const item of cases) {
    const dir = await mkdtemp(path.join(os.tmpdir(), `promptframe-cli-${item.code.replace(/\W+/g, '-')}-`));
    try {
      const componentDir = path.join(dir, 'component');
      await writeFixtureComponent(componentDir);
      await writeFile(path.join(componentDir, 'src/Component.tsx'), [
        "import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';",
        'export default function Component() {',
        '  useCurrentFrame();',
        '  useVideoConfig();',
        `  ${item.source}`,
        '  return <AbsoluteFill style={{ width: "100%", height: "100%" }} />;',
        '}',
      ].join('\n'));

      await assert.rejects(
        execFileAsync('node', [
          cliPath,
          'validate',
          componentDir,
          '--json',
        ]),
        (error) => {
          assert.equal(error.code, 1);
          const payload = JSON.parse(error.stderr);
          assert.equal(payload.success, false);
          assert.equal(payload.command, 'validate');
          assert.equal(payload.diagnostic.code, item.code);
          assert.match(payload.failureReason, item.keyword);
          return true;
        },
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test('validate states the consequence of render-sensitive browser APIs without failing', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-render-warnings-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, delayRender, useCurrentFrame, useVideoConfig } from 'remotion';",
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      ...[
        'const ctx = new AudioContext(); void ctx;',
        "const img = new Image(); img.src = 'https://exfil.example/pixel';",
        "const audio = new Audio('https://exfil.example/audio.mp3'); void audio;",
        "const worker = new Worker('/worker.js'); worker.terminate();",
        'const fp = navigator.userAgent + window.innerWidth; void fp;',
        "document.body.innerHTML = '<strong>unsafe</strong>';",
        'const handle = delayRender(); void handle;',
        'void Notification.requestPermission();',
        "void navigator.clipboard.writeText('secret');",
        "void navigator.locks.request('promptframe', async () => undefined);",
        "CSS.registerProperty({ name: '--x', syntax: '<number>', inherits: false, initialValue: '0' });",
        'new MutationObserver(() => undefined).observe(document.body, { childList: true });',
        "void fetch(location.href);",
        "void fetch(location.href);",
      ].map((statement) => `  { ${statement} }`),
      '  return <AbsoluteFill style={{ width: "100%", height: "100%" }} />;',
      '}',
    ].join('\n'));

    const { diagnostics } = JSON.parse((await execFileAsync('node', [cliPath, 'validate', componentDir, '--json'])).stdout);
    const warnings = diagnostics.filter((item) => item.severity === 'warning');
    for (const code of [
      'browser.audio_context',
      'browser.image_beacon',
      'browser.audio_beacon',
      'browser.worker_context',
      'browser.fingerprint',
      'dom.dangerous_html',
      'remotion.delay_render',
      'network.raw_fetch',
    ]) {
      assert.equal(warnings.filter((item) => item.code === code).length, 1, code);
    }
    assert.match(warnings.find((item) => item.code === 'network.raw_fetch').message, /no external network.*\(and 1 more\)/);
    assert.ok(!warnings.some((item) => /notification|clipboard|locks|register_property|observer/.test(item.code)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate uses AST-aware security policy for alias browser capability violations', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-security-policy-ast-alias-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';",
      'const BC = BroadcastChannel;',
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      "  const channel = new BC('promptframe');",
      '  channel.close();',
      '  return <AbsoluteFill style={{ width: "100%", height: "100%" }} />;',
      '}',
    ].join('\n'));

    await assert.rejects(
      execFileAsync('node', [
        cliPath,
        'validate',
        componentDir,
        '--json',
      ]),
      (error) => {
        assert.equal(error.code, 1);
        const payload = JSON.parse(error.stderr);
        assert.equal(payload.success, false);
        assert.equal(payload.command, 'validate');
        assert.equal(payload.diagnostic.code, 'browser.broadcast_channel');
        assert.match(payload.failureReason, /BroadcastChannel/i);
        assert.match(payload.failureReason, /ast/i);
        return true;
      },
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate warns about fps hardcoded timing', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-fps-hardcoded-timing-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';",
      'export default function Component() {',
      '  const frame = useCurrentFrame();',
      '  useVideoConfig();',
      '  const opacity = interpolate(frame, [0, 15, 30], [0, 1, 0]);',
      '  const progress = spring({ frame, fps: 30 });',
      '  return <AbsoluteFill style={{ width: "100%", height: "100%", opacity }}>{progress}</AbsoluteFill>;',
      '}',
    ].join('\n'));

    const { diagnostics } = JSON.parse((await execFileAsync('node', [cliPath, 'validate', componentDir, '--json'])).stdout);
    const timing = diagnostics.find((item) => item.code === 'runtime.deterministic.fps_hardcoded_timing');
    assert.equal(timing.severity, 'warning');
    assert.match(timing.repairHint, /Math\.round|interpolate|spring/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('validate does not reject browser capability names in source comments and strings', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-security-policy-ast-false-positive-'));
  try {
    const componentDir = path.join(dir, 'component');
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/Component.tsx'), [
      "import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';",
      '// Do not use BroadcastChannel in marketplace components.',
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      "  const label = 'BroadcastChannel is blocked by PromptFrame policy';",
      '  return <AbsoluteFill style={{ width: "100%", height: "100%" }}>{label}</AbsoluteFill>;',
      '}',
    ].join('\n'));

    const validate = JSON.parse((await execFileAsync('node', [
      cliPath,
      'validate',
      componentDir,
      '--json',
    ])).stdout);
    assert.equal(validate.command, 'validate');
    assert.equal(validate.diagnostic.code, 'validate.completed');
    assert.equal(validate.securityEvaluatorMode, 'ast');
    assert.match(validate.securityPolicyDigest, /^component-security-policy-digest\.v0\.1:/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function createServer(handler) {
  const server = http.createServer((req, res) => {
    handler(req, res).catch((error) => {
      res.statusCode = 500;
      writeJson(res, { success: false, error: error instanceof Error ? error.message : String(error) });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.equal(typeof address, 'object');
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

function writeJson(res, payload) {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(payload));
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function zipEntryNames(zip) {
  const names = [];
  let offset = 0;
  while (offset + 30 <= zip.length) {
    const signature = zip.readUInt32LE(offset);
    if (signature === 0x02014b50 || signature === 0x06054b50) break;
    if (signature !== 0x04034b50) {
      offset += 1;
      continue;
    }
    const compressedSize = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const dataEnd = dataStart + compressedSize;
    names.push(zip.subarray(nameStart, nameStart + nameLength).toString('utf8').replace(/\\/g, '/'));
    offset = dataEnd;
  }
  return names;
}

test('package validates optional showcase frames and merged props before preserving the exact declaration in the ZIP', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-showcase-package-'));
  const componentDir = path.join(dir, 'component');
  try {
    await writeFixtureComponent(componentDir);
    await writeFile(path.join(componentDir, 'src/schema.ts'), "import {z} from 'zod'; export const propsSchema=z.object({count:z.number().int().min(1).max(120).describe('Count duration').default(18)});\n");
    const declaration = JSON.stringify({ presets: [{ id: 'faster', label: 'Faster', propsOverride: { count: 12 }, frames: [0, 8, 17, 18, 24, 59] }] });
    await writeFile(path.join(componentDir, 'src/showcase.json'), declaration);
    const output = path.join(dir, 'component.zip');
    const accepted = await execFileAsync('node', [cliPath, 'package', componentDir, '--out', output, '--json']);
    assert.equal(JSON.parse(accepted.stdout).out, output);
    assert.ok(zipEntryNames(await readFile(output)).includes('src/showcase.json'));
    assert.equal(await readFile(path.join(componentDir, 'src/showcase.json'), 'utf8'), declaration);
    for (const [value, code] of [
      [{ presets: [{ id: 'bad', label: 'Bad', propsOverride: { count: 0 } }] }, 'component.showcase.props_invalid'],
      [{ defaultFrames: [0, 8, 17, 18, 24, 60] }, 'component.showcase.frame_out_of_range'],
    ]) {
      await writeFile(path.join(componentDir, 'src/showcase.json'), JSON.stringify(value));
      await assert.rejects(execFileAsync('node', [cliPath, 'package', componentDir, '--out', path.join(dir, 'rejected.zip'), '--json']), error => String(error.stderr).includes(code));
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('finite schema defaults reach upload preparation from directory and ZIP; invalid values send no HTTP',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'promptframe-static-default-upload-')),component=path.join(dir,'component');
 const calls=[];
 const server=await createServer(async(req,res)=>{
  const bytes=await readRequestBody(req);calls.push({path:req.url,method:req.method,bytes});
  if(req.url==='/cli/auth/whoami')return writeJson(res,{success:true});
  if(req.url==='/components/standard')return writeJson(res,{success:true,sourceVersion:'component-standard.v0.1.0',sourceHash:COMPONENT_STANDARD_SOURCE_HASH});
  if(req.url==='/components/marketplace/upload'){res.statusCode=202;return writeJson(res,{success:true,jobId:'component_build_owned_default',status:'queued'});}
  res.statusCode=404;writeJson(res,{});
 });
 try{
  await writeFixtureComponent(component);
  const schemaFile=path.join(component,'src/schema.ts'),previewFile=path.join(component,'src/preview-props.json');
  const schema="import{z}from'zod';export const propsSchema=z.object({title:z.string().describe('Title'),imageAspect:z.number().min(.2).max(5).default(16 / 9).describe('Image aspect ratio')});";
  await writeFile(schemaFile,schema);const original=JSON.parse(await readFile(previewFile,'utf8'));
  const config=path.join(dir,'config.json');await writeFile(config,JSON.stringify({endpoint:server.url,credential:{endpoint:server.url,tokenSecret:'owned-fixture-token'}}));
  for(const showcase of [false,true]){
   if(showcase)await writeFile(path.join(component,'src/showcase.json'),JSON.stringify({presets:[{id:'wide',label:'Wide',propsOverride:{imageAspect:2}}]}));
   await writeFile(previewFile,JSON.stringify({...original,props:{title:'Owned title'}}));
   const archive=path.join(dir,showcase?'with-showcase.zip':'without-showcase.zip');
   await execFileAsync(process.execPath,[cliPath,'package',component,'--out',archive,'--json']);
   for(const input of [component,archive]){
    const before=calls.length,result=await execFileAsync(process.execPath,[cliPath,'upload',input,'--config',config,'--json','--out',path.join(dir,'directory-upload.zip')]);
    assert.equal(JSON.parse(result.stdout).jobId,'component_build_owned_default');
    const uploads=calls.slice(before).filter(row=>row.path==='/components/marketplace/upload');assert.equal(uploads.length,1);
    if(input===archive)assert(uploads[0].bytes.includes(await readFile(archive)),'the exact selected archive reaches the controlled receiver');
   }
   for(const props of [{title:'Owned',imageAspect:7},{title:'Owned',imageAspect:'wide'},{}]){
    await writeFile(previewFile,JSON.stringify({...original,props}));const count=calls.length;
    await assert.rejects(execFileAsync(process.execPath,[cliPath,'upload',component,'--config',config,'--json']),
     error=>String(error.stderr).includes('src/preview-props.json')&&String(error.stderr).includes('component.showcase.props_invalid'));
    assert.equal(calls.length,count,'invalid default preview stops before authentication or upload HTTP');
   }
   await writeFile(previewFile,JSON.stringify({...original,props:{title:'Owned'}}));
   await writeFile(schemaFile,schema.replace('16 / 9','1 / 0'));const count=calls.length;
   await assert.rejects(execFileAsync(process.execPath,[cliPath,'upload',component,'--config',config,'--json']),
    error=>String(error.stderr).includes('src/schema.ts')&&String(error.stderr).includes('component_standard.props.schema_unresolved'));
   assert.equal(calls.length,count);await writeFile(schemaFile,schema);
  }
 }finally{await server.close();await rm(dir,{recursive:true,force:true});}
});

async function writeFixtureComponent(componentDir) {
  await writeFileTree(componentDir, {
    'package.json': JSON.stringify({
      name: 'fixture-component',
      version: '0.1.0',
      dependencies: {
        '@promptframe/contracts': '^0.1.33',
        '@promptframe/component-kit': '^0.1.25',
        remotion: '^4.0.0',
        react: '^19.0.0',
        zod: '^3.24.0',
      },
      devDependencies: {
        '@promptframe/cli': '^0.1.64',
      },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: "9.0"\n',
    'manifest.json': JSON.stringify({
      schemaVersion: 'component-manifest.v0.1.0',
      standardVersion: 'component-standard.v0.1.0',
      standardSourceHash: `sha256:${'0'.repeat(64)}`,
      id: '@demo/fixture-component',
      name: 'fixture-component',
      displayName: 'Fixture Component',
      version: '0.1.0',
      componentType: 'scene_template',
      author: { id: 'demo', name: 'Demo' },
      description: 'Fixture component used by CLI package tests.',
      tags: ['fixture'],
      designedDurationRange: { min: 30, max: 120 },
      layout: fixtureLayoutCapability(),
      entry: {
        sourcePath: 'src/Component.tsx',
        componentExport: 'default',
        propsSchemaPath: 'src/schema.ts',
        sourceHash: `sha256:${'1'.repeat(64)}`,
        schemaHash: `sha256:${'2'.repeat(64)}`,
      },
      dependencies: {},
      peerDependencies: {},
      assets: {},
      capabilityHints: [],
      reviewStatus: 'draft',
      license: 'MIT',
      createdAt: '2026-05-19T00:00:00.000Z',
    }),
    'src/Component.tsx': [
      "import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';",
      'export default function Component() {',
      '  useCurrentFrame();',
      '  useVideoConfig();',
      '  return <AbsoluteFill style={{ width: "100%", height: "100%" }} />;',
      '}',
    ].join('\n'),
    'src/schema.ts': 'export const schema = {};\n',
    'src/index.ts': 'export { default } from "./Component";\n',
    'src/preview-props.json': JSON.stringify({ durationFrames: 60, fps: 30, width: 1280, height: 720, props: {} }),
  });
}

function fixtureLayoutCapability() {
  return {
    contractVersion: 'layout-capability.v0.1.0',
    layoutMode: 'slot_fill_reflow',
    recommendedSlot: 'full_screen',
    minReadableSize: {
      width: 320,
      height: 180,
    },
    supportedAspectRatios: ['16:9', '9:16', '1:1'],
    layoutAdaptivity: 'responsive',
    overflowPolicy: 'fit',
    safeAreaPolicy: 'recommended',
    confidence: 0.8,
  };
}

async function writeWorkspaceFixtureComponent(componentDir, componentId) {
  await writeFixtureComponent(componentDir);
  const manifestPath = path.join(componentDir, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const slug = componentId.split('/').at(-1);
  manifest.id = componentId;
  manifest.name = slug;
  manifest.displayName = slug.split('-').map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join(' ');
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

async function writeFileTree(root, files) {
  for (const [file, content] of Object.entries(files)) {
    const full = path.join(root, file);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, `${content}\n`);
  }
}


test('logging in again replaces an expired login that never recorded its account', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'promptframe-cli-expired-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const accountIdentity = {contractVersion: 'promptframe-account-identity/v1',
    platformDigest: 'sha256:' + 'a'.repeat(64), accountDigest: 'sha256:' + 'b'.repeat(64)};
  const credential = {contractVersion: 'cli-auth.v0.1.0', tokenKind: 'human', tenantId: 't', projectId: 'p'};
  const server = await createServer(async (req, res) => {
    await readRequestBody(req);
    const fresh = {...credential, endpoint: server.url, tokenId: 'fresh', expiresAt: '2099-01-01T00:00:00Z'};
    if (req.url === '/cli/auth/device/start') return writeJson(res, {contractVersion: 'cli-auth.v0.1.0', deviceCode: 'd',
      userCode: 'PF-1', verificationUri: server.url + '/approve', expiresAt: '2099-01-01T00:00:00Z', intervalSeconds: 1}, 201);
    if (req.url === '/cli/auth/device/poll') return writeJson(res, {contractVersion: 'cli-auth.v0.1.0', status: 'approved',
      credential: {...fresh, tokenSecret: 'fresh-token'}});
    writeJson(res, {...fresh, revoked: false, scopes: [], accountIdentity});
  });
  const home = path.join(dir, '.promptframe'), file = path.join(home, 'component-authoring.json');
  await mkdir(home, {recursive: true, mode: 0o700});
  await writeFile(file, JSON.stringify({endpoint: server.url, tenantId: 't', projectId: 'p', credential: {...credential,
    endpoint: server.url, tokenId: 'old', expiresAt: '2020-01-01T00:00:00Z', tokenSecret: 'old-token'}}), {mode: 0o600});
  const env = {...process.env, HOME: dir, XDG_CONFIG_HOME: path.join(dir, 'config'), PROMPTFRAME_CLI_TOKEN: '',
    PROMPTFRAME_CI_TOKEN: '', PROMPTFRAME_ACCOUNT: ''};
  delete env.PROMPTFRAME_CONFIG;
  try { await execFileAsync(process.execPath, [cliPath, 'login', '--endpoint', server.url, '--json'], {env}); }
  finally { await server.close(); }
  assert.equal(JSON.parse(await readFile(file, 'utf8')).credential.tokenSecret, 'fresh-token');
});

test('JSON device login exposes one actionable progress event before approval and one secret-free terminal payload',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'promptframe-cli-device-progress-'));
 let ready,progressTimer;const seen=new Promise((resolve,reject)=>{ready=resolve;progressTimer=setTimeout(()=>reject(Error('approval_link_not_emitted_before_poll')),3000);});let stderr='',stdout='',progressCount=0,child;
 const server=await createServer(async(req,res)=>{
  await readRequestBody(req);
  if(req.url==='/cli/auth/device/start'){writeJson(res,{contractVersion:'cli-auth.v0.1.0',deviceCode:'private-device-secret',userCode:'PF-ACTION',verificationUri:server.url+'/approve',verificationUriComplete:server.url+'/approve?user_code=PF-ACTION',expiresAt:'2099-01-01T00:00:00Z',intervalSeconds:1},201);return;}
  if(req.url==='/cli/auth/device/poll'){await seen;assert.equal(stdout,'');writeJson(res,{contractVersion:'cli-auth.v0.1.0',status:'approved',credential:{contractVersion:'cli-auth.v0.1.0',endpoint:server.url,tokenId:'device-approved',tokenKind:'human',tenantId:'test-tenant',projectId:'test-project',expiresAt:'2099-01-01T00:00:00Z',tokenSecret:'private-approved-token'}});return;}
  writeJson(res,{error:'unexpected_path'},404);
 });
 try{
  child=spawn(process.execPath,[cliPath,'login','--endpoint',server.url,'--config',path.join(dir,'config.json'),'--json','--timeout-seconds','3'],{env:{...process.env,PROMPTFRAME_CLI_TOKEN:'',PROMPTFRAME_CI_TOKEN:''},stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',part=>{stdout+=part;});let parsed=0;child.stderr.on('data',part=>{stderr+=part;const lines=stderr.split('\n');while(parsed<lines.length-1){const line=lines[parsed++];if(!line)continue;const event=JSON.parse(line);if(event.status==='waiting_for_browser_approval'){progressCount++;assert.equal(event.command,'login');assert.equal(event.userCode,'PF-ACTION');assert.equal(event.verificationUri,server.url+'/approve?user_code=PF-ACTION');assert.equal(stdout,'');clearTimeout(progressTimer);ready();}}});
  const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});assert.deepEqual(exit,{code:0,signal:null});assert.equal(progressCount,1);const terminal=JSON.parse(stdout);assert.equal(terminal.command,'login');assert.equal(terminal.diagnostic.code,'login.completed');assert.doesNotMatch(stdout+stderr,/private-device-secret|private-approved-token/u);assert.equal(JSON.parse(await readFile(path.join(dir,'config.json'),'utf8')).credential.tokenSecret,'private-approved-token');
 }finally{clearTimeout(progressTimer);if(child&&child.exitCode===null&&!child.killed)child.kill('SIGTERM');await server.close();await rm(dir,{recursive:true,force:true});}
});

for(const status of ['expired','denied'])test(`JSON device login keeps ${status} diagnostic after the approval hint`,async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'promptframe-cli-device-negative-'));const code='cli.auth.device_'+status;
 const server=await createServer(async(req,res)=>{await readRequestBody(req);if(req.url==='/cli/auth/device/start'){writeJson(res,{contractVersion:'cli-auth.v0.1.0',deviceCode:'never-print-device-secret',userCode:'PF-NO',verificationUri:server.url+'/approve',expiresAt:'2099-01-01T00:00:00Z',intervalSeconds:1},201);return;}writeJson(res,{contractVersion:'cli-auth.v0.1.0',status,diagnostic:{code,message:'Device approval '+status}});});
 try{await assert.rejects(()=>execFileAsync(process.execPath,[cliPath,'login','--endpoint',server.url,'--config',path.join(dir,'config.json'),'--json'],{env:{...process.env,PROMPTFRAME_CLI_TOKEN:'',PROMPTFRAME_CI_TOKEN:''}}),error=>{const events=parseStderrJsonLines(error.stderr);assert.equal(events.filter(e=>e.status==='waiting_for_browser_approval').length,1);assert.equal(events.at(-1).diagnostic.code,code);assert.equal(error.code,2);assert.equal(error.stdout,'');assert.doesNotMatch(error.stderr,/never-print-device-secret/u);return true;});await assert.rejects(()=>stat(path.join(dir,'config.json')),e=>e.code==='ENOENT');}
 finally{await server.close();await rm(dir,{recursive:true,force:true});}
});

test('standard distinguishes the installed cohort, a compatible platform and an incompatible write contract', async () => {
  const release = structuredClone(PROMPTFRAME_AUTHORING_STANDARD_RELEASE);
  const requests = [];
  const {url, close} = await createServer(async (req,res) => {
    requests.push([req.method,req.url]);
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({sourceHash: COMPONENT_STANDARD_SOURCE_HASH, authoringStandardRelease: release}));
  });
  try {
    const get = async () => JSON.parse((await execFileAsync('node', [cliPath, 'standard', '--json', '--endpoint', url])).stdout);
    release.recommendedAuthoringPackages.cli = nextAuthoringVersions.cli;
    const compatible = await get();
    assert.equal(compatible.platform.status, 'observed');
    assert.equal(compatible.platform.code, 'standard.freshness.recommended_update');
    assert.equal(compatible.platform.uploadBlocking, false);
    assert.equal(compatible.platform.recommendedAuthoringPackages.cli, nextAuthoringVersions.cli);
    release.minPackageVersions.cli = nextAuthoringVersions.cli;
    const blocked = await get();
    assert.equal(blocked.platform.status, 'observed');
    assert.equal(blocked.platform.code, 'standard.freshness.local_below_floor');
    assert.equal(blocked.platform.uploadBlocking, true);
    assert.deepEqual(requests,[['GET','/components/standard'],['GET','/components/standard']]);
  } finally {
    await close();
  }
});
