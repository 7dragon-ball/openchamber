import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEV_SKILLS_SUBMODULE_MANAGED,
  collectSkills,
  excludeSkills,
  mergeSkills,
  readBuildProfileId,
  resolveV1SkillsRoot,
  selectSkills,
  stageSkills,
} from './maduoduo-skills-staging.mjs';

const electronRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(electronRoot, '..', '..');
const outputRoot = path.join(electronRoot, 'resources', 'maduoduo-runtime', 'skills');
const internalSkillsRoot = path.join(electronRoot, 'resources', 'maduoduo-internal-skills');
const devSkillsRoot = path.join(electronRoot, 'resources', 'dev-skills');
const defaultPackagePath = path.resolve(repoRoot, '..', 'maduoduo-installer', 'setup', 'maduoduo-darwin.tgz');
const packagePath = process.env.MADUODUO_V1_PACKAGE
  ? path.resolve(process.env.MADUODUO_V1_PACKAGE)
  : defaultPackagePath;

const REQUIRED_PROFILES = new Set(['customer', 'channel']);

const extractPackage = (archivePath, extractRoot) => {
  const isZip = archivePath.toLowerCase().endsWith('.zip');
  const command = isZip ? 'unzip' : 'tar';
  const args = isZip ? ['-qo', archivePath, '-d', extractRoot] : ['-xzf', archivePath, '-C', extractRoot];
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`[electron] Failed to extract Maduoduo 1.0 skill package: ${String(result.stderr || '').trim()}`);
  }
};

const internalSkills = collectSkills(internalSkillsRoot, 'internal');
const devSkillsDir = fs.statSync(devSkillsRoot, { throwIfNoEntry: false })?.isDirectory() === true;
if (!devSkillsDir) {
  throw new Error(
    `[electron] dev-skills submodule is missing (${devSkillsRoot}). `
    + 'Run: git submodule update --init packages/electron/resources/dev-skills',
  );
}
const managedSkills = selectSkills(devSkillsRoot, DEV_SKILLS_SUBMODULE_MANAGED, 'dev-skills');

const packageExists = fs.statSync(packagePath, { throwIfNoEntry: false })?.isFile() === true;

if (!packageExists) {
  const profileId = readBuildProfileId({ electronRoot });
  const merged = mergeSkills(managedSkills, internalSkills);
  if (REQUIRED_PROFILES.has(profileId)) {
    throw new Error(
      `[electron] Maduoduo 1.0 skill package is required for the ${profileId} build: ${packagePath}. `
      + 'Place it there or set MADUODUO_V1_PACKAGE to a tgz/zip package.',
    );
  }
  stageSkills(merged, outputRoot);
  console.log(
    `[electron] Maduoduo 1.0 package not found (${packagePath}); staged ${managedSkills.length} dev-skills submodule skills `
    + `+ ${internalSkills.length} internal skills (legacy 1.0-only skills skipped): ${outputRoot}`,
  );
  process.exit(0);
}

const extractRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-v1-skills-'));
try {
  extractPackage(packagePath, extractRoot);
  const v1SkillsRoot = resolveV1SkillsRoot(extractRoot);
  if (!v1SkillsRoot) {
    throw new Error(`[electron] Maduoduo 1.0 package has no skills directory: ${packagePath}`);
  }
  const v1Skills = collectSkills(v1SkillsRoot, 'Maduoduo 1.0');
  if (v1Skills.length === 0) {
    throw new Error(`[electron] No Maduoduo 1.0 skills found in package: ${packagePath}`);
  }
  const legacySkills = excludeSkills(v1Skills, DEV_SKILLS_SUBMODULE_MANAGED);
  const merged = mergeSkills([...managedSkills, ...legacySkills], internalSkills);
  stageSkills(merged, outputRoot);
  console.log(
    `[electron] staged ${merged.length} Maduoduo skills (${managedSkills.length} from dev-skills submodule, `
    + `${legacySkills.length} from 1.0 package, ${internalSkills.length} internal): ${outputRoot}`,
  );
} finally {
  fs.rmSync(extractRoot, { recursive: true, force: true });
}
