'use strict';

const fs = require('fs');
const path = require('path');
const { steps, isPublishStep } = require('../workflows');

// Trusted publishing needs npm CLI >= 11.5.1 and Node >= 22.14.0 (docs.npmjs.com/trusted-publishers).
// GitHub-hosted runner images lag behind npm releases, so an unpinned setup-node/npm can silently
// leave a job on an npm < 11.5.1 that doesn't speak OIDC at all — publish fails with no mention
// of the version requirement.
const MIN_NPM = '11.5.1';
const MIN_NODE = '22.14.0';

function checkStaleToolVersions(root, workflows, findings) {
  for (const wf of workflows) {
    if (!wf.doc) continue;
    for (const { jobId, job, step } of steps(wf.doc)) {
      if (!isPublishStep(step)) continue;

      const jobSteps = Array.isArray(job.steps) ? job.steps : [];
      const setupNode = jobSteps.find((s) => typeof s.uses === 'string' && s.uses.startsWith('actions/setup-node@'));
      const nodeVersionInput = setupNode && setupNode.with && setupNode.with['node-version'];
      const npmUpgradeStep = jobSteps.find(
        (s) => typeof s.run === 'string' && /npm\s+(install|i)\s+-g\s+npm@/.test(s.run)
      );

      if (nodeVersionInput !== undefined && !satisfiesMin(String(nodeVersionInput), MIN_NODE)) {
        findings.push({
          level: 'error',
          class: 'node-version-too-old-for-oidc',
          title: `${wf.name} pins Node ${nodeVersionInput} in job '${jobId}', below the OIDC minimum`,
          detail: `Trusted publishing requires Node >= ${MIN_NODE}. An older pinned version ships an npm CLI too old to request an OIDC token.`,
          evidence: [`actions/setup-node with node-version: ${nodeVersionInput}`],
          fix: `Bump node-version to '>=22.14.0' (or '22.x'/'lts/*' on a recent runner) in the setup-node step.`,
        });
      }

      if (!npmUpgradeStep && nodeVersionInput === undefined) {
        findings.push({
          level: 'warn',
          class: 'npm-version-unverified',
          title: `${wf.name} job '${jobId}' never pins or upgrades npm before publishing`,
          detail: `Trusted publishing requires npm >= ${MIN_NPM}. Runner images ship whatever npm bundled with their default Node — that can lag behind ${MIN_NPM} for months after a new npm release.`,
          evidence: ['no actions/setup-node node-version input and no `npm install -g npm@latest` step found'],
          fix: `Add a step before publish: run: npm install -g npm@latest (or pin to npm@>=${MIN_NPM}).`,
        });
      }
    }
  }
}

function satisfiesMin(version, min) {
  const clean = version.replace(/^[^\d]*/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const minParts = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const a = clean[i] || 0;
    const b = minParts[i] || 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return true;
}

module.exports = { checkStaleToolVersions, MIN_NPM, MIN_NODE };
