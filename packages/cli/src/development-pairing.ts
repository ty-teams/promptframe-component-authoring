import {execFileSync} from 'node:child_process';
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdtempSync, openSync, opendirSync, readFileSync, realpathSync, rmdirSync,
  unlinkSync, writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {isAbsolute,join} from 'node:path';

function protectWindowsDirectory(directory: string): void {
  const output = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], {
    encoding: 'utf8', timeout: 3000, windowsHide: true,
  });
  const sid = /,"(S-1-[0-9-]+)"\s*$/u.exec(output)?.[1];
  if (!sid) throw Error('development.pairing.owner_unavailable');
  execFileSync('icacls.exe', [directory, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`], {
    stdio: 'ignore', timeout: 3000, windowsHide: true,
  });
}

/** Contains the same runtime-issued capability as explicit connection JSON.
 * Keep its file out of the workspace and bind it to this process's lifetime. */
export function writeDevelopmentPairing(connection: object, workspace: string): {file: string; close(): void} {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'promptframe-pairing-'));
  const file = join(directory, 'connection.json');
  const workspaceFile = join(directory, 'workspace.json');
  try {
    if (process.platform === 'win32') protectWindowsDirectory(directory);
    else if ((lstatSync(directory).mode & 0o077) !== 0) throw Error('development.pairing.directory_unprotected');
    const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
      const identity = fstatSync(fd);
      writeFileSync(fd, JSON.stringify(connection) + '\n');
      fsyncSync(fd);
      writeFileSync(workspaceFile, JSON.stringify({workspace:realpathSync(workspace)})+'\n', {flag:'wx',mode:0o600});
      return {file, close() {
        try {
          const current = lstatSync(file);
          if (current.dev === identity.dev && current.ino === identity.ino) unlinkSync(file);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        try { unlinkSync(workspaceFile); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        try { rmdirSync(directory); }
        catch (error) {
          if (!['ENOENT','ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        }
      }};
    } catch (error) {
      unlinkSync(file);
      throw error;
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    try { rmdirSync(directory); } catch { /* An unexpected file has a separate owner. */ }
    throw error;
  }
}

/** Enumerate process-owned pairing directories without reading credentials. */
export function developmentPairingWorkspaces(): string[] {
  const root=realpathSync(tmpdir()), entries=opendirSync(root);
  const workspaces=new Set<string>();
  try {
    for (let entry=entries.readSync(); entry; entry=entries.readSync()) {
      if (!entry.isDirectory() || !entry.name.startsWith('promptframe-pairing-')) continue;
      const directory=join(root,entry.name);
      try {
        const owner=lstatSync(directory);
        if (!owner.isDirectory() || owner.isSymbolicLink()
          || process.getuid && (owner.uid!==process.getuid() || (owner.mode&0o077)!==0)) continue;
        const fd=openSync(join(directory,'workspace.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
        try {
          const metadata=fstatSync(fd);
          if (!metadata.isFile() || metadata.size>4096
            || process.getuid && metadata.uid!==process.getuid()) continue;
          const {workspace}=JSON.parse(readFileSync(fd,'utf8'));
          if (typeof workspace==='string' && isAbsolute(workspace)) workspaces.add(workspace);
        } finally { closeSync(fd); }
      } catch { /* The process may have exited or the entry may be from an older CLI. */ }
    }
  } finally { entries.closeSync(); }
  return [...workspaces].sort();
}
