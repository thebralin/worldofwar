// Шейдеры карты (WebGL2). Карта рисуется одним полноэкранным треугольником:
// для каждого пикселя экрана вычисляем точку карты, берём номер провинции из текстуры ID,
// по номеру — цвет владельца из таблицы. Границы ищем сравнением с соседними точками.

export const VERT = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uTerrain;
uniform sampler2D uIds;
uniform sampler2D uOwners;   // строка 0: цвет владельца (a=1 — есть владелец); 1: номер страны; 2: цвет оккупанта
uniform vec2 uCam;           // центр камеры, пиксели карты
uniform float uZoom;         // пикселей экрана на пиксель карты
uniform vec2 uScreen;        // размер экрана в пикселях (с учётом devicePixelRatio)
uniform vec2 uMapSize;
uniform float uDpr;
uniform int uLandCount;
uniform int uHover;
uniform int uSelected;
uniform int uMode;           // 0 — раскраска по таблице (политика, дипломатия, местность, ресурсы), 1 — рельеф
uniform int uCountryBorders; // 1 — рисовать границы стран (политика, дипломатия)
uniform vec3 uSelColor;

out vec4 outColor;

vec2 toMap(vec2 frag) {
  vec2 p = frag;
  p.y = uScreen.y - p.y;
  return uCam + (p - uScreen * 0.5) / (uZoom * uDpr);
}

int idAt(vec2 m) {
  if (m.y < 0.0 || m.y >= uMapSize.y) return 0;
  m.x = mod(m.x, uMapSize.x);
  vec4 t = texelFetch(uIds, ivec2(m), 0);
  return int(t.r * 255.0 + 0.5) + int(t.g * 255.0 + 0.5) * 256;
}

vec4 ownerColor(int id) { return texelFetch(uOwners, ivec2(id % 4096, 0), 0); }
int ownerIdx(int id) {
  vec4 t = texelFetch(uOwners, ivec2(id % 4096, 1), 0);
  if (t.a < 0.5) return -1;
  return int(t.r * 255.0 + 0.5) + int(t.g * 255.0 + 0.5) * 256;
}
bool isLand(int id) { return id > 0 && id <= uLandCount; }

void main() {
  vec2 m = toMap(gl_FragCoord.xy);
  if (m.y < 0.0 || m.y >= uMapSize.y) { outColor = vec4(0.07, 0.11, 0.17, 1.0); return; }
  vec2 uv = vec2(m.x / uMapSize.x, m.y / uMapSize.y);
  vec3 terrain = texture(uTerrain, uv).rgb;
  int id = idAt(m);
  bool land = isLand(id);
  vec3 col = terrain;

  int own = land ? ownerIdx(id) : -1;
  if (uMode == 0 && land) {
    vec4 ocol = ownerColor(id);
    if (ocol.a > 0.5) {
      vec3 oc = ocol.rgb;
      float lum = dot(terrain, vec3(0.333)) / 0.667;
      col = mix(terrain, oc * clamp(lum, 0.55, 1.25), 0.78);
      // оккупация — косая штриховка цветом захватчика
      vec4 occ = texelFetch(uOwners, ivec2(id % 4096, 2), 0);
      if (occ.a > 0.5) {
        vec2 sp = gl_FragCoord.xy / uDpr;
        if (fract((sp.x + sp.y) / 12.0) < 0.5) col = mix(terrain, occ.rgb * clamp(lum, 0.55, 1.25), 0.85);
      }
    } else {
      col = terrain * 0.92;
    }
  }

  // ---- границы ----
  float px = 1.0 / uZoom;           // один пиксель экрана в пикселях карты
  float d1 = max(px * 0.9, 0.5);
  float d2 = max(px * 1.8, 0.75);
  int n1 = idAt(m + vec2(d1, 0.0)), n2 = idAt(m - vec2(d1, 0.0));
  int n3 = idAt(m + vec2(0.0, d1)), n4 = idAt(m - vec2(0.0, d1));
  int c1 = idAt(m + vec2(d2, 0.0)), c2 = idAt(m - vec2(d2, 0.0));
  int c3 = idAt(m + vec2(0.0, d2)), c4 = idAt(m - vec2(0.0, d2));

  if (land) {
    bool provEdge = (isLand(n1) && n1 != id) || (isLand(n2) && n2 != id) || (isLand(n3) && n3 != id) || (isLand(n4) && n4 != id);
    float provFade = smoothstep(0.25, 0.6, uZoom);
    if (provEdge) col *= mix(1.0, 0.7, provFade);

    if (uMode == 0 && uCountryBorders == 1) {
      bool cEdge = false;
      int o;
      o = isLand(c1) ? ownerIdx(c1) : own; cEdge = cEdge || (o != own);
      o = isLand(c2) ? ownerIdx(c2) : own; cEdge = cEdge || (o != own);
      o = isLand(c3) ? ownerIdx(c3) : own; cEdge = cEdge || (o != own);
      o = isLand(c4) ? ownerIdx(c4) : own; cEdge = cEdge || (o != own);
      if (cEdge) col *= 0.33;
    }
    bool coast = !isLand(n1) || !isLand(n2) || !isLand(n3) || !isLand(n4);
    if (coast) col *= 0.5;
  }

  // ---- наведение и выбор ----
  if (id != 0 && id == uHover) col = mix(col, vec3(1.0), land ? 0.16 : 0.08);
  if (id != 0 && id == uSelected) {
    col = mix(col, vec3(1.0), land ? 0.22 : 0.12);
    bool selEdge = c1 != id || c2 != id || c3 != id || c4 != id;
    if (selEdge) col = uSelColor;
  }
  outColor = vec4(col, 1.0);
}
`;
