#!/usr/bin/env node
// Fake `claude` CLI for tests. No network, no API key.
//   --version                 prints a version
//   FAKE_CLAUDE_FIXTURE=path  JSONL file to replay on stdout (default: claude-stream.jsonl)
//   FAKE_CLAUDE_RECORD=path   write {args, cwd, stdin} as JSON to this path
//   FAKE_CLAUDE_MODE=hang     print init then wait until killed
//   FAKE_CLAUDE_MODE=crash    print to stderr and exit 3 without a result
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.includes('--version')) {
  process.stdout.write('9.9.9 (Fake Claude)\n');
  process.exit(0);
}

let stdin = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) stdin += chunk;

if (process.env.FAKE_CLAUDE_RECORD) {
  writeFileSync(process.env.FAKE_CLAUDE_RECORD, JSON.stringify({ args, cwd: process.cwd(), stdin }));
}

const mode = process.env.FAKE_CLAUDE_MODE ?? 'replay';
if (mode === 'crash') {
  process.stderr.write('fatal: simulated crash\n');
  process.exit(3);
}
if (mode === 'hang') {
  process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: 'hang', model: 'x' }) + '\n');
  setInterval(() => {}, 1000);
} else {
  const here = dirname(fileURLToPath(import.meta.url));
  const fixture = process.env.FAKE_CLAUDE_FIXTURE ?? join(here, 'claude-stream.jsonl');
  process.stdout.write(readFileSync(fixture, 'utf8'));
}
