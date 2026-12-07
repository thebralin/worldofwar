// Генерация фоновой музыки через Lyria (API из .env: GEMINI_API_KEY, MUSIC_API_URL).
// Запуск: node scripts/gen-music.mjs [id ...]   — без аргументов генерирует всё недостающее.
// Готовые файлы — public/audio/music/<id>.mp3; манифест обновляется сам (public/audio/manifest.json).
import { existsSync, readFileSync, writeFileSync, mkdirSync, statSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Lyria отдаёт ~190 кбит/с — для фоновой музыки в репозитории хватит 112 (вдвое меньше файл). Нет ffmpeg — оставляем как есть */
function compress(file) {
  const tmp = file.replace(/\.mp3$/, '.tmp.mp3');
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-codec:a', 'libmp3lame', '-b:a', '112k', tmp]);
    renameSync(tmp, file);
  } catch { /* ffmpeg недоступен */ }
}
if (process.argv[2] === '--compress') {
  for (const f of process.argv.slice(3)) compress(f);
  process.exit(0);
}

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);
const KEY = env.GEMINI_API_KEY, URL_ = env.MUSIC_API_URL, MODEL = env.MUSIC_MODEL || 'music-pro';
if (!KEY || !URL_) { console.error('Нет GEMINI_API_KEY / MUSIC_API_URL в .env'); process.exit(1); }

const BASE = 'Instrumental only, no vocals, no lyrics. Background soundtrack for a grand strategy video game, loopable, steady mood, no sudden loud hits.';
// eras: 1 Античность, 2 Средневековье, 3 Порох, 4 Индустриальная, 5 Мировые войны, 6 Современность
export const TRACKS = [
  { id: 'e1-peace-1', eras: [1], mood: 'peace', title: 'Мраморный форум', p: 'Ancient Mediterranean empire at peace: lyre, aulos, frame drum, warm strings, calm and majestic.' },
  { id: 'e1-peace-2', eras: [1], mood: 'peace', title: 'Дороги империи', p: 'Ancient world journey: harp, low drone, soft hand percussion, wooden flute, contemplative.' },
  { id: 'e1-war-1', eras: [1, 2], mood: 'war', title: 'Легионы', p: 'Ancient war march: heavy war drums, low brass horns, tense strings, determined, marching tempo.' },
  { id: 'e2-peace-1', eras: [2], mood: 'peace', title: 'Хроники королевства', p: 'Medieval kingdom at peace: lute, recorder, hurdy-gurdy, light percussion, pastoral and noble.' },
  { id: 'e2-peace-2', eras: [2], mood: 'peace', title: 'Монастырь', p: 'Medieval chant-like instrumental: organ drone, strings, bells far away, serene and solemn.' },
  { id: 'e3-peace-1', eras: [3], mood: 'peace', title: 'Эпоха открытий', p: 'Baroque age of exploration: harpsichord, string ensemble, oboe, elegant and adventurous.' },
  { id: 'e3-war-1', eras: [3, 4], mood: 'war', title: 'Линейная пехота', p: 'Napoleonic era battle music: snare drums, fifes, brass, full orchestra, heroic and tense.' },
  { id: 'e4-peace-1', eras: [4], mood: 'peace', title: 'Век пара', p: 'Industrial revolution 19th century: romantic orchestra, piano, strings, hopeful and grand.' },
  { id: 'e5-peace-1', eras: [5], mood: 'peace', title: 'Между войнами', p: 'Early 20th century interwar: melancholic orchestral strings, solo piano, muted brass, uneasy calm.' },
  { id: 'e5-war-1', eras: [5], mood: 'war', title: 'Фронт', p: 'World war era: dark orchestral march, timpani, low brass, snare, grim and dramatic.' },
  { id: 'e6-peace-1', eras: [6], mood: 'peace', title: 'Глобальный мир', p: 'Modern geopolitics: ambient orchestral hybrid, soft synth pads, piano, strings, thoughtful.' },
  { id: 'e6-war-1', eras: [6], mood: 'war', title: 'Холодный расчёт', p: 'Modern military thriller: hybrid orchestral, pulsing synth bass, taiko, tense strings.' },
];

const dir = new URL('../public/audio/music/', import.meta.url);
mkdirSync(dir, { recursive: true });
const want = process.argv.slice(2);
const todo = TRACKS.filter((t) => (want.length ? want.includes(t.id) : !existsSync(new URL(`${t.id}.mp3`, dir))));

for (const t of todo) {
  process.stdout.write(`${t.id} (${MODEL})… `);
  try {
    const r = await fetch(URL_, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: `${t.p} ${BASE}` }] }),
      signal: AbortSignal.timeout(300_000),
    });
    const txt = await r.text();
    let j; try { j = JSON.parse(txt); } catch { j = null; }
    const audio = j?.audio || j?.choices?.[0]?.message?.audio?.data;
    if (!r.ok || !audio) { console.log(`ошибка ${r.status}: ${txt.slice(0, 300)}`); if (r.status === 429 || r.status === 402) break; continue; }
    const b64 = audio.replace(/^data:[^,]*,/, '');
    const out = fileURLToPath(new URL(`${t.id}.mp3`, dir));
    writeFileSync(out, Buffer.from(b64, 'base64'));
    compress(out);
    console.log(`ок, ${Math.round(statSync(out).size / 1024)} КБ`);
  } catch (e) { console.log(`ошибка: ${e.message}`); }
}

// манифест: все треки, файлы которых есть
const manPath = new URL('../public/audio/manifest.json', import.meta.url);
const man = existsSync(manPath) ? JSON.parse(readFileSync(manPath, 'utf8')) : { sfx: {} };
man.music = TRACKS.filter((t) => existsSync(new URL(`${t.id}.mp3`, dir)))
  .map((t) => ({ file: `music/${t.id}.mp3`, eras: t.eras, mood: t.mood, title: t.title }));
writeFileSync(manPath, JSON.stringify(man, null, 2) + '\n');
console.log(`в манифесте треков: ${man.music.length}`);
