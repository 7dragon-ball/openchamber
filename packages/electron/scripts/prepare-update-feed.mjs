import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(electronDir, '..', '..');
const distDir = path.join(electronDir, 'dist');

const resolveDir = (value, fallback) => (value ? path.resolve(repoRoot, value) : fallback);
const winDistDir = resolveDir(process.env.MADUODUO_DIST_DIR_WIN, distDir);
const macDistDir = resolveDir(process.env.MADUODUO_DIST_DIR_MAC, distDir);
const feedRootDir = resolveDir(process.env.MADUODUO_FEED_DIR, path.join(distDir, 'update-feed'));

const requiredEnv = (name) => {
  const value = (process.env[name] || '').trim();
  if (!value) {
    throw new Error(`${name} is required; the release OSS endpoints are injected by the build environment and never hard-coded (see the internal environment doc)`);
  }
  return value;
};
const feedBase = requiredEnv('MADUODUO_UPDATE_FEED_BASE').replace(/\/+$/, '');
const bucketPrefix = requiredEnv('MADUODUO_OSS_PREFIX').replace(/\/+$/, '');

const KNOWN_FLAVORS = ['internal', 'customer', 'channel'];
const flavorFromName = (name) => KNOWN_FLAVORS.find((flavor) => name.includes(`-${flavor}-`)) || null;

const readIfExists = async (filePath) => {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
};

const entryUrl = (block) => /^\s*- url:\s*(.+)$/m.exec(block)?.[1]?.trim() || '';
const entryExtension = (block) => entryUrl(block).toLowerCase().match(/\.[a-z0-9]+$/)?.[0] || '';
const entrySha512 = (block) => /^\s*sha512:\s*(\S+)\s*$/m.exec(block)?.[1] || '';

const splitLatestYml = (content) => {
  const header = [];
  const entries = [];
  const footer = [];
  let current = null;
  let sawEntry = false;

  for (const line of content.split('\n')) {
    if (/^\s*- url:/.test(line)) {
      if (current) entries.push(current.join('\n'));
      current = [line];
      sawEntry = true;
      continue;
    }
    if (current) {
      if (/^\s+\S/.test(line)) {
        current.push(line);
        continue;
      }
      entries.push(current.join('\n'));
      current = null;
      footer.push(line);
      continue;
    }
    if (sawEntry) {
      footer.push(line);
    } else if (!/^files:\s*$/.test(line)) {
      header.push(line);
    }
  }
  if (current) entries.push(current.join('\n'));

  return {
    header: header.join('\n').replace(/\n+$/, ''),
    entries,
    footer: footer.join('\n'),
  };
};

const buildFeedYml = (raw, keepExtensions) => {
  const { header, entries, footer } = splitLatestYml(raw);
  const kept = entries.filter((block) => keepExtensions.includes(entryExtension(block)));
  if (kept.length === 0) return null;
  if (kept.length > 1) {
    throw new Error(`Multiple update artifacts in one platform manifest (${kept.map(entryUrl).join(', ')}); refusing to guess the update target. Build a single architecture per feed.`);
  }

  const releaseDateLine = /^\s*releaseDate:.*$/m.exec(footer)?.[0]?.trim();
  const lines = [header, 'files:', ...kept.map((block) => block.replace(/^\n+/, ''))];
  lines.push(`path: ${entryUrl(kept[0])}`);
  lines.push(`sha512: ${entrySha512(kept[0])}`);
  if (releaseDateLine) lines.push(releaseDateLine);
  return { content: `${lines.join('\n')}\n`, files: kept.map(entryUrl) };
};

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const extractChangelogSection = (changelog, version) => {
  if (!changelog || !version) return '';
  const heading = new RegExp(`^##\\s+\\[${escapeRegExp(version)}\\][^\\n]*\\n`, 'm');
  const match = heading.exec(changelog);
  if (!match) return '';
  const start = match.index + match[0].length;
  const rest = changelog.slice(start);
  const nextHeading = rest.search(/^##\s+\[/m);
  return (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).trim();
};

const parseSemver = (value) => {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(value || '').trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
};

const compareSemver = (a, b) => {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
};

const RELEASE_NOTES_DIR = process.env.MADUODUO_RELEASE_NOTES_DIR
  ? path.resolve(repoRoot, process.env.MADUODUO_RELEASE_NOTES_DIR)
  : path.join(electronDir, 'release-notes');

const collectVersionedReleaseNotes = async (targetVersion) => {
  const entries = await fs.readdir(RELEASE_NOTES_DIR).catch(() => []);
  const fromVersion = (process.env.MADUODUO_RELEASE_NOTES_FROM || '').trim();
  const notes = [];

  for (const entry of entries) {
    const version = /^(\d+\.\d+\.\d+)\.md$/.exec(entry)?.[1];
    if (!version) continue;
    if (compareSemver(version, targetVersion) > 0) continue;
    if (fromVersion && compareSemver(version, fromVersion) < 0) continue;
    const content = await fs.readFile(path.join(RELEASE_NOTES_DIR, entry), 'utf8').catch(() => null);
    if (content && content.trim()) notes.push({ version, content: content.trim() });
  }

  return notes.sort((a, b) => compareSemver(b.version, a.version));
};

const readReleaseNotes = async (version) => {
  const inline = (process.env.MADUODUO_RELEASE_NOTES || '').trim();
  if (inline) return inline;

  const envFile = (process.env.MADUODUO_RELEASE_NOTES_FILE || '').trim();
  if (envFile) {
    const content = await fs.readFile(path.resolve(repoRoot, envFile), 'utf8').catch(() => null);
    if (content && content.trim()) return content.trim();
  }

  const versioned = await collectVersionedReleaseNotes(version);
  if (versioned.length > 0) {
    console.log(`[update-feed] release notes accumulated: ${versioned.map((entry) => `v${entry.version}`).join(', ')}`);
    return versioned
      .map((entry) => `## v${entry.version}\n\n${entry.content}`)
      .join('\n\n');
  }

  const changelog = await fs.readFile(path.join(repoRoot, 'CHANGELOG.md'), 'utf8').catch(() => null);
  return extractChangelogSection(changelog, version);
};

const withReleaseNotes = (content, notes) => {
  if (!notes) return content;
  const block = notes.split('\n').map((line) => (line ? `  ${line}` : '')).join('\n');
  return content.replace(/^(version:.*\n)/, (match) => `${match}releaseNotes: |\n${block}\n`);
};

const winRaw = await readIfExists(path.join(winDistDir, 'latest.yml'));
const macRaw = await readIfExists(path.join(macDistDir, 'latest-mac.yml'));
if (!winRaw && !macRaw) {
  throw new Error(
    `No latest.yml (${winDistDir}) / latest-mac.yml (${macDistDir}) found; build a package first.`,
  );
}

const artifactNames = [];
for (const raw of [winRaw, macRaw]) {
  if (!raw) continue;
  for (const entry of splitLatestYml(raw).entries) artifactNames.push(entryUrl(entry));
}
const artifactFlavors = [...new Set(artifactNames.map(flavorFromName).filter(Boolean))];
if (artifactFlavors.length > 1) {
  throw new Error(`Mixed flavors in build artifacts (${winDistDir} / ${macDistDir}): ${artifactFlavors.join(', ')}. Clean dist and rebuild a single flavor.`);
}
if (artifactFlavors.length === 0) {
  throw new Error(
    `Could not infer the build flavor from artifact names (${winDistDir} / ${macDistDir}): ${artifactNames.join(', ') || 'none'}. `
    + 'Refusing to stage the feed; rebuild with a packaging flow that bakes the flavor into artifact names.',
  );
}

const profilePath = process.env.MADUODUO_BUILD_CONFIG;
const envFlavor = process.env.MADUODUO_BUILD_FLAVOR
  || (profilePath
    ? JSON.parse(await fs.readFile(path.resolve(repoRoot, profilePath), 'utf8')).id
    : null);

if (envFlavor && envFlavor !== artifactFlavors[0]) {
  throw new Error(
    `Flavor mismatch: requested "${envFlavor}" but dist artifacts are "${artifactFlavors[0]}". `
    + 'Rebuild with the matching profile, or drop the flavor override.',
  );
}

const flavor = artifactFlavors[0];

const feedDir = path.join(feedRootDir, flavor);
await fs.mkdir(feedDir, { recursive: true });

const versionOf = (raw) => /(^|\n)version:\s*(\S+)/.exec(raw || '')?.[2] || '';
const manifestVersions = [versionOf(winRaw), versionOf(macRaw)].filter(Boolean);
if (new Set(manifestVersions).size > 1) {
  throw new Error(
    `Mixed versions across platform manifests (${winDistDir} / ${macDistDir}): ${manifestVersions.join(', ')}. `
    + 'Rebuild both platforms for the same release, or point MADUODUO_DIST_DIR_WIN / MADUODUO_DIST_DIR_MAC at the matching build outputs.',
  );
}
const version = manifestVersions[0] || '';
const releaseNotes = await readReleaseNotes(version);

const artifactUploads = [];
const metadataUploads = [];

if (winRaw) {
  const feed = buildFeedYml(winRaw, ['.exe']);
  if (feed) {
    await fs.writeFile(path.join(feedDir, 'latest.yml'), withReleaseNotes(feed.content, releaseNotes));
    metadataUploads.push('latest.yml');
    for (const file of feed.files) artifactUploads.push({ dir: winDistDir, file }, { dir: winDistDir, file: `${file}.blockmap` });
  }
}

if (macRaw) {
  const feed = buildFeedYml(macRaw, ['.zip']);
  if (feed) {
    await fs.writeFile(path.join(feedDir, 'latest-mac.yml'), withReleaseNotes(feed.content, releaseNotes));
    metadataUploads.push('latest-mac.yml');
    for (const file of feed.files) artifactUploads.push({ dir: macDistDir, file }, { dir: macDistDir, file: `${file}.blockmap` });
  }
}

if (artifactUploads.length === 0) {
  throw new Error(`No updatable artifacts (macOS ZIP / Windows EXE) found in ${winDistDir} / ${macDistDir}.`);
}

const printUpload = (srcPath, destName) => {
  console.log(`ossutil cp -f ${srcPath} ${bucketPrefix}/${flavor}/${destName}`);
};

console.log(`[update-feed] flavor=${flavor} version=${version || 'unknown'}`);
console.log(`[update-feed] staged metadata: ${feedDir}`);
console.log('');
console.log('# 1) 先上传安装包与 blockmap（版本化，永不覆盖）');
for (const { dir, file } of artifactUploads) {
  const src = path.join(dir, file);
  if (!(await fs.stat(src).catch(() => null))) {
    throw new Error(`Staged artifact is missing: ${src}`);
  }
  printUpload(src, file);
}
console.log('');
console.log('# 2) 最后上传 metadata（发布开关）');
for (const name of metadataUploads) {
  printUpload(path.join(feedDir, name), name);
}
console.log('');
console.log(`# feed URL: ${feedBase}/${flavor}/`);
