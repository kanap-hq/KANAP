import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BACKEND_ROOT } from './backend-root';

/**
 * Container images. Every base image of the Dockerfiles and every image of the development
 * compose file is pinned as name:tag@sha256:<digest> with the date of the digest in a comment
 * (the CI `images` job checks that each digest is a multi-architecture index). The API image
 * takes its packages from the Alpine release of its base only. Its last stage, `runtime`, is the
 * default build: compiled code and production dependencies, no sources or development tools.
 * The server compose files pull the published image; the on-premise build overlay builds `runtime`
 * (and `dev` for the tools image) and the development compose file builds `dev`.
 */

const REPO_ROOT = path.dirname(BACKEND_ROOT);
const read = (relative: string) => fs.readFileSync(path.join(REPO_ROOT, relative), 'utf8');

const DOCKERFILES = ['backend/Dockerfile', 'frontend/Dockerfile', 'frontend/Dockerfile.dev', 'marketing/Dockerfile'];
const PINNED = /^[a-z0-9./_-]+:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}$/;
const DATED_COMMENT = /^#.*\b\d{4}-\d{2}-\d{2}\b/;

type Stage = { name: string | null; from: string; body: string[] };

function stages(dockerfile: string): Stage[] {
  const result: Stage[] = [];
  for (const line of dockerfile.split('\n')) {
    const from = /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?\s*$/i.exec(line);
    if (from) {
      result.push({ from: from[1], name: from[2] ?? null, body: [] });
    } else if (result.length > 0) {
      result[result.length - 1].body.push(line);
    }
  }
  return result;
}

// 1. Base images: pinned to a digest, dated, never a floating tag.
for (const file of DOCKERFILES) {
  const text = read(file);
  const lines = text.split('\n');
  const names = new Set(stages(text).map((stage) => stage.name).filter(Boolean));
  let images = 0;
  lines.forEach((line, index) => {
    const from = /^FROM\s+(?:--\S+\s+)*(\S+)/i.exec(line);
    if (!from || names.has(from[1])) return;
    images += 1;
    assert.match(from[1], PINNED, `${file}: ${from[1]} is pinned to a digest`);
    assert.match(lines[index - 1] ?? '', DATED_COMMENT, `${file}: the line above ${from[1]} dates the digest`);
  });
  assert.ok(images > 0, `${file} has a base image`);
}

// 2. Development compose file: every image pinned the same way.
const devCompose = read('infra/docker-compose.example.yml');
const composeImages = [...devCompose.matchAll(/^\s+image:\s*["']?([^"'\s]+)/gm)].map((match) => match[1]);
assert.ok(composeImages.length >= 5, 'the development compose file lists its images');
for (const image of composeImages) {
  assert.match(image, PINNED, `infra/docker-compose.example.yml: ${image} is pinned to a digest`);
}

// 3. API image packages: only the repositories of the base image's Alpine release.
const apiDockerfile = read('backend/Dockerfile');
assert.ok(!/--repository|--repositories-file|\/edge\//.test(apiDockerfile), 'no package comes from another repository');
for (const tool of ['pandoc', 'typst', 'inkscape', 'fontconfig']) {
  assert.match(apiDockerfile, new RegExp(`apk add[^\\n]*(\\\\\\n[^\\n]*)*\\b${tool}\\b`), `${tool} is installed`);
}

// 4. API image stages: runtime last, built from the pruned tree, without sources.
const apiStages = stages(apiDockerfile);
const byName = new Map(apiStages.map((stage) => [stage.name, stage]));
assert.equal(apiStages[apiStages.length - 1].name, 'runtime', 'runtime is the last stage, the default build');
assert.ok(byName.has('dev'), 'a dev stage exists');
assert.equal((apiDockerfile.match(/\bnpm ci\b/g) ?? []).length, 1, 'dependencies are installed once');
assert.ok(/npm prune --omit=dev/.test(apiDockerfile), 'production dependencies are pruned from the build tree');
assert.ok(
  /npm prune --omit=dev --omit=optional\b/.test(apiDockerfile),
  'the pruned tree also leaves out the development tools that production packages name as optional peers',
);
const runtime = byName.get('runtime')!;
const runtimeCopies = runtime.body.filter((line) => /^COPY\b/.test(line));
assert.ok(runtimeCopies.length > 0, 'the runtime stage copies its files');
for (const line of runtimeCopies) {
  assert.ok(/--from=\S+/.test(line), `runtime copies from a build stage: ${line}`);
  assert.ok(!/\/src\b|tsconfig|__tests__|\.spec\./.test(line), `runtime takes no sources: ${line}`);
}
assert.ok(runtimeCopies.some((line) => /\/app\/dist\b/.test(line)), 'runtime takes the compiled dist/');
assert.ok(runtime.body.some((line) => /^USER 1000:1000\s*$/.test(line)), 'runtime runs as the node user, by number (1000:1000)');
assert.ok(
  runtime.body.some((line) => line.trim() === 'CMD ["node", "./scripts/migrate-and-start.js"]'),
  'runtime starts the entrypoint in exec form',
);

// 5. Compose files: the server files pull the published API image; the build overlay and the
// development compose file name the stage they build.
function serviceBlock(relative: string, service: string): string[] {
  const lines = read(relative).split('\n');
  const start = lines.findIndex((line) => new RegExp(`^ {2}${service}:\\s*$`).test(line));
  assert.ok(start >= 0, `${relative} has a ${service} service`);
  const block: string[] = [];
  for (let i = start + 1; i < lines.length && !/^ {0,2}\S/.test(lines[i]); i += 1) block.push(lines[i]);
  return block;
}
function buildTarget(relative: string, service: string): string | null {
  for (const line of serviceBlock(relative, service)) {
    const target = /^\s+target:\s*(\S+)/.exec(line);
    if (target) return target[1];
  }
  return null;
}
for (const file of ['infra/compose.onprem.yml', 'infra/compose.qa.yml', 'infra/compose.prod.yml']) {
  const block = serviceBlock(file, 'api');
  assert.ok(block.some((line) => /^\s+image:\s*ghcr\.io\/kanap-hq\/kadratis-api:\$\{KANAP_VERSION:-/.test(line)), `${file} pulls the published API image`);
  assert.ok(!block.some((line) => /^\s+build:/.test(line)), `${file} builds nothing`);
}
assert.equal(buildTarget('infra/compose.onprem.build.yml', 'api'), 'runtime', 'the build overlay builds the runtime stage');
assert.equal(buildTarget('infra/compose.onprem.build.yml', 'tools'), 'dev', 'the build overlay builds the dev stage for the tools image');
assert.equal(buildTarget('infra/docker-compose.example.yml', 'api'), 'dev', 'the development compose file builds the dev stage');

// Dependencies are installed without their install scripts, in the images and in CI. A package that
// needs its own on Linux (`hasInstallScript`) is rebuilt by name right after the backend install.
function packagesWithInstallScript(lockfile: string): string[] {
  const packages: Record<string, { hasInstallScript?: boolean; os?: string[] }> = JSON.parse(read(lockfile)).packages;
  return Object.entries(packages)
    .filter(([, entry]) => entry.hasInstallScript && (!entry.os || entry.os.includes('linux')))
    .map(([key]) => key.replace(/^.*node_modules\//, ''));
}
for (const file of [...DOCKERFILES, '.github/workflows/ci.yml']) {
  const installs = read(file).split('\n').filter((line) => /^\s*(?:RUN|run:)\s.*\bnpm ci\b/.test(line));
  assert.ok(installs.length > 0, `${file} installs dependencies`);
  for (const line of installs) assert.match(line, /\bnpm ci --ignore-scripts\b/, `${file}: ${line.trim()}`);
}
const rebuilt = `npm ci --ignore-scripts && npm rebuild ${packagesWithInstallScript('backend/package-lock.json').join(' ')}`;
assert.ok(apiDockerfile.includes(`RUN ${rebuilt}\n`), `backend/Dockerfile runs: ${rebuilt}`);
assert.equal(read('.github/workflows/ci.yml').split(`run: ${rebuilt}\n`).length - 1, 2, `both backend installs of ci.yml run: ${rebuilt}`);
for (const lockfile of ['frontend/package-lock.json', 'marketing/web/package-lock.json']) {
  assert.deepEqual(packagesWithInstallScript(lockfile), [], `${lockfile}: no package needs its install script`);
}

console.log('container-images.spec: ok');
