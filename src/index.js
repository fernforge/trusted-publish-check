'use strict';

const { loadWorkflows } = require('./workflows');
const { checkReusableIndirection } = require('./checks/indirection');
const { checkIdTokenPermission } = require('./checks/permissions');
const { checkNodeAuthToken } = require('./checks/auth');
const { checkStaleToolVersions } = require('./checks/versions');
const { checkScopedPackageAccess } = require('./checks/access');
const { checkFilenameAmbiguity } = require('./checks/filename');

// Run every static check against a repo root. Returns { findings, workflowCount, parseErrors }.
function analyze(root) {
  const workflows = loadWorkflows(root);
  const findings = [];
  const parseErrors = [];

  for (const wf of workflows) {
    if (wf.parseError) {
      parseErrors.push({ file: wf.name, error: wf.parseError });
      findings.push({
        level: 'error',
        class: 'workflow-parse-error',
        title: `Workflow ${wf.name} is not valid YAML`,
        detail: 'GitHub will reject or skip this workflow. It cannot run at all.',
        evidence: [wf.parseError.split('\n')[0]],
        fix: 'Fix the YAML syntax in .github/workflows/' + wf.name + '.',
      });
    }
  }

  checkReusableIndirection(root, workflows, findings);
  checkIdTokenPermission(root, workflows, findings);
  checkNodeAuthToken(root, workflows, findings);
  checkStaleToolVersions(root, workflows, findings);
  checkScopedPackageAccess(root, workflows, findings);
  checkFilenameAmbiguity(root, workflows, findings);

  return { findings, workflowCount: workflows.length, parseErrors };
}

module.exports = { analyze };
