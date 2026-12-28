import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { createServer as createHttpServer, type ServerResponse } from 'node:http';
import { dirname, join, posix, relative, resolve, sep, isAbsolute } from 'node:path';
import { createServer as createViteServer } from 'vite';
import { buildDevelopmentContents } from './development-build.js';
import { DevelopmentModuleCoordinator } from './development-coordinator.js';
import { captureDevelopmentFiles } from './development-files.js';
import { DevelopmentContents, DevelopmentContentsError, largestFiles } from './development-revisions.js';
import { PROMPTFRAME_PUBLIC_RESOURCE_LIMITS, PROMPTFRAME_PUBLIC_STANDARD_POLICY } from '@promptframe/contracts';
import { isComponentSourcePathIgnored, selectComponentSourceFiles } from './component-file-selection.js';
import {captureComponentWorkspaceSource,readSharedSourceWorkspace} from './workspace-source.js';
import {capturePnpmWorkspaceLock} from './workspace-lockfile.js';
import {DevelopmentPreviewResources,studioFilePagePattern} from './development-preview-resources.js';

/** 16 MB of source, plus everything an upload would take from public/. */
const limits = { maximumFiles: 2048, maximumBytes: 16 * 1024 * 1024 + PROMPTFRAME_PUBLIC_RESOURCE_LIMITS.maxTotalBytes };
const lockfiles = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'];
export interface DevelopmentWorkspaceModule { id: string; path: string }

/** Ordinary modules keep their component-root format. Explicit shared-source
 * workspaces keep one root-relative, independently recoverable snapshot. */
export function captureDevelopmentModule(root: string, module: DevelopmentWorkspaceModule): DevelopmentContents {
  const workspaceDeclared = existsSync(join(root, 'promptframe-workspace.json'));
  const standalone = module.path === '.' && !workspaceDeclared;
  if (!standalone && (!module.path || module.path.includes('\\') || posix.isAbsolute(module.path)
    || /^[A-Za-z]:/u.test(module.path)
    || posix.normalize(module.path) !== module.path || module.path.split('/').some(part => !part || part === '.' || part === '..'))) {
    throw new Error('development.workspace.invalid_path');
  }
  if (workspaceDeclared && readSharedSourceWorkspace(root)) {
    return new DevelopmentContents(captureComponentWorkspaceSource(root, module, limits)
      .map(file => ({ path: file.name, bytes: file.data })), limits);
  }
  const base = realpathSync(root), directory = resolve(base, module.path);
  for (let path = directory; path !== base; path = dirname(path)) {
    if (lstatSync(path).isSymbolicLink()) throw new Error('development.capture.symlink');
  }
  const manifestBytes = Buffer.from(captureDevelopmentFiles(directory, ['manifest.json'], limits).readFiles()[0]!.bytes);
  const manifestInput = JSON.parse(manifestBytes.toString('utf8')) as { entry?: { sourcePath?: unknown; propsSchemaPath?: unknown } };
  const required = new Set<string>(PROMPTFRAME_PUBLIC_STANDARD_POLICY.requiredFiles);
  for (const value of [manifestInput.entry?.sourcePath, manifestInput.entry?.propsSchemaPath]) if (typeof value === 'string') required.add(value);
  for (const name of lockfiles) if (existsSync(join(directory, name))) required.add(name);
  const selection = selectComponentSourceFiles(directory, required, { maximumFiles: limits.maximumFiles,
    maximumEntries: 8192, maximumDepth: 32, rejectSpecialFiles: true });
  // Ignore controls are raw source inputs even if an ignore rule excludes its
  // own file. Their observed bytes must still match the captured selection.
  const names = [...new Set([...selection.paths, ...selection.ignoreInputs.map(file => file.path)])];
  const sharedLock = !lockfiles.some(name => names.includes(name))
    && existsSync(join(base, 'pnpm-workspace.yaml')) && existsSync(join(base, 'pnpm-lock.yaml'));
  const inheritedLock = !sharedLock && !lockfiles.some(name => names.includes(name))
    ? capturePnpmWorkspaceLock(directory) : undefined;
  const prefix = standalone ? '' : module.path + '/';
  const paths = names.map(name => prefix + name);
  if (sharedLock) paths.push('pnpm-workspace.yaml', 'pnpm-lock.yaml');
  if (!standalone) paths.push('promptframe-workspace.json');
  const captured = captureDevelopmentFiles(base, paths, limits).readFiles();
  const capturedFiles = new Map(captured.map(file => [file.path, file.bytes]));
  if (!manifestBytes.equals(Buffer.from(capturedFiles.get(prefix + 'manifest.json')!)) || selection.ignoreInputs.some(file =>
    'sha256:' + createHash('sha256').update(capturedFiles.get(prefix + file.path)!).digest('hex') !== file.sha256)) {
    throw new Error('development.capture.changed_during_read');
  }
  inheritedLock?.verifyUnchanged();
  const normalized = new DevelopmentContents([...captured.map(file => ({
    path: file.path.startsWith(prefix) ? file.path.slice(prefix.length)
      : file.path === 'promptframe-workspace.json' ? 'promptframe-workspace.captured.json' : file.path,
    bytes: file.bytes,
  })), ...(inheritedLock ? [{path: 'pnpm-workspace.yaml', bytes: inheritedLock.workspaceBytes},
    {path: 'pnpm-lock.yaml', bytes: inheritedLock.lockBytes}] : [])], limits);
  const [manifest] = normalized.readFiles(path => path === 'manifest.json');
  if (!manifest || JSON.parse(Buffer.from(manifest.bytes).toString()).id !== module.id) {
    throw new Error('development.workspace.manifest_id_mismatch');
  }
  if (standalone) return normalized;
  const [declaration] = normalized.readFiles(path => path === 'promptframe-workspace.captured.json');
  const workspace = JSON.parse(Buffer.from(declaration!.bytes).toString()) as {
    schemaVersion?: string; components?: DevelopmentWorkspaceModule[];
  };
  if (workspace.schemaVersion !== 'promptframe-workspace.v0.1.0' || !Array.isArray(workspace.components)
    || !workspace.components.some(entry => entry?.id === module.id && entry.path === module.path)) {
    throw new Error('development.workspace.declaration_changed');
  }
  return normalized;
}

/** A single root Vite watcher plus a closed HTTP surface. Vite's raw-source,
 * HTML, /@fs, HMR and plugin/config serving middleware is never attached. */
export async function startDevelopmentWorkspace(options: {
  root: string; modules: readonly DevelopmentWorkspaceModule[]; studioOrigin: string;
  host?: '127.0.0.1' | '::1'; port?: number; connectionId?:string; portFallback?:boolean;
  idleTimeoutMs?:number; heartbeatMs?:number;
}) {
  const root = realpathSync(options.root), origin = new URL(options.studioOrigin);
  const host = options.host ?? '127.0.0.1', port = options.port ?? 0;
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash || origin.origin === 'null') {
    throw new Error('development.connection.invalid_origin');
  }
  if (!['127.0.0.1', '::1'].includes(host) || !Number.isSafeInteger(port) || port < 0 || port > 65535) {
    throw new Error('development.connection.invalid_address');
  }
  const standalone = options.modules.length === 1 && options.modules[0]?.path === '.';
  if (!standalone && options.modules.some(module => module.path === '.')) {
    throw new Error('development.workspace.invalid_path');
  }
  if (options.modules.length > 32) throw new Error('development.registry.module_limit');
  const modules = new Map(options.modules.map(module => [module.id, Object.freeze({ ...module })]));
  for (const module of modules.values()) {
    if (typeof module.id !== 'string' || !module.id.trim() || module.id.length > 256 || /[\u0000-\u001f]/u.test(module.id)) {
      throw new Error('development.module.invalid_identity');
    }
  }
  if (modules.size !== options.modules.length || new Set([...modules.values()].map(module => module.path)).size !== modules.size) {
    throw new Error('development.registry.duplicate_module');
  }
  const credential=randomBytes(32).toString('hex'),connectionId=options.connectionId??randomBytes(16).toString('hex');
  const idleTimeoutMs=options.idleTimeoutMs??30*60_000,heartbeatMs=options.heartbeatMs??25_000;
  if(!/^[a-f0-9]{32}$/u.test(connectionId)||!Number.isSafeInteger(idleTimeoutMs)||idleTimeoutMs<0||!Number.isSafeInteger(heartbeatMs)||heartbeatMs<1)throw Error('development.connection.invalid_lifecycle');
  const lifecycle={mode:'until_stopped' as const,idleTimeoutSeconds:idleTimeoutMs/1000,heartbeatSeconds:heartbeatMs/1000};
  let lastActivity=performance.now(),activeRequests=0;
  const controller = new AbortController(), listeners = new Map<ServerResponse,string|undefined>();
  const pending = new Set<string>(), resident = new Map<string, number>();
  let pumping: Promise<void> | undefined, checkingId: string | undefined;
  let closed = false, expectedHost = '', watcherDiagnostic: string | undefined;
  // Every page reading one version is sent the same bytes, so another open page costs no memory and is never turned away.
  const bundles = new WeakMap<object, Buffer>();
  const selectedPaths=new Set<string>();
  const localResources=new DevelopmentPreviewResources(root,[...modules.values()],paths=>{
    const external=paths.filter(path=>{const name=relative(root,path);return name==='..'||name.startsWith('..'+sep)||isAbsolute(name);});
    const current=new Set(external);
    for(const path of selectedPaths)if(!current.has(path)){selectedPaths.delete(path);void vite?.watcher.unwatch(path);}
    for(const path of external)if(!selectedPaths.has(path)){selectedPaths.add(path);vite?.watcher.add(path);}
  });
  const coordinator = new DevelopmentModuleCoordinator({ maximumModules: 32,
    capture(id) {
      const module = modules.get(id);
      if (!module) throw new Error('development.workspace.module_missing');
      return captureDevelopmentModule(root, module);
    },
    async build(source, compilerOptions) {
      const built = await buildDevelopmentContents(source, compilerOptions);
      // Include the old checked output while a replacement is still pending: room for two of the largest component.
      const held = [...resident].map(([path, sizeBytes]) => ({ path, sizeBytes }));
      if (held.reduce((sum, item) => sum + item.sizeBytes, 0) + built.artifacts.byteLength > 2 * limits.maximumBytes) {
        throw new DevelopmentContentsError('development.workspace.artifact_budget',
          `The components open in this preview are too large to keep in memory together. ${largestFiles(held)} Open fewer of them at once.`);
      }
      return built;
    },
  });
  const registry = (pageId?:string) => ({ contractVersion: 'promptframe-development.v2', connectionId,
    lifecycle, watcherDiagnostic, studioSlotFiles:true, localResources:localResources.snapshot(Date.now(),pageId), modules: [...modules.keys()].map(id => {
      const state = coordinator.state(id), receipt = coordinator.buildReceipt(id);
      const checking = pending.has(id) || checkingId === id;
      return { moduleId: id, status: checking ? 'checking' : state?.status ?? 'checking',
        sourceRevision: !checking || state?.status === 'checking' ? state?.sourceRevision : undefined,
        diagnostic: state?.diagnostic, detail: state?.detail, ...(state?.lastChecked && receipt ? { lastChecked: {
          sourceRevision: state.lastChecked.sourceRevision, artifactRevision: receipt.artifacts.revision,
          checkerKey: state.lastChecked.checkerKey, entries: receipt.entries, runtimeImports: receipt.runtimeImports,
        } } : {}) };
    }) });
  const notify = () => {
    for (const [listener,pageId] of listeners) {
      const data = `event: registry\ndata: ${JSON.stringify(registry(pageId))}\n\n`;
      try { if (!listener.write(data)) listener.destroy(); } catch { listener.destroy(); }
    }
  };
  const enqueue = (id: string) => {
    if (closed || !modules.has(id)) return;
    pending.add(id);
    if (pumping) return;
    // One compiler at a time; a failing module never removes another's output.
    pumping = Promise.resolve().then(async () => {
      while (pending.size && !closed) {
        const id = pending.values().next().value!; pending.delete(id);
        checkingId = id;
        const job = coordinator.refresh(id, { signal: controller.signal });
        notify();
        if (await job) resident.set(id, coordinator.buildReceipt(id)!.artifacts.byteLength);
        // Edits outran every attempt, and notices of them were skipped meanwhile: check the last one too.
        else if (coordinator.state(id)?.status === 'checking') pending.add(id);
        checkingId = undefined;
        notify();
      }
    }).catch(()=>{void close('fatal').catch(()=>undefined);}).finally(() => { pumping = undefined; });
  };
  // Explicit reads recapture too. Watch delivery/debounce is never authority.
  const observe = (onlyId?: string) => {
    if(localResources.observe())notify();
    const revisions = new Map<string, string>();
    for (const [id, module] of modules) {
      // A check captures the source again before its result counts. Reading every image here as well,
      // for each status poll meanwhile, only makes that check slower.
      if (onlyId ? onlyId !== id : pending.has(id) || checkingId === id) continue;
      try {
        const current = captureDevelopmentModule(root, module), state = coordinator.state(id);
        revisions.set(id, current.revision);
        if (state?.sourceRevision !== current.revision) enqueue(id);
      } catch {
        const state = coordinator.state(id);
        if (state?.status !== 'failed' || state.sourceRevision !== undefined) enqueue(id);
      }
    }
    return revisions;
  };
  const json = (response: ServerResponse, status: number, body: unknown) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(JSON.stringify(body));
  };
  const http = createHttpServer((request, response) => {
    const reject = (status: number, code: string) => {
      response.setHeader('Connection', 'close'); json(response, status, { success: false, code });
    };
    if (request.headers.host !== expectedHost) return reject(403, 'development.connection.host_rejected');
    if (request.headers.origin !== origin.origin) return reject(403, 'development.connection.origin_rejected');
    response.setHeader('Access-Control-Allow-Origin', origin.origin); response.setHeader('Vary', 'Origin');
    if (request.method === 'OPTIONS') {
      if (request.headers['access-control-request-method'] !== 'GET'
        || (request.headers['access-control-request-headers'] ?? '').toString().toLowerCase().split(',').some(header => header.trim() !== 'authorization')) {
        return reject(403, 'development.connection.preflight_rejected');
      }
      response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'Authorization',
        'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '60' });
      return response.end();
    }
    if (request.method !== 'GET') return reject(405, 'development.connection.read_only');
    const bearer = request.headers.authorization;
    if (typeof bearer !== 'string' || !/^Bearer [a-f0-9]{64}$/u.test(bearer)
      || !timingSafeEqual(Buffer.from(bearer), Buffer.from('Bearer ' + credential))) {
      return reject(401, 'development.connection.credential_rejected');
    }
    if (!request.url?.startsWith('/') || request.url.startsWith('//') || request.url.includes('?')) {
      return reject(400, 'development.connection.invalid_path');
    }
    lastActivity=performance.now();activeRequests++;let releasedActivity=false;
    const activityDone=()=>{if(!releasedActivity){releasedActivity=true;activeRequests--;lastActivity=performance.now();}};
    response.once('finish',activityDone);response.once('close',activityDone);
    let path=request.url,pageId:string|undefined;
    const scoped=/^\/__promptframe\/pages\/([^/]+)\/(registry|events|local-resources\/[a-f0-9]{64}\/[a-f0-9]{64})$/u.exec(path);
    if(scoped&&studioFilePagePattern.test(scoped[1]!)){pageId=scoped[1];path='/__promptframe/'+scoped[2];}
    if (path === '/__promptframe/registry') { observe(); return json(response, 200, registry(pageId)); }
    if (path === '/__promptframe/events') {
      if (listeners.size >= 8) return reject(503, 'development.connection.observer_limit');
      observe();
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      listeners.set(response,pageId); response.on('close', () => {listeners.delete(response);lastActivity=performance.now();});
      response.on('error', () => response.destroy());
      response.write(`event: registry\ndata: ${JSON.stringify(registry(pageId))}\n\n`); return;
    }
    const resourceMatch=/^\/__promptframe\/local-resources\/([a-f0-9]{64})\/([a-f0-9]{64})$/u.exec(path);
    if(resourceMatch){
      // A large output is read as its bundle plus these files: the first part of the address is that exact output.
      const receipt=[...modules.keys()].map(id=>coordinator.buildReceipt(id)).find(item=>item?.artifacts.revision==='sha256:'+resourceMatch[1]);
      const separate=receipt?.separateFiles.find(file=>file.sha256==='sha256:'+resourceMatch[2]);
      if(separate){
        const [file]=receipt!.artifacts.readFiles(name=>name===separate.path);
        response.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':separate.sizeBytes,
          'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
        response.end(file!.bytes);return;
      }
      localResources.observe();
      const resource=localResources.read(resourceMatch[1]!,'sha256:'+resourceMatch[2]!,Date.now(),pageId);
      if(!resource)return reject(409,'preview.resource.selection_changed');
      response.writeHead(200,{'Content-Type':resource.row.contentType,'Content-Length':resource.bytes.length,
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      response.end(resource.bytes);return;
    }
    const match = /^\/__promptframe\/modules\/([^/]+)\/bundle\/([a-f0-9]{64})$/u.exec(request.url);
    if (!match) return reject(404, 'development.connection.route_missing');
    let id: string;
    try { id = decodeURIComponent(match[1]!); } catch { return reject(400, 'development.connection.invalid_path'); }
    if (!modules.has(id)) return reject(404, 'development.workspace.module_missing');
    const revisions = observe(id);
    const state = coordinator.state(id), receipt = coordinator.buildReceipt(id);
    if (!state?.lastChecked || !receipt || revisions.get(id) !== receipt.sourceRevision
      || receipt.artifacts.revision !== 'sha256:' + match[2]) {
      return reject(409, 'development.workspace.bundle_not_current');
    }
    let bundle = bundles.get(receipt);
    if (!bundle) {
      // A single exact bundle contains all chunks/resources: no live source or
      // credential is passed into component ESM. The consumer still isolates it.
      // Files listed without bytes are read next from local-resources/<this output>/<their digest>.
      const separate = new Set(receipt.separateFiles.map(file => file.path));
      const inline = receipt.artifacts.readFiles(name => !separate.has(name));
      bundle = Buffer.from(JSON.stringify({ connectionId, moduleId: id, sourceRevision: receipt.sourceRevision,
        artifactRevision: receipt.artifacts.revision, entries: receipt.entries, runtimeImports: receipt.runtimeImports,
        files: [...inline.map(file => ({ path: file.path, base64: Buffer.from(file.bytes).toString('base64') })), ...receipt.separateFiles] }));
      bundles.set(receipt, bundle);
    }
    response.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': bundle.length,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(bundle);
  });
  http.maxConnections = 64; http.headersTimeout = 5000; http.requestTimeout = 5000; http.keepAliveTimeout = 3000;
  http.on('upgrade', (_request, socket) => socket.destroy());
  const vite = modules.size ? await createViteServer({ root, configFile: false, envFile: false, publicDir: false,
    mode: 'development', appType: 'custom', logLevel: 'silent',
    // Without this, Vite looks up and executes a postcss.config file from the workspace.
    css: { postcss: { plugins: [] } },
    server: { middlewareMode: true, hmr: false, ws: false,
      watch: { followSymlinks: false, ignored: ['**/node_modules/**', '**/dist/**', '**/.git/**', '**/.promptframe/**', '**/.component-packages/**'] } },
  }) : undefined;
  const inheritedControls = new Map<string, Set<string>>();
  for (const [id, module] of modules) {
    if (lockfiles.some(name => existsSync(join(root, module.path, name)))) continue;
    try {
      const lock = capturePnpmWorkspaceLock(resolve(root, module.path));
      if (lock && lock.root !== root) for (const file of lock.paths) {
        const affected = inheritedControls.get(file) ?? new Set<string>(); affected.add(id); inheritedControls.set(file, affected);
      }
    } catch { /* The ordinary checker reports the exact ownership/lock error. */ }
  }
  if (inheritedControls.size) vite?.watcher.add([...inheritedControls.keys()]);
  // The watcher drops further changes to a file within 50 ms. A save that empties the file first may be
  // read half-written, so look at the sources once more after changes stop arriving.
  let settling: NodeJS.Timeout | undefined;
  const changed = (_event: string, path: string) => {
    clearTimeout(settling); settling = setTimeout(() => { if (!closed) observe(); }, 150);
    if(localResources.observe())notify();
    const affected = inheritedControls.get(resolve(path));
    if (affected) {for (const id of affected) enqueue(id); return;}
    const local = relative(root, resolve(path)).split(sep).join('/');
    try{
      const shared = standalone ? [] : readSharedSourceWorkspace(root)?.sharedDirectories ?? [];
      if(shared.some(directory=>local===directory||local.startsWith(directory+'/'))){observe();return;}
    }catch{watcherDiagnostic='workspace.source.declaration_changed';observe();return;}
    for (const [id, module] of modules) {
      if (local === module.path || local === 'pnpm-lock.yaml' || local === 'package.json'
        || local === 'pnpm-workspace.yaml' || local === 'promptframe-workspace.json') { enqueue(id); continue; }
      if (module.path!=='.' && !local.startsWith(module.path + '/')) continue;
      const name = module.path==='.' ? local : local.slice(module.path.length + 1);
      // Public resources and required/lock controls must produce an explicit
      // failure when newly ignored. Ordinary ignored outputs do not invalidate
      // an already checked module or enter the build queue.
      if (!name.startsWith('public/') && name !== 'public' && !lockfiles.includes(name)) {
        try { if (isComponentSourcePathIgnored(resolve(root, module.path), name)) continue; }
        catch { /* A changed/invalid rule is recaptured and reported by the checker. */ }
      }
      enqueue(id);
    }
  };
  vite?.watcher.on('all', changed);
  vite?.watcher.on('error', () => { watcherDiagnostic = 'development.workspace.watch_failed'; notify(); });
  try {
    await new Promise<void>((resolve, reject) => {
      const listen=(candidate:number,remaining:number)=>{
        const failed=(error:NodeJS.ErrnoException)=>{http.removeListener('listening',ready);if(error.code==='EADDRINUSE'&&remaining>0)listen(24000+(candidate-24000+1)%1000,remaining-1);else reject(error);};
        const ready=()=>{http.removeListener('error',failed);resolve();};
        http.once('error',failed);http.once('listening',ready);http.listen(candidate,host);
      };listen(port,options.portFallback?999:0);
    });
  } catch (error) { await vite?.close(); throw error; }
  const address = http.address();
  if (!address || typeof address === 'string') { await vite?.close(); http.close(); throw new Error('development.connection.no_address'); }
  expectedHost = `${host === '::1' ? '[::1]' : host}:${address.port}`;
  const startedAt=performance.now();
  for (const id of modules.keys()) enqueue(id);
  let closePromise:Promise<void>|undefined;
  let resolveClosed!:(value:{reason:string;failed:boolean})=>void;
  const closedResult=new Promise<{reason:string;failed:boolean}>(resolve=>{resolveClosed=resolve;});
  function close(reason='manual'){
    return closePromise??=(async()=>{
      closed=true;clearTimeout(settling);clearInterval(heartbeat);clearInterval(idle);clearInterval(resourceObserver);
      controller.abort(new Error('development.workspace.closed'));pending.clear();
      localResources.close();
      for (const response of listeners.keys()) {
        response.end(reason === 'fatal' ? undefined : 'event: stopped\ndata: {}\n\n');
      }
      listeners.clear();
      const httpClosed=new Promise<void>((resolve,reject)=>http.close(error=>error?reject(error):resolve()));
      http.closeAllConnections();let firstError:unknown;
      try{await pumping;}catch(error){firstError=error;}
      try{await vite?.close();}catch(error){firstError??=error;}
      try{await httpClosed;}catch(error){firstError??=error;}
      resolveClosed({reason,failed:!!firstError});if(firstError)throw firstError;
    })();
  }
  const heartbeat=setInterval(()=>{
    for(const response of listeners.keys()){try{if(!response.write(': heartbeat\n\n'))response.destroy();}catch{response.destroy();}}
  },heartbeatMs);heartbeat.unref();
  // Filesystem events may merge consecutive writes. While an existing Studio
  // observes this connection, bounded stat checks also discover missed changes
  // and ignored draft edits. Full validation precedes each replacement.
  const resourceObserver=setInterval(()=>{
    if(localResources.expire())notify();
    if(listeners.size&&localResources.observe(Date.now(),true))notify();
  },500);resourceObserver.unref();
  const idle=setInterval(()=>{
    if(idleTimeoutMs&&!listeners.size&&!activeRequests&&performance.now()-lastActivity>=idleTimeoutMs)void close('idle').catch(()=>undefined);
  },Math.max(10,Math.min(1000,idleTimeoutMs||1000)));idle.unref();
  http.on('error',()=>{void close('fatal').catch(()=>undefined);});
  function changeFile(command:import('./development-owner.js').StudioFileCommand){
    if(closed)throw Error('development.owner.not_running');
    const result=command.action==='select_file'
      ? localResources.selectTarget(command.target,command.path,command.watch)
      : {fileTarget:command.target,cleared:localResources.clearTarget(command.target)};
    notify();
    return result;
  }
  const runtimeStatus=()=>closed?undefined:{
    uptimeSeconds:Math.floor((performance.now()-startedAt)/1000),
    studioObservers:listeners.size,
    idleTimeoutSeconds:lifecycle.idleTimeoutSeconds,
  };
  return Object.freeze({connectionId,changeFile,runtimeStatus,url:`http://${expectedHost}`,studioOrigin:origin.origin,
    credential,lifecycle,closed:closedResult,close});
}
