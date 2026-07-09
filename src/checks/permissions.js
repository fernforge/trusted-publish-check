'use strict';

const { steps, isPublishStep } = require('../workflows');

// npm OIDC trusted publishing needs `permissions: id-token: write` on the job (or workflow) that
// runs `npm publish`. Without it, the runner never mints an OIDC token and npm falls back to
// looking for a classic/granular auth token — which no longer exists — producing 404/ENEEDAUTH.
function checkIdTokenPermission(root, workflows, findings) {
  for (const wf of workflows) {
    if (!wf.doc) continue;
    const workflowPerms = permWrite(wf.doc.permissions, 'id-token');
    const jobs = wf.doc.jobs;
    if (!jobs || typeof jobs !== 'object') continue;

    for (const [jobId, job] of Object.entries(jobs)) {
      if (!job || typeof job !== 'object') continue;
      const jobSteps = Array.isArray(job.steps) ? job.steps : [];
      const hasPublish = jobSteps.some((step) => isPublishStep(step));
      if (!hasPublish) continue;

      const jobPerms = permWrite(job.permissions, 'id-token');
      const effective = jobPerms !== null ? jobPerms : workflowPerms;

      if (effective !== true) {
        findings.push({
          level: 'error',
          class: 'missing-id-token-permission',
          title: `Job '${jobId}' in ${wf.name} is missing 'id-token: write'`,
          detail:
            'Without id-token: write, the runner cannot mint the OIDC token trusted publishing needs. npm falls back to a token auth path with no token configured, surfacing as 404/ENEEDAUTH.',
          evidence: [
            job.permissions === undefined && wf.doc.permissions === undefined
              ? 'no permissions block found at job or workflow level'
              : `permissions block present but does not grant id-token: write for job '${jobId}'`,
          ],
          fix: `Add to job '${jobId}' (or the workflow top level):\n      permissions:\n        id-token: write\n        contents: read`,
        });
      }
    }
  }
}

// Returns true/false if the permissions block explicitly sets id-token, or null if unset/absent.
function permWrite(permissions, key) {
  if (permissions === undefined || permissions === null) return null;
  if (permissions === 'write-all') return true;
  if (permissions === 'read-all') return false;
  if (typeof permissions === 'object') {
    if (!(key in permissions)) return null;
    return permissions[key] === 'write';
  }
  return null;
}

module.exports = { checkIdTokenPermission };
