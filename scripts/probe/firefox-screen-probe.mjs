// TEMPORARY PROBE, never merged. Run in place of the browser tests on a pull request's own runner, to learn what a
// headed Firefox does on GitHub's machines on the shared screen, through #1540's script and through the new script.
import { spawn, spawnSync } from 'node:child_process';

const shard = Number(process.env.SHARD ?? '1');
const summary = [];

function step(title, command, env = {}) {
  console.log(`\n\n########## ${title}\n$ ${command}`);
  const started = Date.now();
  const run = spawnSync('bash', ['-c', command], { stdio: 'inherit', env: { ...process.env, ...env } });
  const line = `${title}: exit ${run.status} in ${Math.round((Date.now() - started) / 1000)} s`;
  console.log(`########## ${line}`);
  summary.push(line);
  return run.status;
}

step(
  'facts',
  [
    'lsb_release -ds',
    'uname -r',
    'dpkg-query -W xvfb xauth 2>&1',
    'ls -l /usr/bin/xvfb-run /usr/bin/Xvfb',
    'file -L /usr/bin/xvfb-run',
    'echo "DISPLAY=${DISPLAY:-unset}"',
    'ls -la /tmp/.X11-unix 2>&1',
    'command -v xdpyinfo mcookie xauth',
  ].join('; '),
);
if (shard === 1) step('the text of xvfb-run', 'if file -L /usr/bin/xvfb-run | grep -q text; then cat /usr/bin/xvfb-run; else xvfb-run --help 2>&1 | head -40; fi');
step('what xvfb-run passes on', 'xvfb-run -a scripts/probe/show-fds.sh one two 3</dev/null 4>/dev/null');
step('what a nested xvfb-run passes on', 'xvfb-run -a xvfb-run -a scripts/probe/show-fds.sh one two 3</dev/null 4>/dev/null');
step(
  'what the new script passes on, nested',
  'xvfb-run -a scripts/firefox-own-display.sh one two 3</dev/null 4>/dev/null',
  { CUEORY_REAL_BROWSER: `${process.cwd()}/scripts/probe/show-fds.sh` },
);

step('install firefox', 'npx playwright install --with-deps firefox');
step('build with lesson drafts', 'env -u GITHUB_EVENT_NAME -u GITHUB_BASE_REF -u GITHUB_REF CUEORY_ANATOMY_DRAFTS=1 npm run build >/tmp/probe-build.log 2>&1 || tail -40 /tmp/probe-build.log');

const server = spawn('npx', ['astro', 'preview', '--port', '4322', '--ignore-lock'], { stdio: 'ignore', detached: true });
step('wait for the preview server', 'for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:4322/ && echo "up after $i s" && exit 0; sleep 1; done; exit 1');

const engine = { ALL_ENGINES: '1', HEADED_FIREFOX: '1' };
const firefox = 'xvfb-run -a npx playwright test -c playwright.probe.config.ts --project=firefox-desktop --workers=2';
const holds =
  'tests/e2e/anatomy-lab-turn-centre.spec.ts:59 tests/e2e/anatomy-lab-full-page.spec.ts:288 tests/e2e/vial-platter.spec.ts:76 tests/e2e/tachyyy-mode.spec.ts:31';

if (shard === 1) step('V1: through the xvfb-run script of #1540', `${firefox} tests/e2e/tachyyy-mode.spec.ts:31`, { ...engine, PROBE_MODE: 'xvfb-run' });
step('V0: shared screen, as before', `${firefox} ${holds} --repeat-each=8`, { ...engine, PROBE_MODE: 'shared' });
step('V2: own screen, the new script', `${firefox} ${holds} --repeat-each=8`, { ...engine, PROBE_MODE: 'own' });
step(`V2 sample: own screen, part ${shard} of 24 of the whole Firefox project`, `${firefox} --shard=${shard}/24 --retries=1`, { ...engine, PROBE_MODE: 'own' });
step('X servers left over', 'pgrep -a Xvfb || echo none; ls /tmp/.X11-unix 2>&1');

try {
  process.kill(-server.pid, 'SIGTERM');
} catch {
  // The server had already gone.
}
console.log(`\n\n########## SUMMARY (part ${shard})\n${summary.join('\n')}`);
