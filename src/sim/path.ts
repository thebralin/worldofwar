// Поиск пути (A* с бинарной кучей): армии — по суше и проливам, флот — по морским зонам (links).
import type { MapData } from '../data/types';

/**
 * Нижняя оценка стоимости пути армии на пиксель карты (тиков): меньше любой реальной цены перехода
 * (3 тика на 30 px × степь 0.8 × только конница 0.7 / скорость +50% ≈ 0.037; берём с запасом)
 * — тогда A* находит тот же путь, что Дейкстра, но быстрее.
 */
export const LAND_TICKS_PER_PX = 0.0245;

export function findPath(
  map: MapData,
  from: number,
  to: number,
  canEnter: (pid: number) => boolean,
  cost: (from: number, to: number) => number,
  /** соседи для перехода; по умолчанию — суша и проливы */
  links?: (pid: number) => number[],
  /** оценка остатка пути на пиксель (0 — обычная Дейкстра) */
  perPx = links ? 0 : LAND_TICKS_PER_PX,
  /** предел просмотренных провинций: недостижимая цель иначе заставляет обойти весь материк */
  maxVisited = 6000,
): number[] | null {
  if (from === to) return [];
  if (!canEnter(to)) return null;
  const goal = map.provinces[to - 1];
  const h = (p: number) => {
    if (!perPx) return 0;
    const q = map.provinces[p - 1];
    let dx = Math.abs(q.x - goal.x); dx = Math.min(dx, map.width - dx); // карта замкнута по долготе
    return Math.hypot(dx, q.y - goal.y) * perPx;
  };
  const dist = new Map<number, number>([[from, 0]]);
  const prev = new Map<number, number>();
  const heap: [number, number][] = [[h(from), from]];
  const push = (d: number, p: number) => {
    heap.push([d, p]);
    let i = heap.length - 1;
    while (i > 0) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; }
  };
  const pop = (): [number, number] => {
    const top = heap[0]; const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last; let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; }
    }
    return top;
  };
  let visited = 0;
  const closed = new Set<number>();
  while (heap.length) {
    const [, p] = pop();
    if (closed.has(p)) continue;
    closed.add(p);
    if (p === to) break;
    if (++visited > maxVisited) return null;
    const d = dist.get(p)!;
    const pr = map.provinces[p - 1];
    const next = links ? links(p) : pr.straits ? pr.neighbors.concat(pr.straits) : pr.neighbors;
    for (const n of next) {
      if (!links && n > map.landCount) continue; // армии — только по суше
      if (closed.has(n) || (n !== to && !canEnter(n))) continue;
      const nd = d + cost(p, n);
      if (nd < (dist.get(n) ?? Infinity)) { dist.set(n, nd); prev.set(n, p); push(nd + h(n), n); }
    }
  }
  if (!prev.has(to)) return null;
  const path: number[] = [];
  for (let p = to; p !== from; p = prev.get(p)!) path.push(p);
  return path.reverse();
}
