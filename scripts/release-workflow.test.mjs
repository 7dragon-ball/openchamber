import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

const workflowPath = fileURLToPath(new URL('../.github/workflows/release.yml', import.meta.url));
const workflow = yaml.parse(fs.readFileSync(workflowPath, 'utf8'));

test('the fork release workflow keeps publishing jobs disabled', () => {
  assert.equal(workflow.jobs['combine-electron-manifests'].if, false);
  assert.equal(workflow.jobs['finalize-release'].if, false);
});
