// Measures how long `turbo watch dev` takes to restart a task after an edit to a tracked file,
// when the task writes many git-ignored files on start. See README.md.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const VERSIONS = (process.env.TURBO ?? '2.10.5,2.11.17-canary.2').split(',');
const FILE_COUNTS = (process.env.FILES ?? '0,10000').split(',').map(Number); // ignored files per start
const CHECKOUTS = (process.env.CHECKOUTS ?? 'main,linked').split(',');
const TRIALS = Number(process.env.TRIALS ?? 3);
const PACKAGES = Number(process.env.PACKAGES ?? 120); // generated, 50 tracked files each
const TIMEOUT = 60_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const run = (cwd, command, ...args) => execFileSync(command, args, { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });

// A copy of this repo with enough tracked files to make hashing visible, and a linked worktree of it.
const temp = mkdtempSync(path.join(tmpdir(), 'turbo-watch-rescan-'));
const main = path.join(temp, 'main');
const linked = path.join(temp, 'linked');
for (const entry of ['apps', 'package.json', 'turbo.json', '.gitignore', '.npmrc'])
  cpSync(path.join(root, entry), path.join(main, entry), { recursive: true, filter: (file) => !/node_modules|dist|\.turbo/.test(file) });
for (let i = 0; i < PACKAGES; i++) {
  const dir = path.join(main, `packages/generated-${i}`);
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: `generated-${i}`, version: '0.0.0' }));
  for (let j = 0; j < 49; j++) writeFileSync(path.join(dir, `src/${j}.js`), `export default '${i}-${j}';\n`.repeat(100));
}
run(main, 'npm', 'install', '--no-audit', '--no-fund');
run(main, 'git', 'init');
run(main, 'git', 'add', '-A');
run(main, 'git', '-c', 'user.name=repro', '-c', 'user.email=repro@example.com', 'commit', '-m', 'repro');
run(main, 'git', 'worktree', 'add', '--detach', linked);

async function trial(cwd, files) {
  let output = '';
  const turbo = spawn(path.join(cwd, 'node_modules/.bin/turbo'), ['watch', 'dev', '--ui=stream'], {
    cwd,
    detached: true,
    env: { ...process.env, FILES: String(files) },
  });
  turbo.stdout.on('data', (data) => (output += data));
  turbo.stderr.on('data', (data) => (output += data));
  const exited = () => turbo.exitCode !== null || turbo.signalCode !== null;
  const starts = () => output.split('dev task started').length - 1;
  const waitForStart = async (count) => {
    const begin = Date.now();
    while (starts() < count && !exited() && Date.now() - begin < TIMEOUT) await sleep(10);
    if (exited()) return 'turbo exited';
    return starts() >= count ? `${((Date.now() - begin) / 1000).toFixed(1)} s` : `none in ${TIMEOUT / 1000} s`;
  };
  await waitForStart(1);
  await sleep(1000);
  const restarts = [];
  for (let i = 0; i < 2; i++) {
    const before = starts();
    appendFileSync(path.join(cwd, 'apps/app-a/src/index.js'), `// ${Date.now()}\n`);
    restarts.push(await waitForStart(before + 1));
    await sleep(1000);
  }
  if (exited()) console.error(`turbo exited (${turbo.exitCode ?? turbo.signalCode}):\n${output.slice(-1500)}`);
  else {
    process.kill(-turbo.pid, 'SIGINT');
    await new Promise((resolve) => turbo.on('exit', resolve));
  }
  run(cwd, 'git', 'checkout', '--', 'apps');
  rmSync(path.join(cwd, 'apps/app-a/dist'), { recursive: true, force: true });
  await sleep(5000); // let the file events of the cleanup settle
  return { restarts, rescans: output.split('requires a full rescan').length - 1 };
}

console.log('| turbo | checkout | ignored files | restart after 1st edit | after 2nd edit | "full rescan" lines |');
console.log('| --- | --- | --- | --- | --- | --- |');
try {
  for (const version of VERSIONS) {
    for (const cwd of [main, linked]) run(cwd, 'npm', 'install', '--no-audit', '--no-fund', '--no-save', `turbo@${version}`);
    await sleep(5000); // let the file events of the install settle
    const installed = run(main, path.join(main, 'node_modules/.bin/turbo'), '--version').trim();
    for (const files of FILE_COUNTS)
      for (const [name, cwd] of [['main', main], ['linked', linked]].filter(([name]) => CHECKOUTS.includes(name)))
        for (let i = 0; i < TRIALS; i++) {
          const { restarts, rescans } = await trial(cwd, files);
          console.log(`| ${installed} | ${name} | ${files} | ${restarts.join(' | ')} | ${rescans} |`);
        }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
