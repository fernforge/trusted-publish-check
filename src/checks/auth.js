'use strict';

const { steps, isPublishStep } = require('../workflows');

// If NODE_AUTH_TOKEN is set (even to an empty string, or a secret that no longer exists because
// classic tokens were revoked), npm's CLI prefers the token auth path over OIDC and fails with a
// misleading error instead of falling through to trusted publishing.
function checkNodeAuthToken(root, workflows, findings) {
  for (const wf of workflows) {
    if (!wf.doc) continue;
    for (const { jobId, job, step } of steps(wf.doc)) {
      if (!isPublishStep(step)) continue;

      const stepEnv = step.env && typeof step.env === 'object' ? step.env : {};
      const jobEnv = job.env && typeof job.env === 'object' ? job.env : {};
      const workflowEnv = wf.doc.env && typeof wf.doc.env === 'object' ? wf.doc.env : {};

      const value = firstDefined(stepEnv.NODE_AUTH_TOKEN, jobEnv.NODE_AUTH_TOKEN, workflowEnv.NODE_AUTH_TOKEN);
      if (value === undefined) continue;

      const isEmpty = value === '' || value === null;
      const looksLikeStaleSecret = typeof value === 'string' && /secrets\.(NPM_TOKEN|NODE_AUTH_TOKEN|NPM_AUTH_TOKEN)/i.test(value);

      if (isEmpty || looksLikeStaleSecret) {
        findings.push({
          level: 'error',
          class: 'stale-node-auth-token',
          title: `${wf.name} sets NODE_AUTH_TOKEN on the publish step in job '${jobId}'`,
          detail: isEmpty
            ? 'NODE_AUTH_TOKEN is set to an empty value. npm tries the (empty) token auth path first instead of OIDC, and fails.'
            : 'NODE_AUTH_TOKEN is wired to a secret. If that secret is unset (classic tokens were revoked), npm still prefers this token path over OIDC and fails with 404/ENEEDAUTH instead of a clear auth error.',
          evidence: [`NODE_AUTH_TOKEN: ${JSON.stringify(value)}`],
          fix: 'Remove the NODE_AUTH_TOKEN env var from the publish step entirely so npm uses OIDC trusted publishing. Do not set it to an empty string as a placeholder.',
        });
      }
    }
  }
}

function firstDefined(...vals) {
  for (const v of vals) if (v !== undefined) return v;
  return undefined;
}

module.exports = { checkNodeAuthToken };
