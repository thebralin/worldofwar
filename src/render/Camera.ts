/** Камера карты. Координаты — пиксели текстуры карты. По X карта бесконечно повторяется. */
export class Camera {
  x: number;
  y: number;
  zoom = 1; // пикселей экрана на пиксель карты
  minZoom = 0.2;
  maxZoom = 6;
  screenW = 1;
  screenH = 1;

  constructor(readonly mapW: number, readonly mapH: number) {
    this.x = mapW / 2;
    this.y = mapH / 2;
  }

  resize(w: number, h: number) {
    this.screenW = w;
    this.screenH = h;
    this.minZoom = Math.max(h / this.mapH, 0.12);
    this.clamp();
  }

  clamp() {
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom));
    const halfH = this.screenH / 2 / this.zoom;
    if (halfH * 2 >= this.mapH) this.y = this.mapH / 2;
    else this.y = Math.min(this.mapH - halfH, Math.max(halfH, this.y));
    this.x = ((this.x % this.mapW) + this.mapW) % this.mapW;
  }

  screenToMap(sx: number, sy: number): [number, number] {
    return [this.x + (sx - this.screenW / 2) / this.zoom, this.y + (sy - this.screenH / 2) / this.zoom];
  }

  mapToScreen(mx: number, my: number): [number, number] {
    // ближайшая копия по X (карта повторяется)
    let dx = mx - this.x;
    dx -= Math.round(dx / this.mapW) * this.mapW;
    return [this.screenW / 2 + dx * this.zoom, this.screenH / 2 + (my - this.y) * this.zoom];
  }

  pan(dxScreen: number, dyScreen: number) {
    this.x -= dxScreen / this.zoom;
    this.y -= dyScreen / this.zoom;
    this.clamp();
  }

  zoomAt(factor: number, sx: number, sy: number) {
    const [mx, my] = this.screenToMap(sx, sy);
    this.zoom *= factor;
    this.clamp();
    const [mx2, my2] = this.screenToMap(sx, sy);
    this.x += mx - mx2;
    this.y += my - my2;
    this.clamp();
  }

  centerOn(mx: number, my: number, zoom?: number) {
    this.x = mx;
    this.y = my;
    if (zoom) this.zoom = zoom;
    this.clamp();
  }
}
