#!/usr/bin/env node
'use strict';

const path = require('path');
const { analyze } = require('../src/index');

const args = process.argv.slice(2);

function has(flag) {
  return args.includes(flag);
}

if (has('-h') || has('--help')) {
  printHelp();
  process.exit(0);
}

if (has('-v') || has('--version')) {
  const pkg = require('../package.json');
  process.stdout.write(pkg.version + '\n');
  process.exit(0);
}

const C = process.stdout.isTTY
  ? { red: (s) => `\x1b[31m${s}\x1b[0m`, yellow: (s) => `\x1b[33m${s}\x1b[0m`, dim: (s) => `\x1b[2m${s}\x1b[0m`, bold: (s) => `\x1b[1m${s}\x1b[0m`, green: (s) => `\x1b[32m${s}\x1b[0m` }
  : { red: (s) => s, yellow: (s) => s, dim: (s) => s, bold: (s) => s, green: (s) => s };

const positional = args.filter((a) => !a.startsWith('-'));
const root = path.resolve(positional[0] || process.cwd());
const jsonOut = has('--json');
const warnOnly = has('--warn-only'); // never exit non-zero (report only)

let result;
try {
  result = analyze(root);
} catch (err) {
  process.stderr.write('trusted-publish-check: ' + err.message + '\n');
  process.exit(2);
}

if (jsonOut) {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} else {
  printHuman(result, root);
}

const errors = result.findings.filter((f) => f.level === 'error').length;

if (warnOnly) process.exit(0);
process.exit(errors > 0 ? 1 : 0);

// ---- output helpers ----

function badge(level) {
  if (level === 'error') return C.red('will-fail');
  if (level === 'warn') return C.yellow('check-this');
  return C.dim('note');
}

function printHuman(result, root) {
  const rel = path.relative(process.cwd(), root) || '.';
  if (result.workflowCount === 0) {
    process.stdout.write(`trusted-publish-check: no .github/workflows/*.yml found under ${rel}\n`);
    return;
  }

  const order = { error: 0, warn: 1, info: 2 };
  const findings = [...result.findings].sort((a, b) => order[a.level] - order[b.level]);

  process.stdout.write(`\ntrusted-publish-check  scanned ${result.workflowCount} workflow file(s) in ${rel}\n\n`);

  if (findings.length === 0) {
    process.stdout.write(C.green('  No npm OIDC trusted-publishing misconfig detected.\n\n'));
    return;
  }

  for (const f of findings) {
    process.stdout.write(`  [${badge(f.level)}] ${C.bold(f.title)}\n`);
    if (f.detail) process.stdout.write(`    ${f.detail}\n`);
    for (const e of f.evidence || []) process.stdout.write(C.dim(`    - ${e}\n`));
    if (f.fix) process.stdout.write(`    ${C.green('fix:')} ${f.fix}\n`);
    process.stdout.write('\n');
  }

  const errors = findings.filter((f) => f.level === 'error').length;
  const warns = findings.filter((f) => f.level === 'warn').length;
  process.stdout.write(
    `  ${errors} likely publish failure(s), ${warns} thing(s) to double-check.` +
      (errors ? ' Your next npm publish will likely 404/ENEEDAUTH.\n\n' : '\n\n')
  );
}

function printHelp() {
  process.stdout.write(
    `trusted-publish-check — catch npm OIDC trusted-publishing misconfig before you publish

npm's trusted publishing reports a misleading 404 or ENEEDAUTH when the setup is wrong instead
of telling you why (npm/cli#9088). This scans your repo for the known causes before you push.

Usage:
  trusted-publish-check [path]     Scan a repo (default: current directory)
  npx trusted-publish-check

Options:
  --json         Machine-readable output
  --warn-only    Always exit 0 (report without blocking)
  -h, --help     Show this help
  -v, --version  Show version

Exit codes:
  0  no likely-to-fail misconfig found (or --warn-only)
  1  at least one finding that will likely break your next publish
  2  internal error

What it checks (statically, no network calls):
  - Reusable-workflow indirection: publish job lives behind workflow_call, so npm validates
    the caller's filename, not this one
  - Missing 'permissions: id-token: write' on the job that publishes
  - NODE_AUTH_TOKEN set (even empty) on the publish step, which skips OIDC entirely
  - npm/Node pinned below the OIDC minimum (npm >= 11.5.1, Node >= 22.14.0)
  - Scoped package (@scope/name) with no --access public, which 404s on first publish
  - More than one workflow file capable of running npm publish (ambiguous filename)
`
  );
}
