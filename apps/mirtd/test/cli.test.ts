import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// `mirt` is the user-facing app's command; the backend daemon must not install a binary with that name.
const root = join(import.meta.dirname, '..');

describe('cli name', () => {
  it('installs the backend binary as mirtd only', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { bin: Record<string, string> };
    expect(pkg.bin).toEqual({ mirtd: 'dist/cli.js' });
  });

  it('documents mirtd commands in its usage text', () => {
    const out = execFileSync(process.execPath, ['--import', 'tsx', join(root, 'src/cli.ts'), 'help'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(out.startsWith('mirtd:')).toBe(true);
    for (const cmd of ['serve', 'token', 'agents']) expect(out).toContain(`mirtd ${cmd}`);
    expect(out).not.toMatch(/^\s+mirt\s/m);
  });
});
