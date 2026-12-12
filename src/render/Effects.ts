// Анимации поверх карты (только интерфейс, симуляция о них не знает): выброска десанта и ядерный удар
// (просьба владельца 2026-12-12: «ядерная бомба с анимациями», «десантные войска»). Рисуются на 2D-слое подписей
// по координатам карты — следуют за камерой. Пока идёт хоть одна анимация, Game перерисовывает каждый кадр.
import type { Camera } from './Camera';

type Pt = [number, number];
type Fx =
  | { kind: 'drop'; from: Pt; to: Pt; t0: number; dur: number; color: string }
  | { kind: 'nuke'; at: Pt; t0: number; dur: number; radius: number }
  | { kind: 'launch'; from: Pt; to: Pt; t0: number; dur: number };

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

export class Effects {
  private list: Fx[] = [];
  /** ширина карты — для «замкнутой» карты по горизонтали */
  constructor(private mapW: number) {}

  get active(): boolean {
    const now = performance.now();
    this.list = this.list.filter((f) => now - f.t0 < f.dur);
    return this.list.length > 0;
  }

  /** Самолёт пролетает к цели, над ней раскрываются парашюты */
  drop(from: Pt, to: Pt, color: string) {
    this.list.push({ kind: 'drop', from, to: this.near(from, to), t0: performance.now(), dur: 4200, color });
  }
  /** Ракета летит к цели (дальность большая — дуга), за ней — ядерный взрыв */
  nuke(from: Pt | null, at: Pt, radius: number) {
    const now = performance.now();
    if (from) this.list.push({ kind: 'launch', from, to: this.near(from, at), t0: now, dur: 1400 });
    this.list.push({ kind: 'nuke', at, t0: now + (from ? 1300 : 0), dur: 7000, radius });
  }

  /** Конец пути — ближайший к началу «экземпляр» точки на замкнутой карте */
  private near(from: Pt, to: Pt): Pt {
    let dx = to[0] - from[0];
    dx -= Math.round(dx / this.mapW) * this.mapW;
    return [from[0] + dx, to[1]];
  }

  draw(ctx: CanvasRenderingContext2D, cam: Camera, S: number) {
    if (!this.active) return;
    const now = performance.now();
    for (const f of this.list) {
      const t = (now - f.t0) / f.dur;
      if (t < 0) continue;
      ctx.save();
      if (f.kind === 'drop') this.drawDrop(ctx, cam, f, t, S);
      else if (f.kind === 'launch') this.drawLaunch(ctx, cam, f, t, S);
      else this.drawNuke(ctx, cam, f, t, S);
      ctx.restore();
    }
  }

  private drawDrop(ctx: CanvasRenderingContext2D, cam: Camera, f: Extract<Fx, { kind: 'drop' }>, t: number, S: number) {
    const [x0, y0] = cam.mapToScreen(...f.from), [x1, y1] = cam.mapToScreen(...f.to);
    const fly = 0.45; // доля времени на перелёт
    const ang = Math.atan2(y1 - y0, x1 - x0);
    // самолёт: летит к цели и дальше, исчезая
    const k = t < fly ? ease(t / fly) : 1 + (t - fly) * 0.6;
    const px = x0 + (x1 - x0) * k, py = y0 + (y1 - y0) * k - 30 * S;
    ctx.globalAlpha = t < fly ? 1 : Math.max(0, 1 - (t - fly) / 0.35);
    if (ctx.globalAlpha > 0) {
      ctx.save();
      ctx.translate(px, py); ctx.rotate(ang);
      const L = 16 * S;
      ctx.fillStyle = '#d5dbe1'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(L, 0); ctx.lineTo(-L * 0.6, -L * 0.18); ctx.lineTo(-L * 0.75, -L * 0.55); ctx.lineTo(-L, -L * 0.55); ctx.lineTo(-L * 0.9, 0);
      ctx.lineTo(-L, L * 0.55); ctx.lineTo(-L * 0.75, L * 0.55); ctx.lineTo(-L * 0.6, L * 0.18); ctx.closePath();
      ctx.fill(); ctx.stroke();
      // крылья
      ctx.beginPath(); ctx.moveTo(L * 0.2, 0); ctx.lineTo(-L * 0.15, -L * 1.1); ctx.lineTo(-L * 0.35, -L * 1.1); ctx.lineTo(-L * 0.2, 0);
      ctx.lineTo(-L * 0.35, L * 1.1); ctx.lineTo(-L * 0.15, L * 1.1); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = f.color; ctx.fillRect(-L * 0.95, -L * 0.12, L * 0.3, L * 0.24);
      ctx.restore();
    }
    // парашюты: раскрываются над целью и опускаются
    if (t > fly * 0.7) {
      const pt = (t - fly * 0.7) / (1 - fly * 0.7);
      ctx.globalAlpha = pt < 0.85 ? 1 : Math.max(0, (1 - pt) / 0.15);
      const n = 5;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 13 * S;
        const delay = i * 0.06;
        const q = Math.min(1, Math.max(0, (pt - delay) / (1 - delay)));
        if (q <= 0) continue;
        const sway = Math.sin(now() / 300 + i) * 2 * S;
        const cx = x1 + off * 0.9 + sway, cy = y1 - 34 * S + ease(q) * 30 * S + Math.abs(off) * 0.15;
        const r = 6 * S * Math.min(1, q * 4);
        ctx.fillStyle = '#f2efe6'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(cx, cy - 8 * S, r, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx - r, cy - 8 * S); ctx.lineTo(cx, cy); ctx.lineTo(cx + r, cy - 8 * S); ctx.stroke();
        ctx.fillStyle = f.color; ctx.fillRect(cx - 1.5 * S, cy - 1 * S, 3 * S, 4 * S);
      }
    }
  }

  private drawLaunch(ctx: CanvasRenderingContext2D, cam: Camera, f: Extract<Fx, { kind: 'launch' }>, t: number, S: number) {
    const [x0, y0] = cam.mapToScreen(...f.from), [x1, y1] = cam.mapToScreen(...f.to);
    const d = Math.hypot(x1 - x0, y1 - y0);
    const h = Math.min(260 * S, d * 0.45); // высота дуги
    const at = (k: number): Pt => [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - Math.sin(Math.PI * k) * h];
    const k = ease(t);
    // след
    ctx.strokeStyle = 'rgba(240,240,240,0.55)'; ctx.lineWidth = 2 * S; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) { const [x, y] = at(k * i / 24); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
    const [rx, ry] = at(k);
    ctx.fillStyle = '#ffd34d'; ctx.beginPath(); ctx.arc(rx, ry, 3.5 * S, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,140,40,0.7)'; ctx.beginPath(); ctx.arc(rx, ry, 6 * S, 0, Math.PI * 2); ctx.fill();
  }

  private drawNuke(ctx: CanvasRenderingContext2D, cam: Camera, f: Extract<Fx, { kind: 'nuke' }>, t: number, S: number) {
    const [x, y] = cam.mapToScreen(...f.at);
    // масштаб взрыва: радиус поражения в пикселях экрана, но не меньше читаемого
    const R = Math.max(40 * S, f.radius * cam.zoom);
    // 1) вспышка на весь экран
    if (t < 0.08) {
      ctx.fillStyle = `rgba(255,255,240,${0.85 * (1 - t / 0.08)})`;
      ctx.fillRect(0, 0, cam.screenW, cam.screenH);
    }
    // 2) ударная волна — кольцо
    if (t < 0.45) {
      const q = t / 0.45;
      ctx.strokeStyle = `rgba(255,255,255,${0.8 * (1 - q)})`; ctx.lineWidth = (6 - 4 * q) * S;
      ctx.beginPath(); ctx.ellipse(x, y, R * 1.6 * ease(q), R * 1.6 * ease(q) * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // 3) выжженная земля — тёмное пятно
    const fade = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
    ctx.globalAlpha = fade;
    const g0 = ctx.createRadialGradient(x, y, 0, x, y, R);
    g0.addColorStop(0, 'rgba(40,20,10,0.75)'); g0.addColorStop(0.6, 'rgba(90,40,10,0.35)'); g0.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g0; ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    // 4) гриб: ножка растёт, шапка поднимается и расползается
    const rise = ease(Math.min(1, t / 0.4));
    const H = R * 1.5 * rise;
    const capY = y - H, capW = R * (0.35 + 0.55 * ease(Math.min(1, t / 0.6))), capH = capW * 0.55;
    const hot = Math.max(0, 1 - t / 0.5); // остывает: от оранжевого к серому
    // ножка
    const sw = capW * 0.22;
    const gs = ctx.createLinearGradient(x - sw, 0, x + sw, 0);
    gs.addColorStop(0, `rgba(${90 + 120 * hot},${70 + 40 * hot},${60},0.9)`); gs.addColorStop(0.5, `rgba(${150 + 105 * hot},${120 + 60 * hot},${90},0.95)`); gs.addColorStop(1, `rgba(${90 + 120 * hot},${70 + 40 * hot},${60},0.9)`);
    ctx.fillStyle = gs;
    ctx.beginPath();
    ctx.moveTo(x - sw * 1.6, y); ctx.quadraticCurveTo(x - sw * 0.6, y - H * 0.4, x - sw * 0.7, capY + capH * 0.3);
    ctx.lineTo(x + sw * 0.7, capY + capH * 0.3); ctx.quadraticCurveTo(x + sw * 0.6, y - H * 0.4, x + sw * 1.6, y);
    ctx.closePath(); ctx.fill();
    // кольцо пыли у земли
    ctx.fillStyle = `rgba(${120 + 60 * hot},${100 + 30 * hot},80,0.75)`;
    ctx.beginPath(); ctx.ellipse(x, y, capW * 0.9 * rise, capW * 0.25 * rise, 0, 0, Math.PI * 2); ctx.fill();
    // шапка: несколько «клубов»
    const puffs: [number, number, number][] = [[0, 0, 1], [-0.55, 0.15, 0.7], [0.55, 0.15, 0.7], [-0.3, -0.25, 0.75], [0.3, -0.25, 0.75], [0, 0.3, 0.65]];
    for (const [dx, dy, r] of puffs) {
      const px = x + dx * capW, py = capY + dy * capH, pr = capH * 0.9 * r;
      const g = ctx.createRadialGradient(px - pr * 0.3, py - pr * 0.3, pr * 0.1, px, py, pr);
      g.addColorStop(0, `rgba(${200 + 55 * hot},${170 + 70 * hot},${120 + 60 * hot},0.95)`);
      g.addColorStop(0.7, `rgba(${110 + 120 * hot},${80 + 50 * hot},${60 + 10 * hot},0.9)`);
      g.addColorStop(1, `rgba(${60 + 60 * hot},${45 + 20 * hot},40,0.0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }
    // огненное ядро в первые мгновения
    if (t < 0.3) {
      const q = t / 0.3;
      const fr = R * (0.25 + 0.35 * q);
      const gf = ctx.createRadialGradient(x, y - H * 0.2, 0, x, y - H * 0.2, fr);
      gf.addColorStop(0, `rgba(255,255,220,${1 - q})`); gf.addColorStop(0.5, `rgba(255,180,60,${0.9 * (1 - q)})`); gf.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = gf; ctx.beginPath(); ctx.arc(x, y - H * 0.2, fr, 0, Math.PI * 2); ctx.fill();
    }
  }
}

const now = () => performance.now();
