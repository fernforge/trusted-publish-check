'use strict';

const { steps, isPublishStep } = require('../workflows');

// npm's trusted publisher config pins an exact workflow filename. It cannot verify that
// filename when you save it (docs.npmjs.com/trusted-publishers), so a rename, a copy-pasted
// second publish workflow, or more than one workflow capable of running `npm publish` are all
// silent footguns: whichever one actually runs may not be the filename configured on npmjs.com.
function checkFilenameAmbiguity(root, workflows, findings) {
  const publishers = workflows.filter((wf) => wf.doc && [...steps(wf.doc)].some(({ step }) => isPublishStep(step)));

  if (publishers.length > 1) {
    findings.push({
      level: 'warn',
      class: 'ambiguous-publish-workflow',
      title: `${publishers.length} workflow files can run npm publish`,
      detail:
        'npm does not verify your trusted publisher filename when you save it on npmjs.com — it only checks at publish time. If more than one workflow file could publish, confirm which exact filename is configured there.',
      evidence: publishers.map((wf) => wf.name),
      fix: 'On npmjs.com > package > Trusted Publisher, confirm the configured workflow filename exactly matches the one that actually runs the publish step.',
    });
  }
}

module.exports = { checkFilenameAmbiguity };
