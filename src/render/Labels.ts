import type { Camera } from './Camera';
import type { ProvinceDef } from '../data/types';

interface Label {
  text: string;
  x: number;
  y: number;
  angle: number; // радианы
  size: number; // размер шрифта в пикселях карты
}

/** Подписи стран: крупные, вдоль главной оси территории, как в Age of History. */
export class Labels {
  readonly ctx: CanvasRenderingContext2D;
  private labels: Label[] = [];

  constructor(private canvas: HTMLCanvasElement, private provinces: ProvinceDef[], private mapW: number) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Пересчитать подписи после смены владельцев. */
  rebuild(owners: Map<number, string>, names: Map<string, string>) {
    const byCountry = new Map<string, number[]>();
    for (const [pid, cid] of owners) {
      if (!byCountry.has(cid)) byCountry.set(cid, []);
      byCountry.get(cid)!.push(pid);
    }
    const labels: Label[] = [];
    for (const [cid, pids] of byCountry) {
      const name = (names.get(cid) ?? cid).toUpperCase();
      // связные куски территории
      const set = new Set(pids);
      const seen = new Set<number>();
      const parts: number[][] = [];
      for (const start of pids) {
        if (seen.has(start)) continue;
        const part: number[] = [];
        const stack = [start];
        seen.add(start);
        while (stack.length) {
          const p = stack.pop()!;
          part.push(p);
          for (const n of this.provinces[p - 1].neighbors) if (set.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
        }
        parts.push(part);
      }
      const area = (part: number[]) => part.reduce((s, p) => s + this.provinces[p - 1].area, 0);
      parts.sort((a, b) => area(b) - area(a));
      const total = area(parts[0]);
      for (const part of parts) {
        const a = area(part);
        if (part !== parts[0] && (a < total * 0.35 || part.length < 4)) continue;
        labels.push(this.makeLabel(name, part));
      }
    }
    this.labels = labels;
  }

  private makeLabel(text: string, part: number[]): Label {
    // взвешенный центр и главная ось (PCA) по центрам провинций; X — с учётом повтора карты
    const ref = this.provinces[part[0] - 1].x;
    let sw = 0, sx = 0, sy = 0;
    const pts = part.map((pid) => {
      const p = this.provinces[pid - 1];
      let x = p.x;
      x -= Math.round((x - ref) / this.mapW) * this.mapW;
      return { x, y: p.y, w: p.area };
    });
    for (const p of pts) { sw += p.w; sx += p.x * p.w; sy += p.y * p.w; }
    const cx = sx / sw, cy = sy / sw;
    let cxx = 0, cyy = 0, cxy = 0;
    for (const p of pts) { const dx = p.x - cx, dy = p.y - cy; cxx += dx * dx * p.w; cyy += dy * dy * p.w; cxy += dx * dy * p.w; }
    cxx /= sw; cyy /= sw; cxy /= sw;
    let angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const lim = (40 * Math.PI) / 180;
    angle = Math.max(-lim, Math.min(lim, angle));
    // ближайшая к центру провинция — чтобы подпись не оказалась в море
    let best = pts[0], bd = Infinity;
    for (const p of pts) { const d = (p.x - cx) ** 2 + (p.y - cy) ** 2; if (d < bd) { bd = d; best = p; } }
    const spread = Math.sqrt(Math.max(cxx, cyy));
    const mx = part.length > 2 ? (cx * 2 + best.x) / 3 : best.x;
    const my = part.length > 2 ? (cy * 2 + best.y) / 3 : best.y;
    const size = Math.max(7, Math.min(60, Math.sqrt(sw) * 0.09, (spread * 3.2) / Math.max(4, text.length) * 1.6));
    return { text, x: mx, y: my, angle, size };
  }

  render(cam: Camera) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // телефоны с плотностью 3 — рисуем в 2×: почти не видно, а батарея и кадры заметно лучше
    const w = Math.round(cam.screenW * dpr), h = Math.round(cam.screenH * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const l of this.labels) {
      const px = l.size * cam.zoom;
      if (px < 8) continue;
      const fontPx = Math.min(px, 90);
      const [sx, sy] = cam.mapToScreen(l.x, l.y);
      if (sx < -600 || sx > cam.screenW + 600 || sy < -200 || sy > cam.screenH + 200) continue;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(l.angle);
      ctx.font = `700 ${fontPx}px "Roboto Condensed", sans-serif`;
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(fontPx * 0.32).toFixed(1)}px`;
      ctx.lineWidth = Math.max(2, fontPx * 0.14);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.strokeText(l.text, 0, 0);
      ctx.fillStyle = 'rgba(255,255,255,0.84)';
      ctx.fillText(l.text, 0, 0);
      ctx.restore();
    }
  }
}
