import { spawnSync } from 'node:child_process';

// Runs a CLI with an argument array. Windows needs a shell to start .cmd shims such as az.cmd,
// so arguments there must not contain shell metacharacters.
export function cli(command, args, { cwd, timeout = 120000 } = {}) {
  const windows = process.platform === 'win32';
  if (windows && args.some(arg => /[&|<>^%!"()\r\n]/.test(arg))) throw new Error(`Unsafe argument for ${command} on Windows.`);
  const result = spawnSync(command, args, { cwd, timeout, encoding: 'utf8', shell: windows, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) return { ok: false, stdout: '', error: result.error.message };
  const output = (result.stderr || result.stdout || '').trim();
  return { ok: result.status === 0, stdout: result.stdout ?? '', error: output || `${command} exited with code ${result.status ?? result.signal}.` };
}
