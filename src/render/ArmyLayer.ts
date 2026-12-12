import type { Camera } from './Camera';
import { UNIT_CLASSES, type AirWing, type Army, type Battle, type Corps, type Fleet, type ProvinceDef, type Siege, type UnitClass } from '../data/types';
import { drawFlag, flagDesign } from '../ui/flags';
import { PER_UNIT, UNIT_ICON, perClass, sumMen } from '../data/units';
import { sumShips } from '../data/ships';
import { Models } from './Models';
import type { ModelId } from './modelAtlas';

const INF_LIKE: UnitClass[] = ['inf', 'pike', 'archer', 'mountain', 'para'];
/** Модель армии (ночь на 12-е): по главному роду войск и его поколению; второе — орудие поддержки, если его заметно */
export function armyModels(a: Army): { main: ModelId; support: ModelId | null } {
  let inf = 0, cav = 0, rng = 0, ig = 0;
  for (const c of INF_LIKE) { const m = a.men[c] ?? 0; inf += m; ig = Math.max(ig, m > 0 ? a.gen?.[c] ?? 1 : 0); }
  cav = a.men.cav ?? 0; rng = a.men.ranged ?? 0;
  const g = (c: UnitClass) => Math.round(a.gen?.[c] ?? 1);
  const gun: ModelId = Math.max(g('ranged'), Math.round(ig)) <= 2 ? 'catapult' : 'cannon'; // в 1914 у малых стран старое поколение орудий — не катапульта же
  const total = inf + cav + rng || 1;
  let main: ModelId;
  if (cav > inf && cav >= rng) main = g('cav') <= 4 ? 'cavalry' : 'tank';
  else if (rng > inf && rng > cav) main = gun;
  else { const k = Math.round(ig || 1); main = k <= 2 ? 'soldier_ancient' : k <= 4 ? 'soldier_musket' : 'soldier_modern'; }
  const support = main !== gun && rng / total >= 0.12 ? gun : null;
  return { main, support };
}
export function fleetModel(f: Fleet): ModelId {
  let g = 1;
  for (const [c, n] of Object.entries(f.ships)) if (n > 0) g = Math.max(g, (f.gen as Record<string, number>)[c] ?? 1);
  g = Math.round(g);
  return g <= 2 ? 'galley' : g === 3 ? 'sailship' : 'warship';
}

// Иконки классов войск (те же контуры, что в интерфейсе), рисуются на плашке армии
// по имени иконки ветки (BRANCHES[ветка].icon)
const ICON_PATH: Record<string, Path2D> = {
  shield: new Path2D('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'),
  horse: new Path2D('M5 20l2-6-2-3 4-6 7 1 3 4-2 2-3-1-1 3 2 6'),
  cat: new Path2D('M4 20h16M7 20l3-8h4l3 8M10 12L6 5M5 5h3'),
  spear: new Path2D('M12 2l2.5 5h-5zM12 7v15M8.5 19h7'),
  bow: new Path2D('M7 3c6 3 6 15 0 18M7 3v18M4 12h15M16 9l3 3-3 3'),
  peak: new Path2D('M3 20l6-11 4 6 3-4 5 9z'),
  para: new Path2D('M3 11a9 7 0 0 1 18 0zM3 11l9 8 9-8M12 11v8M9 21h6'),
};
const ICON: Record<UnitClass, Path2D> = perClass((c) => ICON_PATH[UNIT_ICON[c]] ?? ICON_PATH.shield);
const PLANE = new Path2D('M12 2v20M3 12l9-3 9 3M8 20l4-2 4 2');
const SHIP = new Path2D('M3 15h18l-3 5H6zM12 3v12M12 4l6 8h-6');
const MEN = new Path2D('M12 4a3 3 0 1 0 0.01 0M6 21v-4a6 6 0 0 1 12 0v4');
const unitsText = (men: number, c: UnitClass) => {
  const u = men / PER_UNIT[c];
  return u >= 1 ? String(Math.round(u)) : u.toFixed(1).replace('.', ',');
};

/**
 * Цвета своих корпусов (плейтест 5: «непонятно, кто куда идёт»): у каждого корпуса свой цвет —
 * им рисуются маршруты его армий, цель и область приказа. Красный и жёлтый заняты фронтом и выделением.
 */
export const CORPS_COLORS = ['#5ec8ff', '#c39bff', '#7ee787', '#ff9f43', '#ff79d8', '#4de3c8', '#e8eef4', '#a3b8ff'];
export function corpsColor(corps: Corps[], k: Corps): string {
  const own = corps.filter((x) => x.owner === k.owner).sort((a, b) => a.id - b.id);
  return CORPS_COLORS[Math.max(0, own.indexOf(k)) % CORPS_COLORS.length];
}

export interface HitRect { id: number; x: number; y: number; w: number; h: number }
export type Relation = 'own' | 'enemy' | 'other';

export interface ArmyDrawState {
  armies: Army[];
  battles: Battle[];
  sieges: Siege[];
  cities: number[];
  fleets: Fleet[];
  /** уровень города 1..5 — размер значка */
  cityLevels: Record<number, number>;
  /** закладки новых городов */
  founding: { province: number }[];
  /** авиация (фаза 5): эскадрильи на аэродромах и бомбимые города */
  airWings?: AirWing[];
  bombed?: Record<number, number>;
  /** заражение после ядерного удара: провинция → сила 0..1 (sim/nuclear.ts) */
  fallout?: Record<number, number>;
}

export interface ArmyDrawOpts {
  colors: Map<string, string>;
  capitals: Set<number>;
  selected: number;
  /** выбранный флот (id) */
  selectedFleet: number;
  player: string | null;
  pending: number;
  elapsedTicks: number;
  /** масштаб интерфейса (плашки, значки) */
  scale: number;
  relation: (owner: string) => Relation;
  /** мульти-выделение своих армий */
  multi: Set<number>;
  /** корпуса игрока: линии фронтов и цели приказов */
  corps: Corps[];
  controller: (pid: number) => string | null;
  /** очередь освоения игрока: провинции и прогресс 0..1 (sim/colonies.ts) */
  settle: { queue: number[]; progress: Record<number, number> };
  /** туман войны: армии, недавно ушедшие из вида — рисуются бледно (без выбора) */
  ghosts: Army[];
  /** рисуемый участок фронта или стрелка (провинции по порядку) */
  drawPath: { kind: 'drawFront' | 'arrow'; path: number[] } | null;
  /** 3D-модели на карте (настройка «Модели на карте», по умолчанию — да) */
  models?: boolean;
  /** столица → страна (цвет замка) */
  capitalOf?: Map<number, string>;
}

/** Города, армии, пути, бои и осады поверх карты (стиль D). */
export class ArmyLayer {
  hits: HitRect[] = [];
  /** модели карты (атлас грузится асинхронно; пока не загружен — всё как раньше) */
  readonly models = new Models();

  constructor(private provinces: ProvinceDef[], private mapW: number) {}

  /** Модели видны: включены, атлас загружен и карта не слишком отдалена */
  private useModels(cam: Camera, o: ArmyDrawOpts) { return o.models !== false && this.models.ready && cam.zoom >= 0.45; }
  /** Масштаб модели от приближения: издалека — мельче, вблизи — чуть крупнее */
  private modelK(cam: Camera) { return Math.min(1.15, Math.max(0.7, 0.55 + cam.zoom * 0.3)); }

  draw(ctx: CanvasRenderingContext2D, cam: Camera, st: ArmyDrawState, o: ArmyDrawOpts) {
    this.hits = [];
    const S = o.scale;
    const compact = cam.zoom < 0.45;

    const useModels = this.useModels(cam, o), mk = this.modelK(cam), now = performance.now();
    this.drawCities(ctx, cam, st, o.capitals, S, useModels ? o : null);
    if (st.fallout) this.drawFallout(ctx, cam, st.fallout, S);
    if (st.airWings?.length || (st.bombed && Object.keys(st.bombed).length)) this.drawAir(ctx, cam, st, o, S);
    this.drawSettle(ctx, cam, o);
    this.drawCorps(ctx, cam, o);

    // позиции армий
    const stack = new Map<number, number>();
    const pos = new Map<number, [number, number]>();
    /** армии, над плашкой которых рисуется модель: идущие и верхние в стопке */
    const modelTop = new Set<number>();
    /** куда смотрит модель: смещение к следующей провинции пути */
    const heading = new Map<number, [number, number]>();
    for (const a of st.armies) {
      const p = this.provinces[a.province - 1];
      let x = p.x, y = p.y;
      if (a.path.length && !a.inBattle) {
        // плавно: прогресс из снимка + сколько тиков прошло с тех пор
        const prog = Math.min(0.97, a.progress + o.elapsedTicks / Math.max(1, a.stepTicks));
        const n = this.provinces[a.path[0] - 1];
        let dx = n.x - p.x; dx -= Math.round(dx / this.mapW) * this.mapW;
        x += dx * prog; y += (n.y - p.y) * prog;
        modelTop.add(a.id); heading.set(a.id, [dx, n.y - p.y]);
      } else {
        const k = stack.get(a.province) ?? 0;
        if (!k) modelTop.add(a.id);
        stack.set(a.province, k + 1);
        y += (k * 26 * S) / cam.zoom;
      }
      pos.set(a.id, [x, y]);
    }

    // пути армий игрока. Армии корпусов — цветом своего корпуса, с тёмной обводкой и точкой назначения:
    // после приказа «наступать/оборонять» видно, какая армия куда идёт (плейтест 5)
    const corpsOf = new Map<number, string>();
    for (const k of o.corps) if (k.owner === o.player) { const c = corpsColor(o.corps, k); for (const id of k.armies) corpsOf.set(id, c); }
    for (const a of st.armies) {
      if (!a.path.length || (a.owner !== o.player && a.id !== o.selected)) continue;
      const [x0, y0] = pos.get(a.id)!;
      const pts: [number, number][] = [cam.mapToScreen(x0, y0)];
      for (const pid of a.path) { const p = this.provinces[pid - 1]; pts.push(cam.mapToScreen(p.x, p.y)); }
      for (let i = 1; i < pts.length; i++) {
        let dx = pts[i][0] - pts[i - 1][0];
        const wpx = this.mapW * cam.zoom;
        if (Math.abs(dx) > wpx / 2) { dx -= Math.sign(dx) * wpx; pts[i] = [pts[i - 1][0] + dx, pts[i][1]]; }
      }
      const kc = corpsOf.get(a.id);
      const sel = a.id === o.selected || o.multi.has(a.id);
      const col = kc ?? (sel ? '#ffd34d' : 'rgba(255,211,77,0.55)');
      const lw = (kc ? (sel ? 3.2 : 2.6) : sel ? 2.5 : 1.8) * S;
      ctx.save();
      ctx.lineJoin = 'round';
      if (kc) {
        // подложка, чтобы линия читалась на любой заливке
        ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = lw + 2.5 * S;
        ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.setLineDash(kc ? [10 * S, 4 * S] : [7 * S, 5 * S]);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.setLineDash([]);
      const [ex, ey] = pts[pts.length - 1], [px, py] = pts[pts.length - 2];
      const ang = Math.atan2(ey - py, ex - px), al = (kc ? 14 : 12) * S;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - al * Math.cos(ang - 0.45), ey - al * Math.sin(ang - 0.45));
      ctx.lineTo(ex - al * Math.cos(ang + 0.45), ey - al * Math.sin(ang + 0.45));
      ctx.closePath();
      if (kc) { ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.stroke(); }
      ctx.fill();
      ctx.restore();
    }

    // осады — кольцо прогресса
    for (const s of st.sieges) {
      const p = this.provinces[s.province - 1];
      const [sx, sy] = cam.mapToScreen(p.x, p.y);
      const r = 10 * S, cy = sy - (useModels ? 58 * mk + 14 : 26) * S;
      ctx.save();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 5 * S;
      ctx.beginPath(); ctx.arc(sx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = o.colors.get(s.country) ?? '#fff'; ctx.lineWidth = 3 * S;
      ctx.beginPath(); ctx.arc(sx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.progress); ctx.stroke();
      ctx.restore();
    }

    // следы армий в тумане: бледный квадрат цвета страны со знаком «?»
    if (o.ghosts.length) {
      ctx.save();
      ctx.globalAlpha = 0.4;
      ctx.font = `700 ${Math.round(11 * S)}px "Roboto Condensed", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const a of o.ghosts) {
        const p = this.provinces[a.province - 1];
        const [sx, sy] = cam.mapToScreen(p.x, p.y);
        const r = 8 * S;
        ctx.fillStyle = '#000'; ctx.fillRect(sx - r - 1, sy - r - 1, 2 * r + 2, 2 * r + 2);
        ctx.fillStyle = o.colors.get(a.owner) ?? '#888'; ctx.fillRect(sx - r, sy - r, 2 * r, 2 * r);
        ctx.fillStyle = '#fff'; ctx.fillText('?', sx, sy + 0.5);
      }
      ctx.restore();
    }

    // модели армий: стоят на плашке; идущие — покачиваются в шаг, в бою — дрожат
    if (useModels) {
      const order = st.armies.filter((a) => modelTop.has(a.id)).map((a) => ({ a, sp: cam.mapToScreen(...pos.get(a.id)!) }))
        .sort((u, v) => u.sp[1] - v.sp[1]);
      // плашки всех армий на экране (примерно): модель, которая закрыла бы чужую плашку, не рисуется — в тесноте
      // (Европа 1914, стопки у границы) остаются только плашки (разгрузка, просьба владельца 2026-12-12)
      const chips = st.armies.map((a) => { const [x, y] = cam.mapToScreen(...pos.get(a.id)!); return { id: a.id, x, y }; });
      for (const { a, sp: [sx, sy] } of order) {
        if (sx < -80 || sx > cam.screenW + 80 || sy < -20 || sy > cam.screenH + 120) continue;
        const mh = Models.size('soldier_ancient', S) * mk * 0.72, mw = mh * 0.6;
        if (chips.some((c) => c.id !== a.id && Math.abs(c.x - sx) < mw + 45 * S && c.y < sy - 4 * S && c.y > sy - 11 * S - mh - 11 * S)) continue;
        const col = o.colors.get(a.owner) ?? '#888';
        const hd = heading.get(a.id);
        const dir = hd ? Models.dir(hd[0], hd[1]) : a.owner === o.player ? 7 : 5;
        const walk = !!hd && o.elapsedTicks > 0;
        const bob = walk ? Math.abs(Math.sin(now / 140 + a.id)) * 2.5 * S : 0;
        const shake = a.inBattle ? Math.sin(now / 45 + a.id) * 1.2 * S : 0;
        const gy = sy - 11 * S - 1;
        const { main, support } = armyModels(a);
        if (support) this.models.draw(ctx, support, dir, col, sx - 17 * S * mk + shake, gy - 6 * S, S, mk * 0.55, bob * 0.5);
        this.models.draw(ctx, main, dir, col, sx + (support ? 6 * S * mk : 0) + shake, gy, S, mk, bob);
      }
    }

    // плашки армий
    ctx.save();
    const fs = Math.round(13 * S);
    ctx.font = `700 ${fs}px "Roboto Condensed", sans-serif`;
    ctx.textBaseline = 'middle';
    for (const a of st.armies) {
      const [mx, my] = pos.get(a.id)!;
      const [sx, sy] = cam.mapToScreen(mx, my);
      if (sx < -120 || sx > cam.screenW + 120 || sy < -60 || sy > cam.screenH + 60) continue;
      const col = o.colors.get(a.owner) ?? '#888';
      const rel = o.relation(a.owner);
      if (compact) {
        const r = 6 * S;
        ctx.fillStyle = rel === 'own' ? '#fff' : rel === 'enemy' ? '#ff4d40' : '#000';
        ctx.fillRect(sx - r - 1.5, sy - r - 1.5, 2 * r + 3, 2 * r + 3);
        ctx.fillStyle = col; ctx.fillRect(sx - r, sy - r, 2 * r, 2 * r);
        if (a.id === o.selected || o.multi.has(a.id)) { ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2; ctx.strokeRect(sx - r - 4, sy - r - 4, 2 * r + 8, 2 * r + 8); }
        this.hits.push({ id: a.id, x: sx - r - 4, y: sy - r - 4, w: 2 * r + 8, h: 2 * r + 8 });
        continue;
      }
      // состав: иконка класса + число отрядов
      const parts = UNIT_CLASSES.filter((c) => a.men[c] >= 50).map((c) => ({ c, t: unitsText(a.men[c], c) }));
      const iconS = 13 * S, gap = 6 * S;
      let inner = 0;
      for (const pt of parts) inner += iconS + 2 * S + ctx.measureText(pt.t).width + gap;
      const fw = 22 * S, fh = 15 * S;
      const h = Math.round(22 * S), w = Math.round(fw + 8 * S + Math.max(24 * S, inner));
      const x = Math.round(sx - w / 2), y = Math.round(sy - h / 2);
      // рамка: своя — белая, враг (война) — красная, прочие — тёмная
      const frame = rel === 'own' ? '#f5f5f5' : rel === 'enemy' ? '#ff4d40' : '#000';
      if (a.id === o.selected || a.id === o.pending || o.multi.has(a.id)) {
        ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2.5;
        ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
      }
      ctx.fillStyle = rel === 'own' ? 'rgba(28,34,42,0.95)' : 'rgba(11,15,20,0.9)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = frame; ctx.lineWidth = rel === 'other' ? 1 : 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      // армия корпуса — полоска цвета корпуса сверху (тот же цвет, что у её маршрута)
      const kc = corpsOf.get(a.id);
      if (kc) { ctx.fillStyle = '#000'; ctx.fillRect(x, y - 4 * S, w, 4 * S); ctx.fillStyle = kc; ctx.fillRect(x + 1, y - 3 * S, w - 2, 3 * S); }
      drawFlag(ctx, x + 3 * S, y + (h - fh) / 2, fw, fh, flagDesign(a.owner, col));
      const tc = a.morale < 0.35 ? '#ff9f97' : '#fff';
      let cx = x + fw + 7 * S;
      for (const pt of parts) {
        ctx.save();
        ctx.translate(cx, y + (h - iconS) / 2);
        ctx.scale(iconS / 24, iconS / 24);
        ctx.strokeStyle = '#d5dbe1'; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.stroke(ICON[pt.c]);
        ctx.restore();
        ctx.fillStyle = tc;
        ctx.textAlign = 'left';
        ctx.fillText(pt.t, cx + iconS + 2 * S, y + h / 2 + 0.5);
        cx += iconS + 2 * S + ctx.measureText(pt.t).width + gap;
      }
      // мораль — полоска снизу
      const mb = Math.max(2, Math.round(2 * S));
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x + 2, y + h - mb - 2, w - 4, mb);
      ctx.fillStyle = a.morale > 0.5 ? '#7ee787' : a.morale > 0.25 ? '#e7c25a' : '#ff7b72';
      ctx.fillRect(x + 2, y + h - mb - 2, (w - 4) * a.morale, mb);
      this.hits.push({ id: a.id, x: x - 3, y: y - 3, w: w + 6, h: h + 6 });
    }
    ctx.restore();

    this.drawFleets(ctx, cam, st.fleets, o, compact, useModels ? mk : 0);

    // бои — скрещённые мечи (морские — в зоне флота)
    const seaFights = [...new Set(st.fleets.filter((f) => f.inBattle).map((f) => f.zone))];
    for (const b of [...st.battles.map((x) => x.province), ...seaFights].map((province) => ({ province }))) {
      const p = this.provinces[b.province - 1];
      const [sx, sy] = cam.mapToScreen(p.x, p.y);
      const y = sy - (useModels ? 58 * mk + 16 : 30) * S, r = 12 * S;
      ctx.save();
      ctx.fillStyle = 'rgba(143,47,41,0.95)'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(sx, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * S; ctx.lineCap = 'round';
      const k = 5.5 * S;
      ctx.beginPath(); ctx.moveTo(sx - k, y - k); ctx.lineTo(sx + k, y + k); ctx.moveTo(sx + k, y - k); ctx.lineTo(sx - k, y + k); ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * Корпуса игрока: линия фронта — штрихи на границе с врагом (жёлтые — держать, красные — наступать),
   * цель наступления/осады — перекрестие.
   */
  private drawCorps(ctx: CanvasRenderingContext2D, cam: Camera, o: ArmyDrawOpts) {
    const S = o.scale;
    ctx.save();
    ctx.lineCap = 'butt';
    for (const k of o.corps) {
      if (k.order.kind === 'front' && k.line?.length) {
        const enemy = k.order.enemy;
        const col = k.order.advance ? '#ff7b72' : '#ffd34d';
        for (const pid of k.line) {
          const p = this.provinces[pid - 1];
          for (const n of p.neighbors) { // фронт только по суше (решение 2026-11-20)
            if (o.controller(n) !== enemy) continue;
            const q = this.provinces[n - 1];
            let dx = q.x - p.x; dx -= Math.round(dx / this.mapW) * this.mapW;
            const dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
            // штрих поперёк линии «наша провинция → вражеская», ближе к границе
            const [mx, my] = cam.mapToScreen(p.x + dx * 0.5, p.y + dy * 0.5);
            if (mx < -20 || mx > cam.screenW + 20 || my < -20 || my > cam.screenH + 20) continue;
            const nx = -dy / len, ny = dx / len, L = 7 * S;
            ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 5 * S;
            ctx.beginPath(); ctx.moveTo(mx - nx * L, my - ny * L); ctx.lineTo(mx + nx * L, my + ny * L); ctx.stroke();
            ctx.strokeStyle = col; ctx.lineWidth = 3 * S;
            ctx.beginPath(); ctx.moveTo(mx - nx * L, my - ny * L); ctx.lineTo(mx + nx * L, my + ny * L); ctx.stroke();
          }
        }
      }
      // стрелки наступления: свои — красные, союзников — синие
      for (const ch of k.arrows ?? []) this.drawArrow(ctx, cam, ch, k.owner === o.player ? '#ff7b72' : '#8cd3ff', S);
      // свои корпуса — своим цветом (как маршруты их армий), союзные — красным, как раньше
      const kcol = k.owner === o.player ? corpsColor(o.corps, k) : '#ff7b72';
      const target = k.order.kind === 'attack' ? k.order.target : k.order.kind === 'siege' ? k.order.city : 0;
      if (target) {
        const p = this.provinces[target - 1];
        const [sx, sy] = cam.mapToScreen(p.x, p.y);
        const r = 11 * S;
        ctx.strokeStyle = '#000'; ctx.lineWidth = 4 * S;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = kcol; ctx.lineWidth = 2 * S;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.moveTo(sx - r - 5 * S, sy); ctx.lineTo(sx - r + 4 * S, sy); ctx.moveTo(sx + r - 4 * S, sy); ctx.lineTo(sx + r + 5 * S, sy);
        ctx.moveTo(sx, sy - r - 5 * S); ctx.lineTo(sx, sy - r + 4 * S); ctx.moveTo(sx, sy + r - 4 * S); ctx.lineTo(sx, sy + r + 5 * S);
        ctx.stroke();
        if (k.owner === o.player) this.label(ctx, sx, sy + r + 9 * S, `${k.name} · ${k.order.kind === 'attack' ? 'наступление' : 'осада'}`, kcol, S);
      }
      // оборона: провинции области — пунктирные кольца цвета корпуса, в центре — подпись (плейтест 5)
      if (k.order.kind === 'defend' && k.owner === o.player) {
        ctx.save();
        ctx.setLineDash([4 * S, 3 * S]);
        for (const pid of k.order.area) {
          const p = this.provinces[pid - 1];
          const [sx, sy] = cam.mapToScreen(p.x, p.y);
          if (sx < -20 || sx > cam.screenW + 20 || sy < -20 || sy > cam.screenH + 20) continue;
          const r = (pid === k.order.center ? 13 : 9) * S;
          ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3.5 * S;
          ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = kcol; ctx.lineWidth = 2 * S;
          ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
        const c = this.provinces[k.order.center - 1];
        const [cx, cy] = cam.mapToScreen(c.x, c.y);
        this.label(ctx, cx, cy + 22 * S, `${k.name} · оборона`, kcol, S);
      }
    }
    ctx.restore();
  }

  /** Подпись приказа на карте: тёмная плашка, текст цвета корпуса */
  private label(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, S: number) {
    if (x < -200 || x > 1e5 || y < -50) return;
    ctx.save();
    ctx.font = `700 ${Math.round(11 * S)}px "Roboto Condensed", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 10 * S, h = 16 * S;
    ctx.fillStyle = 'rgba(10,13,18,0.85)'; ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.strokeRect(x - w / 2 + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
    ctx.fillStyle = color; ctx.fillText(text, x, y + 0.5);
    ctx.restore();
  }

  /** Очередь освоения игрока: пунктирный ромб с номером в очереди, у идущего освоения — кольцо прогресса */
  private drawSettle(ctx: CanvasRenderingContext2D, cam: Camera, o: ArmyDrawOpts) {
    if (!o.settle.queue.length || cam.zoom < 0.4) return;
    const S = o.scale;
    ctx.save();
    ctx.font = `700 ${Math.round(10 * S)}px "Roboto Condensed", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    o.settle.queue.forEach((pid, i) => {
      const p = this.provinces[pid - 1];
      const [sx, sy] = cam.mapToScreen(p.x, p.y);
      if (sx < -20 || sx > cam.screenW + 20 || sy < -20 || sy > cam.screenH + 20) return;
      const r = 8 * S;
      ctx.beginPath(); ctx.moveTo(sx, sy - r); ctx.lineTo(sx + r, sy); ctx.lineTo(sx, sy + r); ctx.lineTo(sx - r, sy); ctx.closePath();
      ctx.fillStyle = 'rgba(10,13,18,0.75)'; ctx.fill();
      ctx.setLineDash([3 * S, 2 * S]); ctx.strokeStyle = '#7ee787'; ctx.lineWidth = 1.5 * S; ctx.stroke(); ctx.setLineDash([]);
      const prog = o.settle.progress[pid];
      if (prog !== undefined) {
        ctx.strokeStyle = '#7ee787'; ctx.lineWidth = 3 * S;
        ctx.beginPath(); ctx.arc(sx, sy, r + 4 * S, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog); ctx.stroke();
      }
      ctx.fillStyle = '#e9ecef'; ctx.fillText(String(i + 1), sx, sy + 0.5);
    });
    ctx.restore();
    // то, что игрок рисует прямо сейчас
    const dp = o.drawPath;
    if (dp && dp.path.length) {
      if (dp.kind === 'arrow') this.drawArrow(ctx, cam, dp.path.length > 1 ? dp.path : [dp.path[0], dp.path[0]], '#ffd34d', S, dp.path.length > 1);
      else for (const pid of dp.path) {
        const p = this.provinces[pid - 1];
        const [sx, sy] = cam.mapToScreen(p.x, p.y);
        ctx.save(); ctx.fillStyle = 'rgba(255,211,77,0.85)'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(sx, sy, 6 * S, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
      }
    }
  }

  /** Толстая стрелка по центрам провинций (стрелки наступления корпусов, тема 8) */
  private drawArrow(ctx: CanvasRenderingContext2D, cam: Camera, chain: number[], color: string, S: number, head = true) {
    if (chain.length < 2) return;
    const pts: [number, number][] = [];
    for (const pid of chain) { const p = this.provinces[pid - 1]; pts.push(cam.mapToScreen(p.x, p.y)); }
    const wpx = this.mapW * cam.zoom;
    for (let i = 1; i < pts.length; i++) { let dx = pts[i][0] - pts[i - 1][0]; if (Math.abs(dx) > wpx / 2) { dx -= Math.sign(dx) * wpx; pts[i] = [pts[i - 1][0] + dx, pts[i][1]]; } }
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const [w, c] of [[9 * S, 'rgba(0,0,0,0.75)'], [5 * S, color]] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = w;
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    }
    if (head) {
      const [ex, ey] = pts[pts.length - 1], [px, py] = pts[pts.length - 2];
      const ang = Math.atan2(ey - py, ex - px), al = 18 * S;
      ctx.fillStyle = color; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ex + Math.cos(ang) * 6 * S, ey + Math.sin(ang) * 6 * S);
      ctx.lineTo(ex - al * Math.cos(ang - 0.5), ey - al * Math.sin(ang - 0.5));
      ctx.lineTo(ex - al * Math.cos(ang + 0.5), ey - al * Math.sin(ang + 0.5));
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  /** Где стоит флот: в море — центр зоны, в порту — у берега (между провинцией и морем) */
  private fleetSpot(zone: number): [number, number] {
    const p = this.provinces[zone - 1];
    if (p.sea) return [p.x, p.y];
    const sea = p.neighbors.map((n) => this.provinces[n - 1]).find((q) => q?.sea);
    if (!sea) return [p.x, p.y];
    let dx = sea.x - p.x; dx -= Math.round(dx / this.mapW) * this.mapW;
    const d = Math.hypot(dx, sea.y - p.y) || 1, k = Math.min(30, d * 0.5) / d;
    return [p.x + dx * k, p.y + (sea.y - p.y) * k];
  }

  /** Флоты: плашка с кораблём и числом эскадр, на борту — человечек и тысячи солдат. В hits id флота со знаком минус. */
  private drawFleets(ctx: CanvasRenderingContext2D, cam: Camera, fleets: Fleet[], o: ArmyDrawOpts, compact: boolean, mk = 0) {
    const S = o.scale;
    const stack = new Map<number, number>();
    const pos = new Map<number, [number, number]>();
    const heading = new Map<number, [number, number]>();
    const top = new Set<number>();
    for (const f of fleets) {
      let [x, y] = this.fleetSpot(f.zone);
      if (f.path.length && !f.inBattle) {
        const prog = Math.min(0.97, f.progress + o.elapsedTicks / Math.max(1, f.stepTicks));
        const [nx, ny] = this.fleetSpot(f.path[0]);
        let dx = nx - x; dx -= Math.round(dx / this.mapW) * this.mapW;
        heading.set(f.id, [dx, ny - y]); top.add(f.id);
        x += dx * prog; y += (ny - y) * prog;
      } else {
        const k = stack.get(f.zone) ?? 0;
        if (!k) top.add(f.id);
        stack.set(f.zone, k + 1);
        y -= (k * 26 * S) / cam.zoom;
      }
      pos.set(f.id, [x, y]);
    }
    // пути своих флотов
    for (const f of fleets) {
      if (!f.path.length || (f.owner !== o.player && f.id !== o.selectedFleet)) continue;
      const pts: [number, number][] = [cam.mapToScreen(...pos.get(f.id)!)];
      for (const z of f.path) pts.push(cam.mapToScreen(...this.fleetSpot(z)));
      if (f.landAt) { const q = this.provinces[f.landAt - 1]; pts.push(cam.mapToScreen(q.x, q.y)); }
      const wpx = this.mapW * cam.zoom;
      for (let i = 1; i < pts.length; i++) { let dx = pts[i][0] - pts[i - 1][0]; if (Math.abs(dx) > wpx / 2) { dx -= Math.sign(dx) * wpx; pts[i] = [pts[i - 1][0] + dx, pts[i][1]]; } }
      ctx.save();
      ctx.strokeStyle = f.id === o.selectedFleet ? '#8cd3ff' : 'rgba(140,211,255,0.55)';
      ctx.lineWidth = (f.id === o.selectedFleet ? 2.5 : 1.8) * S;
      ctx.setLineDash([7 * S, 5 * S]);
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      ctx.restore();
    }
    // модели кораблей: над плашкой, на ходу — качаются на волне
    if (mk && !compact) {
      const now = performance.now();
      for (const f of fleets) {
        if (!top.has(f.id)) continue;
        const [sx, sy] = cam.mapToScreen(...pos.get(f.id)!);
        if (sx < -80 || sx > cam.screenW + 80 || sy < -20 || sy > cam.screenH + 120) continue;
        const hd = heading.get(f.id);
        const bob = hd && o.elapsedTicks > 0 ? (1 + Math.sin(now / 320 + f.id)) * 1.5 * S : 0;
        this.models.draw(ctx, fleetModel(f), hd ? Models.dir(hd[0], hd[1]) : 5, o.colors.get(f.owner) ?? '#888', sx, sy - 11 * S, S, mk * 0.95, bob);
      }
    }
    ctx.save();
    const fs = Math.round(13 * S);
    ctx.font = `700 ${fs}px "Roboto Condensed", sans-serif`;
    ctx.textBaseline = 'middle';
    for (const f of fleets) {
      const [sx, sy] = cam.mapToScreen(...pos.get(f.id)!);
      if (sx < -120 || sx > cam.screenW + 120 || sy < -60 || sy > cam.screenH + 60) continue;
      const col = o.colors.get(f.owner) ?? '#888';
      const rel = o.relation(f.owner);
      if (compact) {
        const r = 6 * S;
        ctx.fillStyle = rel === 'own' ? '#8cd3ff' : rel === 'enemy' ? '#ff4d40' : '#000';
        ctx.beginPath(); ctx.moveTo(sx, sy - r - 2); ctx.lineTo(sx + r + 2, sy + r); ctx.lineTo(sx - r - 2, sy + r); ctx.fill();
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(sx, sy - r + 1); ctx.lineTo(sx + r - 1, sy + r - 2); ctx.lineTo(sx - r + 1, sy + r - 2); ctx.fill();
        this.hits.push({ id: -f.id, x: sx - r - 4, y: sy - r - 4, w: 2 * r + 8, h: 2 * r + 8 });
        continue;
      }
      const total = sumShips(f.ships);
      const ships = total >= 1 ? String(Math.round(total)) : total.toFixed(1).replace('.', ',');
      const men = f.cargo.reduce((t, a) => t + sumMen(a.men), 0);
      const menT = men > 0 ? `${Math.round(men / 1000)}т` : '';
      const iconS = 14 * S, fw = 22 * S, fh = 15 * S;
      let inner = iconS + 2 * S + ctx.measureText(ships).width;
      if (menT) inner += 6 * S + iconS + 2 * S + ctx.measureText(menT).width;
      const h = Math.round(22 * S), w = Math.round(fw + 10 * S + inner);
      const x = Math.round(sx - w / 2), y = Math.round(sy - h / 2);
      if (f.id === o.selectedFleet) { ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2.5; ctx.strokeRect(x - 4, y - 4, w + 8, h + 8); }
      ctx.fillStyle = 'rgba(12,28,44,0.95)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = rel === 'own' ? '#8cd3ff' : rel === 'enemy' ? '#ff4d40' : '#000'; ctx.lineWidth = rel === 'other' ? 1 : 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      drawFlag(ctx, x + 3 * S, y + (h - fh) / 2, fw, fh, flagDesign(f.owner, col));
      let cx = x + fw + 7 * S;
      const icon = (path: Path2D) => {
        ctx.save(); ctx.translate(cx, y + (h - iconS) / 2); ctx.scale(iconS / 24, iconS / 24);
        ctx.strokeStyle = '#cfe7f7'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(path); ctx.restore();
        cx += iconS + 2 * S;
      };
      ctx.fillStyle = f.morale < 0.35 ? '#ff9f97' : '#fff'; ctx.textAlign = 'left';
      icon(SHIP); ctx.fillText(ships, cx, y + h / 2 + 0.5); cx += ctx.measureText(ships).width + 6 * S;
      if (menT) { icon(MEN); ctx.fillStyle = '#fff'; ctx.fillText(menT, cx, y + h / 2 + 0.5); }
      const mb = Math.max(2, Math.round(2 * S));
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x + 2, y + h - mb - 2, w - 4, mb);
      ctx.fillStyle = f.morale > 0.5 ? '#7ee787' : f.morale > 0.25 ? '#e7c25a' : '#ff7b72';
      ctx.fillRect(x + 2, y + h - mb - 2, (w - 4) * f.morale, mb);
      this.hits.push({ id: -f.id, x: x - 3, y: y - 3, w: w + 6, h: h + 6 });
    }
    ctx.restore();
  }

  /** Авиация: плашка «самолёт × число» у аэродрома, вспышка над бомбимым городом */
  private drawAir(ctx: CanvasRenderingContext2D, cam: Camera, st: ArmyDrawState, o: ArmyDrawOpts, S: number) {
    if (cam.zoom < 0.45) return;
    ctx.save();
    for (const [pid, power] of Object.entries(st.bombed ?? {})) {
      const p = this.provinces[Number(pid) - 1];
      const [sx, sy] = cam.mapToScreen(p.x, p.y);
      if (sx < -40 || sx > cam.screenW + 40 || sy < -40 || sy > cam.screenH + 40) continue;
      const r = (8 + 8 * power) * S;
      ctx.strokeStyle = 'rgba(255,140,40,0.9)'; ctx.lineWidth = 2 * S;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; ctx.moveTo(sx + Math.cos(a) * r * 0.45, sy + Math.sin(a) * r * 0.45); ctx.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r); }
      ctx.stroke();
    }
    const bases = new Map<number, { owner: string; n: number; away: number }>();
    for (const w of st.airWings ?? []) {
      const b = bases.get(w.base) ?? { owner: w.owner, n: 0, away: 0 };
      b.n++; if (w.mission !== 'idle') b.away++;
      bases.set(w.base, b);
    }
    const fs = Math.round(12 * S);
    ctx.font = `700 ${fs}px "Roboto Condensed", sans-serif`;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    for (const [pid, b] of bases) {
      const p = this.provinces[pid - 1];
      const [cx, cy] = cam.mapToScreen(p.x, p.y);
      const x = Math.round(cx + 10 * S), y = Math.round(cy - 26 * S);
      if (x < -60 || x > cam.screenW + 60 || y < -30 || y > cam.screenH + 30) continue;
      const t = String(b.n), iconS = 13 * S, h = Math.round(18 * S), w = Math.round(iconS + 8 * S + ctx.measureText(t).width);
      const rel = o.relation(b.owner);
      if (this.useModels(cam, o)) this.models.draw(ctx, 'plane', 1, o.colors.get(b.owner) ?? '#888', x + w / 2, y - 2 * S, S, 0.75 * this.modelK(cam));
      ctx.fillStyle = 'rgba(20,24,34,0.92)'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = o.colors.get(b.owner) ?? '#888'; ctx.fillRect(x, y, 3 * S, h);
      ctx.strokeStyle = rel === 'own' ? '#8cd3ff' : rel === 'enemy' ? '#ff4d40' : '#000'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.save(); ctx.translate(x + 4 * S, y + (h - iconS) / 2); ctx.scale(iconS / 24, iconS / 24);
      ctx.strokeStyle = b.away ? '#ffd34d' : '#cfe7f7'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.stroke(PLANE); ctx.restore();
      ctx.fillStyle = '#fff'; ctx.fillText(t, x + iconS + 6 * S, y + h / 2 + 0.5);
    }
    ctx.restore();
  }

  /** Значки городов (квадрат, размер — по уровню) и столиц (звезда), закладки новых городов, при приближении — названия */
  private drawCities(ctx: CanvasRenderingContext2D, cam: Camera, st: ArmyDrawState, capitals: Set<number>, S: number, mo: ArmyDrawOpts | null = null) {
    if (cam.zoom < 0.5) {
      // издалека города не видны, а столицы — да (просьба владельца 2026-12-12: «столица не отмечается»)
      for (const pid of capitals) {
        const p = this.provinces[pid - 1];
        if (!p) continue;
        const [sx, sy] = cam.mapToScreen(p.x, p.y);
        if (sx < -20 || sx > cam.screenW + 20 || sy < -20 || sy > cam.screenH + 20) continue;
        this.star(ctx, sx, sy, 6 * S);
      }
      return;
    }
    const showNames = cam.zoom >= 2;
    ctx.save();
    ctx.font = `700 ${Math.round(11 * S)}px "Roboto Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    // закладка: пустой квадрат
    for (const f of st.founding) {
      const p = this.provinces[f.province - 1];
      const [sx, sy0] = cam.mapToScreen(p.x, p.y);
      const sy = sy0 + 14 * S, r = 3.5 * S;
      ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeRect(sx - r, sy - r, 2 * r, 2 * r);
      ctx.strokeStyle = '#f2efe6'; ctx.lineWidth = 1.5; ctx.strokeRect(sx - r, sy - r, 2 * r, 2 * r);
    }
    for (const pid of st.cities) {
      const p = this.provinces[pid - 1];
      const [sx, sy0] = cam.mapToScreen(p.x, p.y);
      const sy = sy0 + 14 * S; // чуть ниже центра, чтобы не прятаться под армией
      if (sx < -40 || sx > cam.screenW + 40 || sy < -40 || sy > cam.screenH + 40) continue;
      const lvl = st.cityLevels[pid] ?? 1;
      const castle = !!mo && capitals.has(pid);
      if (castle) {
        // столица вблизи — замок цвета страны (модель), со звёздочкой сбоку
        const owner = mo!.capitalOf?.get(pid);
        this.models.draw(ctx, 'castle', 6, (owner && mo!.colors.get(owner)) || '#bbb', sx, sy + 20 * S, S, 0.62 * this.modelK(cam));
        this.star(ctx, sx + 15 * S, sy + 14 * S, 5 * S);
      } else if (capitals.has(pid)) {
        // столица: крупная звезда на тёмном круге, ниже плашки армии (раньше её закрывала армия в столице)
        this.star(ctx, sx, sy + 6 * S, (6.5 + 0.5 * lvl) * S);
      } else {
        // 1 — 2,5 px … 5 — 5,5 px; крупные города с точкой в центре
        const r = (1.75 + 0.75 * lvl) * S;
        ctx.fillStyle = '#000'; ctx.fillRect(sx - r - 1, sy - r - 1, 2 * r + 2, 2 * r + 2);
        ctx.fillStyle = '#f2efe6'; ctx.fillRect(sx - r, sy - r, 2 * r, 2 * r);
        if (lvl >= 4) { const k = 1.2 * S; ctx.fillStyle = '#000'; ctx.fillRect(sx - k, sy - k, 2 * k, 2 * k); }
      }
      if (showNames) {
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        const ny = sy + (castle ? 24 : capitals.has(pid) ? 17 : 8) * S;
        ctx.strokeText(p.name, sx, ny);
        ctx.fillStyle = '#f5f1e6';
        ctx.fillText(p.name, sx, ny);
      }
    }
    ctx.restore();
  }

  /** Заражённые провинции: знак радиации (жёлтый на чёрном), у соседей эпицентра — бледнее */
  private drawFallout(ctx: CanvasRenderingContext2D, cam: Camera, fallout: Record<number, number>, S: number) {
    ctx.save();
    for (const [k, power] of Object.entries(fallout)) {
      const p = this.provinces[Number(k) - 1];
      if (!p) continue;
      const [sx, sy0] = cam.mapToScreen(p.x, p.y);
      const sx2 = sx - 16 * S, sy = sy0 + 12 * S;
      if (sx < -30 || sx > cam.screenW + 30 || sy < -30 || sy > cam.screenH + 30) continue;
      const r = (power >= 1 ? 7 : 5) * S;
      ctx.globalAlpha = power >= 1 ? 0.95 : 0.7;
      ctx.fillStyle = '#ffd34d'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(sx2, sy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#111';
      for (let i = 0; i < 3; i++) {
        const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / 3 - Math.PI / 6;
        ctx.beginPath(); ctx.moveTo(sx2, sy); ctx.arc(sx2, sy, r * 0.85, a0, a0 + Math.PI / 3); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#ffd34d'; ctx.beginPath(); ctx.arc(sx2, sy, r * 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(sx2, sy, r * 0.15, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /** Знак столицы: золотая звезда на тёмном круге с белой каймой — читается на любой заливке */
  private star(ctx: CanvasRenderingContext2D, sx: number, sy: number, r: number) {
    ctx.save();
    ctx.fillStyle = 'rgba(10,13,18,0.85)'; ctx.strokeStyle = '#f2efe6'; ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.beginPath(); ctx.arc(sx, sy, r * 1.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.42 : r * 0.9;
      const x = sx + rr * Math.cos(ang), y = sy + rr * Math.sin(ang);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffd34d'; ctx.fill();
    ctx.restore();
  }

  /** @param slop запас вокруг плашки (палец толще курсора): точное попадание важнее, потом — ближайшая в запасе */
  hitTest(x: number, y: number, slop = 0): number {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const r = this.hits[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.id;
    }
    if (!slop) return 0;
    let best = 0, bd = Infinity;
    for (const r of this.hits) {
      const dx = Math.max(r.x - x, 0, x - r.x - r.w), dy = Math.max(r.y - y, 0, y - r.y - r.h);
      const d = Math.hypot(dx, dy);
      if (d <= slop && d < bd) { bd = d; best = r.id; }
    }
    return best;
  }
}
