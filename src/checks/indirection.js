'use strict';

const { steps, isPublishStep } = require('../workflows');

// npm's trusted publisher config is bound to the workflow FILE that GitHub reports as the
// top-level run, not whatever file the publish step physically lives in. If the workflow that
// runs `npm publish` is a reusable workflow (triggered by `workflow_call`) invoked from another
// workflow via `uses: ./.github/workflows/x.yml`, the filename npm needs to match is the CALLER's,
// not this file's — a common cause of the "trusted publisher not found" 404.
function checkReusableIndirection(root, workflows, findings) {
  for (const wf of workflows) {
    if (!wf.doc) continue;
    const hasPublish = [...steps(wf.doc)].some(({ step }) => isPublishStep(step));
    if (!hasPublish) continue;

    const on = wf.doc.on;
    const triggers = normalizeTriggers(on);
    const isReusable = triggers.includes('workflow_call');
    if (!isReusable) continue;

    const callers = workflows.filter((other) => other !== wf && other.doc && usesWorkflow(other.doc, wf.name));

    findings.push({
      level: 'error',
      class: 'reusable-workflow-indirection',
      title: `${wf.name} publishes via a reusable workflow (workflow_call)`,
      detail:
        'npm validates the filename of the workflow GitHub reports as the run — the CALLING workflow, not this reusable one. If your npm trusted publisher config points at ' +
        wf.name +
        ', publish will fail with a misleading 404/ENEEDAUTH.',
      evidence: callers.length
        ? callers.map((c) => `called from ${c.name} via 'uses: ./.github/workflows/${wf.name}'`)
        : [`${wf.name} declares 'on: workflow_call' with no caller found in this repo's other workflows`],
      fix: callers.length
        ? `On npmjs.com, set the trusted publisher workflow filename to the caller (${callers.map((c) => c.name).join(', ')}), not ${wf.name}.`
        : `Confirm which workflow file actually triggers this run and set that exact filename as the trusted publisher config on npmjs.com.`,
    });
  }
}

function normalizeTriggers(on) {
  if (!on) return [];
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on;
  if (typeof on === 'object') return Object.keys(on);
  return [];
}

function usesWorkflow(doc, workflowFileName) {
  const jobs = doc.jobs;
  if (!jobs || typeof jobs !== 'object') return false;
  for (const job of Object.values(jobs)) {
    if (job && typeof job.uses === 'string' && job.uses.includes(workflowFileName)) return true;
  }
  return false;
}

module.exports = { checkReusableIndirection };
