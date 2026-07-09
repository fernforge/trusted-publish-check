'use strict';

const fs = require('fs');
const path = require('path');

// A scoped package (@scope/name) defaults to private on npm. First publish of a scoped package
// without --access public (flag, npm publishConfig.access, or changesets' "access": "public" in
// .changeset/config.json) fails with a 404, which looks identical to a trusted-publisher-config
// 404 and sends people down the wrong debugging path.
function checkScopedPackageAccess(root, workflows, findings) {
  const pkgPath = path.join(root, 'package.json');
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch {
    return;
  }

  const name = pkg.name;
  if (typeof name !== 'string' || !name.startsWith('@')) return;

  const publishConfigPublic = pkg.publishConfig && pkg.publishConfig.access === 'public';

  const usesExplicitFlag = workflows.some((wf) => {
    if (!wf.doc || !wf.doc.jobs) return false;
    return Object.values(wf.doc.jobs).some((job) => {
      const jobSteps = Array.isArray(job && job.steps) ? job.steps : [];
      return jobSteps.some(
        (s) => typeof s.run === 'string' && /npm\s+publish\b.*--access[= ]public/.test(s.run)
      );
    });
  });

  let changesetPublic = false;
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, '.changeset', 'config.json'), 'utf8'));
    changesetPublic = cfg.access === 'public';
  } catch {
    // no changesets config, or not using changesets
  }

  if (!publishConfigPublic && !usesExplicitFlag && !changesetPublic) {
    findings.push({
      level: 'error',
      class: 'scoped-package-not-public',
      title: `${name} is scoped but nothing sets public access`,
      detail:
        'Scoped packages publish as private by default. Without --access public (or publishConfig.access / changesets access:"public"), the first publish 404s the same way a broken trusted-publisher config does.',
      evidence: ['package.json has no publishConfig.access, no --access public flag found in workflows, no .changeset/config.json access:"public"'],
      fix: `Add "publishConfig": { "access": "public" } to package.json, or pass --access public to npm publish.`,
    });
  }
}

module.exports = { checkScopedPackageAccess };
