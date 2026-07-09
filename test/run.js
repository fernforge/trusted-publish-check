'use strict';

// Zero-dependency test runner. Builds temp repo fixtures on disk and asserts finding classes.

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { analyze } = require('../src/index');

let pass = 0;
let fail = 0;

function mkRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trusted-publish-check-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

function test(name, fn) {
  try {
    fn();
    pass++;
    console.log('ok   - ' + name);
  } catch (err) {
    fail++;
    console.log('FAIL - ' + name);
    console.log('       ' + err.message);
  }
}

function classes(root) {
  return analyze(root).findings.map((f) => f.class);
}

const wf = (body) => body;

const BASE_PKG = JSON.stringify({ name: 'demo', version: '1.0.0' }, null, 2);

test('reusable workflow_call indirection is flagged', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/release.yml': wf(`
name: release
on: [push]
jobs:
  call-publish:
    uses: ./.github/workflows/publish.yml
`),
    '.github/workflows/publish.yml': wf(`
name: publish
on:
  workflow_call:
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - run: npm publish
`),
  });
  assert.ok(classes(repo).includes('reusable-workflow-indirection'));
});

test('missing id-token: write permission is flagged', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - run: npm publish
`),
  });
  assert.ok(classes(repo).includes('missing-id-token-permission'));
});

test('id-token: write at workflow level satisfies the publish job', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
permissions:
  id-token: write
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - run: npm publish
`),
  });
  assert.ok(!classes(repo).includes('missing-id-token-permission'));
});

test('empty NODE_AUTH_TOKEN on publish step is flagged', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - run: npm publish
        env:
          NODE_AUTH_TOKEN: ''
`),
  });
  assert.ok(classes(repo).includes('stale-node-auth-token'));
});

test('node-version below OIDC minimum is flagged', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - uses: actions/setup-node@v4
        with:
          node-version: '18'
      - run: npm publish
`),
  });
  assert.ok(classes(repo).includes('node-version-too-old-for-oidc'));
});

test('no node-version pin and no npm upgrade step warns unverified npm version', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - run: npm publish
`),
  });
  assert.ok(classes(repo).includes('npm-version-unverified'));
});

test('explicit npm upgrade step clears the unverified-version warning', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - run: npm install -g npm@latest
      - run: npm publish
`),
  });
  assert.ok(!classes(repo).includes('npm-version-unverified'));
});

test('scoped package with no public access is flagged', () => {
  const repo = mkRepo({
    'package.json': JSON.stringify({ name: '@acme/demo', version: '1.0.0' }, null, 2),
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - run: npm install -g npm@latest
      - run: npm publish
`),
  });
  assert.ok(classes(repo).includes('scoped-package-not-public'));
});

test('scoped package with publishConfig.access public is not flagged', () => {
  const repo = mkRepo({
    'package.json': JSON.stringify(
      { name: '@acme/demo', version: '1.0.0', publishConfig: { access: 'public' } },
      null,
      2
    ),
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - run: npm install -g npm@latest
      - run: npm publish
`),
  });
  assert.ok(!classes(repo).includes('scoped-package-not-public'));
});

test('two workflows that can publish is flagged as ambiguous', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - run: npm install -g npm@latest
      - run: npm publish
`),
    '.github/workflows/release.yml': wf(`
name: release
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
    steps:
      - run: npm install -g npm@latest
      - run: npm publish
`),
  });
  assert.ok(classes(repo).includes('ambiguous-publish-workflow'));
});

test('a clean, correctly configured workflow has no error findings', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf(`
name: publish
on: [push]
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '24'
      - run: npm ci
      - run: npm publish
`),
  });
  const result = analyze(repo);
  const errors = result.findings.filter((f) => f.level === 'error');
  assert.deepStrictEqual(errors, []);
});

test('invalid YAML is flagged as a parse error', () => {
  const repo = mkRepo({
    'package.json': BASE_PKG,
    '.github/workflows/publish.yml': wf('name: publish\non: [push\njobs: {'),
  });
  assert.ok(classes(repo).includes('workflow-parse-error'));
});

test('no workflows directory returns zero findings, zero workflow count', () => {
  const repo = mkRepo({ 'package.json': BASE_PKG });
  const result = analyze(repo);
  assert.strictEqual(result.workflowCount, 0);
  assert.deepStrictEqual(result.findings, []);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
