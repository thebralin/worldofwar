// Low-poly модели на карте (просьба владельца 2026-12-12: «3д модели… вполне видные на карте»).
// Модели собраны в Blender (tools/models/*.py), отрендерены с 8 сторон в атлас public/models/atlas.webp;
// под каждой строкой — маска деталей «цвета страны». Здесь: загрузка атласа, перекраска кадра в цвет хозяина
// (кэш по модели/направлению/цвету), выбор направления по движению и рисование с привязкой к основанию модели.
import { MODEL_ATLAS, MODEL_FRAME, type ModelId } from './modelAtlas';

const F = MODEL_FRAME;
/** Опорный размер: отряд пехоты (ортомасштаб рендера ~3,3) — 56 px при масштабе интерфейса 1 */
const BASE_PX = 56, BASE_SCALE = 3.3;

export class Models {
  private img: HTMLImageElement | null = null;
  ready = false;
  private cache = new Map<string, HTMLCanvasElement>();
  /** вызывается, когда атлас загрузился (перерисовать карту) */
  onReady: (() => void) | null = null;

  constructor() {
    if (typeof Image === 'undefined') return;
    const im = new Image();
    im.onload = () => { this.img = im; this.ready = true; this.onReady?.(); };
    im.onerror = () => { this.ready = false; }; // без атласа карта рисуется как раньше (плашки)
    im.src = `${import.meta.env.BASE_URL}models/atlas.webp`;
  }

  /** Кадр по направлению на экране (dx, dy — смещение, y вниз): 0 — вправо, 2 — вверх, 4 — влево, 6 — к зрителю */
  static dir(dx: number, dy: number): number {
    if (!dx && !dy) return 7;
    const a = Math.atan2(-dy, dx);
    return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
  }

  /** Высота кадра на экране, px (модели крупнее — чуть больше, но не пропорционально) */
  static size(id: ModelId, S: number): number {
    return BASE_PX * S * Math.sqrt(MODEL_ATLAS[id].scale / BASE_SCALE);
  }

  /** Кадр модели, перекрашенный в цвет страны (кэш) */
  private frame(id: ModelId, dir: number, color: string): HTMLCanvasElement | null {
    if (!this.img) return null;
    const key = `${id}|${dir}|${color}`;
    let c = this.cache.get(key);
    if (c) return c;
    if (this.cache.size > 600) this.cache.clear(); // защита памяти: много стран × моделей × направлений
    const row = MODEL_ATLAS[id].row;
    c = document.createElement('canvas'); c.width = c.height = F;
    const g = c.getContext('2d')!;
    g.drawImage(this.img, dir * F, row * 2 * F, F, F, 0, 0, F, F);
    // маска → цвет страны → умножить на освещённую серую деталь
    const m = document.createElement('canvas'); m.width = m.height = F;
    const mg = m.getContext('2d')!;
    mg.drawImage(this.img, dir * F, (row * 2 + 1) * F, F, F, 0, 0, F, F);
    mg.globalCompositeOperation = 'source-in';
    mg.fillStyle = color; mg.fillRect(0, 0, F, F);
    g.globalCompositeOperation = 'multiply';
    g.drawImage(m, 0, 0);
    // светлее: умножение затемняет; добавим немного цвета сверху (screen с прозрачностью)
    g.globalCompositeOperation = 'screen'; g.globalAlpha = 0.35;
    g.drawImage(m, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(this.img, dir * F, row * 2 * F, F, F, 0, 0, F, F);
    this.cache.set(key, c);
    return c;
  }

  /**
   * Нарисовать модель: (x, y) — точка на земле под моделью, S — масштаб интерфейса.
   * bob — подъём (px) для анимации шага/качки, alpha — прозрачность (туман, призраки).
   */
  draw(ctx: CanvasRenderingContext2D, id: ModelId, dir: number, color: string, x: number, y: number, S: number, k = 1, bob = 0, alpha = 1): boolean {
    const fr = this.frame(id, dir, color);
    if (!fr) return false;
    const h = Models.size(id, S) * k, ay = MODEL_ATLAS[id].anchorY;
    ctx.save();
    ctx.globalAlpha = alpha;
    // мягкая тень-эллипс
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(x, y, h * 0.32, h * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.drawImage(fr, x - h / 2, y - h * ay - bob, h, h);
    ctx.restore();
    return true;
  }
}
