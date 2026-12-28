import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, stat, rm, symlink, truncate, unlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { captureDevelopmentModule, startDevelopmentWorkspace } from '../dist/development-workspace.js';
import { developmentFixture } from './fixtures/development-component.mjs';
import { isComponentSourcePathIgnored } from '../dist/component-file-selection.js';

const origin = 'https://studio.example';

test('dev selection keeps ignored large output untouched and captures nested negations, new source and raw locks', async () => {
  const root=await mkdtemp(join(tmpdir(),'pf-root-ignore-'));
  try {
    const [module]=await workspace(root,1),directory=join(root,module.path);
    await mkdir(join(directory,'out'));await mkdir(join(directory,'public'));
    const original=Buffer.alloc(17*1024*1024,37),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(directory,'out/still.png'),original);
    await writeFile(join(directory,'.gitignore'),'out/\n*.draft.ts\n.gitignore\n');
    await writeFile(join(directory,'src/.gitignore'),'!keep.draft.ts\n');
    await writeFile(join(directory,'src/skip.draft.ts'),'excluded');
    await writeFile(join(directory,'src/keep.draft.ts'),'export const fresh=1;');
    await writeFile(join(directory,'src/new-untracked.ts'),'export const newlyWritten=1;');
    await writeFile(join(directory,'public/example.png'),Buffer.from('required image bytes'));
    const capture=captureDevelopmentModule(root,module),files=new Map(capture.readFiles().map(file=>[file.path,file.bytes]));
    assert(capture.byteLength<16*1024*1024);assert(!files.has('out/still.png'));assert(!files.has('src/skip.draft.ts'));
    for(const name of ['.gitignore','src/.gitignore','src/keep.draft.ts','src/new-untracked.ts','public/example.png','pnpm-lock.yaml','pnpm-workspace.yaml','promptframe-workspace.captured.json'])assert(files.has(name),name);
    assert.equal(files.get('pnpm-lock.yaml').toString(),'lockfileVersion: "9.0"\n');
    assert.equal(hash(await readFile(join(directory,'out/still.png'))),hash(original));
    assert.equal(isComponentSourcePathIgnored(directory,'out/still.png'),true);
    assert.equal(isComponentSourcePathIgnored(directory,'src/keep.draft.ts'),false);
    assert.equal(isComponentSourcePathIgnored(directory,'.gitignore'),false);
  } finally {await rm(root,{recursive:true,force:true});}
});

test('unignored real excess remains bounded and required inputs or public resources cannot be silently ignored', async () => {
  const root=await mkdtemp(join(tmpdir(),'pf-root-ignore-guards-'));
  try {
    const [module]=await workspace(root,1),directory=join(root,module.path);
    await writeFile(join(directory,'large.bin'),'');await truncate(join(directory,'large.bin'),167*1024*1024);
    assert.throws(()=>captureDevelopmentModule(root,module),error=>{assert.equal(error.message,'development.contents.byte_limit');
      assert.match(error.detail,/at most 166\.0 MB/);assert.match(error.detail,/large\.bin \(167\.0 MB\)/);assert(!error.detail.includes(root));return true;});
    await unlink(join(directory,'large.bin'));await mkdir(join(directory,'public'));
    await writeFile(join(directory,'public/image.png'),'image');await writeFile(join(directory,'pnpm-lock.yaml'),'lockfileVersion: "9.0"\n');
    for(const pattern of ['manifest.json','src/Component.tsx','public/*.png','pnpm-lock.yaml']) {
      await writeFile(join(directory,'.gitignore'),pattern+'\n');
      assert.throws(()=>captureDevelopmentModule(root,module),/package.required_file.ignored/,pattern);
    }
    await unlink(join(directory,'.gitignore'));
    await symlink(join(directory,'pnpm-lock.yaml'),join(directory,'.gitignore'));
    assert.throws(()=>captureDevelopmentModule(root,module),/package.gitignore.invalid/);
  } finally {await rm(root,{recursive:true,force:true});}
});

test('real watcher ignores output writes but publishes source changes and restores their exact revisions', async () => {
  const root=await mkdtemp(join(tmpdir(),'pf-root-ignore-watch-'));let server,observer;const abort=new AbortController();
  try {
    const [module]=await workspace(root,1),directory=join(root,module.path);
    await mkdir(join(directory,'out'));await writeFile(join(directory,'.gitignore'),'out/\n');
    server=await startDevelopmentWorkspace({root,modules:[module],studioOrigin:origin});
    const response=await fetch(server.url+'/__promptframe/events',{signal:abort.signal,headers:{Origin:origin,Authorization:'Bearer '+server.credential}});
    assert.equal(response.status,200);const snapshots=[];
    observer=(async()=>{let text='';try{for await(const bytes of response.body){text+=new TextDecoder().decode(bytes);let boundary;
      while((boundary=text.indexOf('\n\n'))>=0){const event=text.slice(0,boundary);text=text.slice(boundary+2);const data=event.split('\n').find(line=>line.startsWith('data: '));if(data)snapshots.push(JSON.parse(data.slice(6)));}
    }}catch(error){if(!abort.signal.aborted)throw error;}})();
    const wait=async predicate=>{const deadline=performance.now()+20000;while(!predicate()){if(performance.now()>deadline)assert.fail('watcher condition timed out');await new Promise(resolve=>setTimeout(resolve,20));}};
    await wait(()=>snapshots.at(-1)?.modules[0].status==='checked');
    const before=snapshots.at(-1).modules[0],count=snapshots.length;
    await writeFile(join(directory,'out/still.png'),Buffer.alloc(17*1024*1024,37));
    await new Promise(resolve=>setTimeout(resolve,400));
    assert.equal(snapshots.length,count,'ignored output must not enqueue or emit checking');
    const sourcePath=join(directory,'src/Component.tsx'),original=await readFile(sourcePath);
    await writeFile(sourcePath,Buffer.concat([original,Buffer.from('\n// temporary source revision\n')]));
    await wait(()=>snapshots.at(-1)?.modules[0].status==='checked'&&snapshots.at(-1).modules[0].sourceRevision!==before.sourceRevision);
    await writeFile(sourcePath,original);
    await wait(()=>snapshots.at(-1)?.modules[0].status==='checked'&&snapshots.at(-1).modules[0].sourceRevision===before.sourceRevision);
    assert.equal(snapshots.at(-1).modules[0].lastChecked.artifactRevision,before.lastChecked.artifactRevision);
  } finally {abort.abort();await observer;if(server)await server.close();await rm(root,{recursive:true,force:true});}
  await assert.rejects(fetch(server.url+'/__promptframe/registry',{signal:AbortSignal.timeout(2000)}));
});
async function workspace(root, count = 3) {
  const modules = [];
  for (let index = 0; index < count; index++) {
    const module = { id: `@demo/part-${index}`, path: `components/part-${index}` };
    const directory = join(root, module.path); await developmentFixture(directory, `title-${index}`);
    const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')); manifest.id = module.id;
    await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest));
    await unlink(join(directory, 'pnpm-lock.yaml')); modules.push(module);
  }
  await writeFile(join(root, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\n');
  await writeFile(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - components/*\n');
  await writeFile(join(root, 'promptframe-workspace.json'), JSON.stringify({ schemaVersion: 'promptframe-workspace.v0.1.0', components: modules }));
  await writeFile(join(root, 'vite.config.ts'), 'throw new Error("child/root config cannot execute");');
  return modules;
}

async function events(server) {
  const controller = new AbortController();
  const response = await fetch(server.url + '/__promptframe/events', { signal: controller.signal,
    headers: { Origin: origin, Authorization: 'Bearer ' + server.credential } });
  assert.equal(response.status, 200);
  const reader = response.body.getReader(); let text = '';
  return { close: () => controller.abort(), async wait(predicate) {
    const timer = setTimeout(() => controller.abort(new Error('bounded registry observation timed out')), 20_000);
    try {
      while (true) {
        let boundary;
        while ((boundary = text.indexOf('\n\n')) >= 0) {
          const event = text.slice(0, boundary); text = text.slice(boundary + 2);
          const data = event.split('\n').find(line => line.startsWith('data: '));
          if (data) { const value = JSON.parse(data.slice(6)); if (predicate(value)) return value; }
        }
        const next = await reader.read(); assert.equal(next.done, false);
        text += new TextDecoder().decode(next.value);
      }
    } finally { clearTimeout(timer); }
  } };
}

test('one real root Vite serves three independently checked modules, watches shared lock changes and isolates a failing revision', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pf-root-vite-'));
  let server, stream;
  try {
    const modules = await workspace(root);
    server = await startDevelopmentWorkspace({ root, modules, studioOrigin: origin });
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:[1-9][0-9]*$/);
    stream = await events(server);
    const ready = await stream.wait(value => value.modules.length === 3 && value.modules.every(module => module.status === 'checked'));
    const headers = { Origin: origin, Authorization: 'Bearer ' + server.credential };
    for (const module of ready.modules) {
      const response = await fetch(`${server.url}/__promptframe/modules/${encodeURIComponent(module.moduleId)}/bundle/${module.lastChecked.artifactRevision.slice(7)}`, { headers });
      assert.equal(response.status, 200);
      const bundle = await response.json();
      assert.equal(bundle.sourceRevision, module.sourceRevision);
      assert.equal(bundle.artifactRevision, module.lastChecked.artifactRevision);
      assert.equal(bundle.connectionId, server.connectionId);
      assert.ok(bundle.files.some(file => file.path === 'component.mjs'));
      assert.ok(bundle.files.every(file => !Buffer.from(file.base64, 'base64').includes(server.credential)));
    }
    // The real root lock is in each module's capture, including when a final
    // watcher notification was delayed. No install/lock-integrity is inferred.
    await writeFile(join(root, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\nsettings: {}\n');
    const expected = new Map(modules.map(module => [module.id, captureDevelopmentModule(root, module).revision]));
    const changed = await stream.wait(value => value.modules.every(module => module.status === 'checked' && module.sourceRevision === expected.get(module.moduleId)));
    assert.ok(changed.modules.every((module, index) => module.sourceRevision !== ready.modules[index].sourceRevision));
    const chart = modules[2], file = join(root, chart.path, 'src/Component.tsx');
    await writeFile(file, await readFile(file, 'utf8') + '\nlocalStorage.getItem("private");');
    const failed = await stream.wait(value => value.modules[2].status === 'failed');
    assert.equal(failed.modules[2].diagnostic, 'storage.browser_storage');
    assert.equal(failed.modules[0].status, 'checked');
    assert.equal(failed.modules[1].status, 'checked');
    assert.notEqual(failed.modules[2].sourceRevision, failed.modules[2].lastChecked.sourceRevision);
    const oldChart = failed.modules[2].lastChecked;
    assert.equal((await fetch(`${server.url}/__promptframe/modules/${encodeURIComponent(chart.id)}/bundle/${oldChart.artifactRevision.slice(7)}`, { headers })).status, 409);
  } finally {
    stream?.close(); if (server) await server.close(); await rm(root, { recursive: true, force: true });
  }
  await assert.rejects(fetch(server.url + '/__promptframe/registry', { signal: AbortSignal.timeout(2000) }));
});

test('the actual HTTP surface requires exact Host, Origin and credential; no raw Vite paths, redirects, writes or wildcard CORS', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pf-root-connection-'));
  let server;
  try {
    const modules = await workspace(root, 1);
    server = await startDevelopmentWorkspace({ root, modules, studioOrigin: origin });
    const headers = { Origin: origin, Authorization: 'Bearer ' + server.credential };
    const read = (path, init = {}) => fetch(server.url + path, { redirect: 'error', ...init, headers: { ...headers, ...init.headers } });
    assert.equal((await read('/__promptframe/registry', { headers: { Authorization: '' } })).status, 401);
    assert.equal((await read('/__promptframe/registry', { headers: { Authorization: 'Bearer ' + 'é'.repeat(64) } })).status, 401);
    const foreign = await read('/__promptframe/registry', { headers: { Origin: 'https://foreign.example' } });
    assert.equal(foreign.status, 403); assert.equal(foreign.headers.get('access-control-allow-origin'), null);
    // Fetch normalizes Host from its URL. Use the actual HTTP client to send
    // this negative instead of mistaking an ignored test header for a bypass.
    const foreignHost = await new Promise((resolve, reject) => {
      const request = httpRequest(server.url + '/__promptframe/registry', { headers: { ...headers, Host: 'foreign.example' } }, response => {
        response.resume(); response.on('end', () => resolve(response.statusCode));
      });
      request.on('error', reject); request.end();
    });
    assert.equal(foreignHost, 403);
    for (const path of ['/@fs/' + root, '/src/Component.tsx', '/vite.config.ts', '/@vite/client']) {
      assert.equal((await read(path)).status, 404);
    }
    assert.equal((await read('/__promptframe/registry?credential=' + server.credential)).status, 400);
    assert.equal((await read('/__promptframe/registry', { method: 'POST' })).status, 405);
    const preflight = await read('/__promptframe/registry', { method: 'OPTIONS', headers: {
      'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization',
    } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    assert.equal(preflight.headers.get('access-control-allow-credentials'), null);
    assert.equal((await read('/__promptframe/registry')).status, 200);
  } finally { if (server) { await server.close(); await server.close(); } await rm(root, { recursive: true, force: true }); }
});

test('capture includes actual lock/declaration bytes and rejects symlinks, stale declaration, wrong identity and escaping paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pf-root-capture-'));
  try {
    const modules = await workspace(root, 1), module = modules[0];
    const first = captureDevelopmentModule(root, module);
    assert.ok(first.readFiles().some(file => file.path === 'pnpm-lock.yaml'));
    assert.ok(first.readFiles().some(file => file.path === 'promptframe-workspace.captured.json'));
    assert.throws(() => captureDevelopmentModule(root, { ...module, path: '../outside' }), /invalid_path/);
    assert.throws(() => captureDevelopmentModule(root, { ...module, path: 'C:/outside' }), /invalid_path/);
    const link = join(root, module.path, 'src/linked.ts');
    await symlink(join(root, module.path, 'src/shared.ts'), link);
    assert.throws(() => captureDevelopmentModule(root, module), /symlink/); await unlink(link);
    const manifestFile = join(root, module.path, 'manifest.json'), rawManifest = await readFile(manifestFile, 'utf8');
    await writeFile(manifestFile, JSON.stringify({ ...JSON.parse(rawManifest), id: '@demo/foreign' }));
    assert.throws(() => captureDevelopmentModule(root, module), /manifest_id_mismatch/);
    await writeFile(manifestFile, rawManifest);
    await writeFile(join(root, 'promptframe-workspace.json'), JSON.stringify({ schemaVersion: 'promptframe-workspace.v0.1.0', components: [] }));
    assert.throws(() => captureDevelopmentModule(root, module), /declaration_changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the actual workspace CLI publishes one real bound connection and joins its server/compiler on normal SIGTERM', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pf-root-cli-'));
  let child, closed, deadline;
  try {
    await workspace(root, 1);
    child = spawn(process.execPath, [fileURLToPath(new URL('../dist/index.js', import.meta.url)),
      'dev', root, '--studio-origin', origin, '--port', '0'], {
      cwd: root, env: { NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    closed = new Promise((resolve, reject) => { child.once('error', reject); child.once('close', (code, signal) => resolve({ code, signal })); });
    const timeout = new Promise((_resolve, reject) => {
      deadline = setTimeout(() => reject(new Error('bounded CLI lifecycle timed out')), 15_000);
    });
    let text = '', stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    const connection = await Promise.race([
      new Promise((resolve, reject) => {
        child.stdout.on('data', chunk => {
          text += chunk;
          if (text.length > 64 * 1024) return reject(new Error('unexpected CLI output'));
          try { resolve(JSON.parse(text)); } catch { /* Wait for one complete JSON object. */ }
        });
      }),
      closed.then(result => assert.fail(JSON.stringify({ ...result, stderr }))),
      timeout,
    ]);
    assert.equal(connection.command, 'dev.workspace'); assert.equal(connection.playerLoaded, false);
    assert.equal(connection.credential, undefined);
    const pairing = JSON.parse(await readFile(connection.connectionFile, 'utf8'));
    if (process.platform !== 'win32') {
      assert.equal((await stat(dirname(connection.connectionFile))).mode & 0o777, 0o700);
      assert.equal((await stat(connection.connectionFile)).mode & 0o777, 0o600);
    }
    const response = await fetch(connection.url + '/__promptframe/registry', {
      headers: { Origin: origin, Authorization: 'Bearer ' + pairing.credential }, signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200); await response.arrayBuffer();
    child.kill('SIGTERM');
    const result = await Promise.race([closed, timeout]); assert.deepEqual(result, { code: 0, signal: null }, stderr);
    await assert.rejects(stat(connection.connectionFile), {code:'ENOENT'});
    await assert.rejects(fetch(connection.url + '/__promptframe/registry', { signal: AbortSignal.timeout(2000) }));
  } finally {
    clearTimeout(deadline);
    if (child && child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await closed; }
    await rm(root, { recursive: true, force: true });
  }
});

test('idle exit joins HTTP/compiler/watcher; an open push stream keeps the same workspace alive',async()=>{
 const root=await mkdtemp(join(tmpdir(),'pf-root-idle-'));let server,controller;
 try{
  const modules=await workspace(root,1);server=await startDevelopmentWorkspace({root,modules,studioOrigin:origin,idleTimeoutMs:150,heartbeatMs:25});
  assert.equal(server.lifecycle.mode,'until_stopped');assert.equal('expiresAt'in server,false);
  controller=new AbortController();const response=await fetch(server.url+'/__promptframe/events',{signal:controller.signal,headers:{Origin:origin,Authorization:'Bearer '+server.credential}});
  const reader=response.body.getReader();await reader.read();let exited=false;void server.closed.then(()=>{exited=true;});
  await new Promise(resolve=>setTimeout(resolve,350));assert.equal(exited,false,'a real connected client must prevent idle exit');
  controller.abort();await reader.cancel().catch(()=>{});const result=await Promise.race([server.closed,new Promise((_,reject)=>setTimeout(()=>reject(Error('idle close did not join')),5000).unref())]);
  assert.deepEqual(result,{reason:'idle',failed:false});await server.close();
  await assert.rejects(fetch(server.url+'/__promptframe/registry',{signal:AbortSignal.timeout(1000)}));
 }finally{controller?.abort();await server?.close();await rm(root,{recursive:true,force:true});}
});
