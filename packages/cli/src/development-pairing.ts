import {execFileSync} from 'node:child_process';
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdtempSync, openSync, realpathSync, rmdirSync,
  unlinkSync, writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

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
export function writeDevelopmentPairing(connection: object): {file: string; close(): void} {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'promptframe-pairing-'));
  const file = join(directory, 'connection.json');
  try {
    if (process.platform === 'win32') protectWindowsDirectory(directory);
    else if ((lstatSync(directory).mode & 0o077) !== 0) throw Error('development.pairing.directory_unprotected');
    const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
      const identity = fstatSync(fd);
      writeFileSync(fd, JSON.stringify(connection) + '\n');
      fsyncSync(fd);
      return {file, close() {
        try {
          const current = lstatSync(file);
          if (current.dev === identity.dev && current.ino === identity.ino) unlinkSync(file);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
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
