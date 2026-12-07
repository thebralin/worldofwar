// Флаги стран: у каждой — свой узор (полосы, крест, диск…), чтобы страны не путались.
// Узор выбирается детерминированно по id страны; для части стран задан вручную.

export type FlagKind = 'band' | 'vtri' | 'htri' | 'cross' | 'disc' | 'diag' | 'border' | 'halves' | 'chevron' | 'quarter';
export interface FlagDesign { kind: FlagKind; main: string; second: string }

const SECONDS = ['#e7c25a', '#f2efe6', '#1c1c1c', '#7a1f1f', '#1f3a6b', '#2f6b3a'];
const KINDS: FlagKind[] = ['vtri', 'htri', 'cross', 'disc', 'diag', 'border', 'halves', 'chevron', 'quarter', 'band'];

const PRESET: Record<string, { kind: FlagKind; second: string }> = {
  rome: { kind: 'band', second: '#e7c25a' },
  carthage: { kind: 'disc', second: '#e7c25a' },
  macedon: { kind: 'disc', second: '#f2efe6' },
  egypt: { kind: 'htri', second: '#1f3a6b' },
  seleucid: { kind: 'chevron', second: '#e7c25a' },
};

function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function lum(hex: string) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

const cache = new Map<string, FlagDesign>();
export function flagDesign(cid: string, color: string): FlagDesign {
  const key = cid + color;
  const hit = cache.get(key);
  if (hit) return hit;
  const h = hash(cid);
  const pre = PRESET[cid];
  let second = pre?.second ?? SECONDS[(h >>> 4) % SECONDS.length];
  // второй цвет должен заметно отличаться по яркости
  if (Math.abs(lum(second) - lum(color)) < 60) second = lum(color) > 128 ? '#1c1c1c' : '#f2efe6';
  const d: FlagDesign = { kind: pre?.kind ?? KINDS[h % KINDS.length], main: color, second };
  cache.set(key, d);
  return d;
}

/** Нарисовать флаг на холсте (плашки армий) */
export function drawFlag(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, d: FlagDesign) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = d.main; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = d.second;
  switch (d.kind) {
    case 'band': ctx.fillRect(x, y + h * 0.4, w, h * 0.2); break;
    case 'vtri': ctx.fillRect(x + w / 3, y, w / 3, h); break;
    case 'htri': ctx.fillRect(x, y + h / 3, w, h / 3); break;
    case 'cross': ctx.fillRect(x + w * 0.3, y, w * 0.16, h); ctx.fillRect(x, y + h * 0.42, w, h * 0.16); break;
    case 'disc': ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, h * 0.28, 0, Math.PI * 2); ctx.fill(); break;
    case 'diag': ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h); ctx.fill(); break;
    case 'border': ctx.fillRect(x, y, w, h); ctx.fillStyle = d.main; ctx.fillRect(x + w * 0.15, y + h * 0.2, w * 0.7, h * 0.6); break;
    case 'halves': ctx.fillRect(x, y + h / 2, w, h / 2); break;
    case 'chevron': ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w * 0.45, y + h / 2); ctx.lineTo(x, y + h); ctx.fill(); break;
    case 'quarter': ctx.fillRect(x, y, w / 2, h / 2); ctx.fillRect(x + w / 2, y + h / 2, w / 2, h / 2); break;
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

/** Тот же флаг как SVG-элементы (в координатах 54×36) */
export function flagShapes(d: FlagDesign): { tag: 'rect' | 'circle' | 'path'; attrs: Record<string, string | number> }[] {
  const W = 54, H = 36, s = d.second;
  const r = (x: number, y: number, w: number, h: number, fill = s) => ({ tag: 'rect' as const, attrs: { x, y, width: w, height: h, fill } });
  switch (d.kind) {
    case 'band': return [r(0, H * 0.4, W, H * 0.2)];
    case 'vtri': return [r(W / 3, 0, W / 3, H)];
    case 'htri': return [r(0, H / 3, W, H / 3)];
    case 'cross': return [r(W * 0.3, 0, W * 0.16, H), r(0, H * 0.42, W, H * 0.16)];
    case 'disc': return [{ tag: 'circle', attrs: { cx: W / 2, cy: H / 2, r: H * 0.28, fill: s } }];
    case 'diag': return [{ tag: 'path', attrs: { d: `M0 ${H}L${W} 0L${W} ${H}Z`, fill: s } }];
    case 'border': return [r(0, 0, W, H), r(W * 0.15, H * 0.2, W * 0.7, H * 0.6, d.main)];
    case 'halves': return [r(0, H / 2, W, H / 2)];
    case 'chevron': return [{ tag: 'path', attrs: { d: `M0 0L${W * 0.45} ${H / 2}L0 ${H}Z`, fill: s } }];
    case 'quarter': return [r(0, 0, W / 2, H / 2), r(W / 2, H / 2, W / 2, H / 2)];
  }
}
