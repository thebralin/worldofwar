// Очередь партий обкатки: не больше N одновременно (ноутбук владельца), низкий приоритет (nice).
// node tools/soak/batch.mjs <папка> <параллельно> <сценарий:лет:зерно-от:зерно-до> ...
// пример: node tools/soak/batch.mjs out/r1 3 264bc:450:1:6 1100:350:1:6 1914:150:1:6
// пятое поле — страна «пассивного игрока» (SOAK_PLAYER): 264bc:450:1:6:rome; rome+ — игрок принимает предложения мира от ИИ
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, par = '3', ...specs] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const root = join(import.meta.dirname, '../..');
const tsx = join(root, 'node_modules/.bin/tsx');
const jobs = [];
// чередуем сценарии, чтобы тяжёлые поздние эпохи не шли все разом
const lists = specs.map((s) => { const [sc, years, a, b, player = ''] = s.split(':'); const l = []; for (let k = +a; k <= +b; k++) l.push({ sc, years: +years, seed: k, player }); return l; });
for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) jobs.push(l[i]);
const log = join(dir, 'batch.log');
let running = 0, next = 0, done = 0;
const t0 = Date.now();
function launch() {
  while (running < +par && next < jobs.length) {
    const j = jobs[next++];
    const out = join(dir, `${j.sc}-${j.seed}${j.player ? '-' + j.player.replace('+', '-acc') : ''}.json`);
    if (existsSync(out)) { done++; continue; }
    running++;
    const p = spawn('nice', ['-n', '10', tsx, join(root, 'tools/soak/soak.ts'), j.sc, String(j.seed), String(j.years), out], { cwd: root, env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=1500', SOAK_PLAYER: j.player.replace('+', ''), SOAK_ACCEPT: j.player.endsWith('+') ? '1' : '' } });
    let tail = '';
    p.stdout.on('data', (d) => { tail += d; });
    p.stderr.on('data', (d) => { tail += d; });
    p.on('close', (code) => {
      running--; done++;
      const line = `[${((Date.now() - t0) / 60000).toFixed(1)} мин] ${done}/${jobs.length} ${j.sc}#${j.seed} код ${code}: ${tail.trim().split('\n').slice(-3).join(' | ')}`;
      console.log(line); appendFileSync(log, line + '\n');
      launch();
      if (running === 0 && next >= jobs.length) console.log('ВСЁ');
    });
  }
}
launch();
