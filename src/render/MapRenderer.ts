import { FRAG, VERT } from './shaders';
import type { Camera } from './Camera';

const OWNER_TEX_W = 4096;

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Рисует карту через WebGL2: рельеф + раскраска провинций по владельцам + границы. */
export class MapRenderer {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private ownerTex: WebGLTexture;
  private ownerData = new Uint8Array(OWNER_TEX_W * 3 * 4);
  private u: Record<string, WebGLUniformLocation | null> = {};
  hover = 0;
  selected = 0;
  mode = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    mapW: number,
    mapH: number,
    landCount: number,
    terrain: ImageBitmap,
    idPixels: Uint8Array,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 не поддерживается этим браузером');
    this.gl = gl;
    if (mapW > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error('Видеокарта не поддерживает текстуры такого размера');

    this.prog = this.link(VERT, FRAG);
    gl.useProgram(this.prog);
    for (const n of ['uTerrain', 'uIds', 'uOwners', 'uCam', 'uZoom', 'uScreen', 'uMapSize', 'uDpr', 'uLandCount', 'uHover', 'uSelected', 'uMode', 'uSelColor', 'uCountryBorders'])
      this.u[n] = gl.getUniformLocation(this.prog, n);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    // рельеф — с мипмапами для отдаления
    const tt = this.tex(0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, terrain);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    void tt;

    // номера провинций — без фильтрации
    this.tex(1);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, mapW, mapH, 0, gl.RGBA, gl.UNSIGNED_BYTE, idPixels);
    this.nearest();

    this.ownerTex = this.tex(2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, OWNER_TEX_W, 3, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.ownerData);
    this.nearest();

    gl.uniform1i(this.u.uTerrain, 0);
    gl.uniform1i(this.u.uIds, 1);
    gl.uniform1i(this.u.uOwners, 2);
    gl.uniform2f(this.u.uMapSize, mapW, mapH);
    gl.uniform1i(this.u.uLandCount, landCount);
    gl.uniform3f(this.u.uSelColor, 1.0, 0.83, 0.3);
  }

  /** Рисовать границы стран (в режимах «Местность» и «Ресурсы» — нет) */
  countryBorders = true;

  /**
   * Обновить таблицу провинций: строка 0 — цвет заливки, 1 — номер страны (для границ), 2 — цвет оккупанта.
   * @param paint режим карты (решение 2026-11-20): своя заливка провинций суши вместо цвета владельца;
   *   null от paint.color — без заливки; occupation — показывать штриховку оккупации
   */
  setOwners(owners: Map<number, string>, controllers: Map<number, string>, countryIndex: Map<string, number>, colors: Map<string, string>,
    paint?: { color: (pid: number) => string | null; landCount: number; occupation: boolean }) {
    const d = this.ownerData;
    d.fill(0);
    for (const [pid, cid] of owners) {
      if (pid >= OWNER_TEX_W) continue;
      if (!paint) {
        const [r, g, b] = hexToRgb(colors.get(cid) ?? '#888888');
        const o = pid * 4;
        d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
      }
      const idx = countryIndex.get(cid) ?? 0;
      const o2 = (OWNER_TEX_W + pid) * 4;
      d[o2] = idx & 255; d[o2 + 1] = idx >> 8; d[o2 + 3] = 255;
    }
    if (paint) {
      for (let pid = 1; pid <= paint.landCount && pid < OWNER_TEX_W; pid++) {
        const c = paint.color(pid);
        if (!c) continue;
        const [r, g, b] = hexToRgb(c);
        const o = pid * 4;
        d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
      }
    }
    // строка 2: цвет оккупанта
    if (!paint || paint.occupation) for (const [pid, cid] of controllers) {
      if (pid >= OWNER_TEX_W) continue;
      const [r, g, b] = hexToRgb(colors.get(cid) ?? '#888888');
      const o = (OWNER_TEX_W * 2 + pid) * 4;
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
    }
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.ownerTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, OWNER_TEX_W, 3, gl.RGBA, gl.UNSIGNED_BYTE, d);
  }

  render(cam: Camera) {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // телефоны с плотностью 3 — рисуем в 2×: почти не видно, а батарея и кадры заметно лучше
    const w = Math.round(cam.screenW * dpr), h = Math.round(cam.screenH * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.prog);
    gl.uniform2f(this.u.uCam, cam.x, cam.y);
    gl.uniform1f(this.u.uZoom, cam.zoom);
    gl.uniform2f(this.u.uScreen, w, h);
    gl.uniform1f(this.u.uDpr, dpr);
    gl.uniform1i(this.u.uHover, this.hover);
    gl.uniform1i(this.u.uSelected, this.selected);
    gl.uniform1i(this.u.uMode, this.mode);
    gl.uniform1i(this.u.uCountryBorders, this.countryBorders ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private tex(unit: number): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    return t;
  }

  private nearest() {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private link(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Ошибка шейдера: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Ошибка программы: ' + gl.getProgramInfoLog(p));
    return p;
  }
}
