"""Генератор карты мира World of War.

Выход (в public/map/):
  provinces.png   — текстура номеров провинций: id = R + G*256 (0 = нет провинции)
  terrain.jpg     — подложка: рельеф суши и море, без политических цветов
  map.json        — провинции: имя, суша/море, местность, центр, соседи, население, ресурс
  scenarios/264bc.json — страны и владельцы провинций для сценария 264 г. до н.э.

Запуск:  python tools/mapgen/generate.py
Нужно: numpy scipy shapely pyshp pillow
"""
import json, math, os, sys, time
import numpy as np
import shapefile
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(__file__))
from scenario_264bc import CAPITALS, COUNTRIES, PLACES, REGIONS

T0 = time.time()
def log(*a): print(f"[{time.time()-T0:6.1f}s]", *a, flush=True)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "map")
os.makedirs(os.path.join(OUT, "scenarios"), exist_ok=True)
rng = np.random.default_rng(20261118)

# ---------------- проекция Миллера ----------------
W = 6144
LAT_TOP, LAT_BOT = 80.0, -58.0
def miller(lat): return 1.25 * np.log(np.tan(np.pi / 4 + 0.4 * np.radians(lat)))
YT, YB = miller(LAT_TOP), miller(LAT_BOT)
SCALE = W / (2 * np.pi)
H = int(round((YT - YB) * SCALE))
def px(lon, lat):
    return ((np.asarray(lon) + 180.0) / 360.0 * W, (YT - miller(np.asarray(lat))) * SCALE)
def unpx(x, y):
    lon = np.asarray(x) / W * 360.0 - 180.0
    m = YT - np.asarray(y) / SCALE
    lat = np.degrees((np.arctan(np.exp(m / 1.25)) - np.pi / 4) / 0.4)
    return lon, lat
KM_PER_PX_EQ = 40075.0 / W
log("размер", W, H)

Q = 4  # шаг «грубой» сетки
QW, QH = W // Q, H // Q

# ---------------- шум ----------------
def noise(h, w, octaves, base, seed, ):
    g = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32); amp = 1.0; tot = 0.0
    for o in range(octaves):
        n = base * 2 ** o
        sig = max(w / (n * 2.5), 0.6)
        f = ndimage.gaussian_filter(g.standard_normal((h, w)).astype(np.float32), sig, mode="wrap")
        f /= f.std() + 1e-9
        out += f * amp; tot += amp; amp *= 0.5
    out /= tot
    return (out - out.min()) / (out.max() - out.min())
def up(a, order=1):
    return np.asarray(Image.fromarray(a.astype(np.float32), "F").resize((W, H), Image.BILINEAR), np.float32)

# ---------------- суша ----------------
r = shapefile.Reader(os.path.join(os.path.dirname(__file__), "data", "naturalearth_lowres.shp"))
img = Image.new("L", (W, H), 0); dr = ImageDraw.Draw(img)
for sh in r.shapes():
    pts = sh.points; parts = list(sh.parts) + [len(pts)]
    for a, b in zip(parts[:-1], parts[1:]):
        ring = np.array(pts[a:b])
        if ring[:, 1].max() < LAT_BOT: continue
        lat = np.clip(ring[:, 1], LAT_BOT - 1, LAT_TOP + 1)
        x, y = px(ring[:, 0], lat)
        dr.polygon(list(zip(x.tolist(), y.tolist())), fill=255)
land0 = np.array(img) > 0
log("растр суши")
# рваная береговая линия: искажаем координаты шумом
wx = (up(noise(QH, QW, 5, 60, 1)) - 0.5) * 14 + (up(noise(QH, QW, 3, 300, 2)) - 0.5) * 6
wy = (up(noise(QH, QW, 5, 60, 3)) - 0.5) * 14 + (up(noise(QH, QW, 3, 300, 4)) - 0.5) * 6
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
land = ndimage.map_coordinates(land0, [np.clip(yy + wy, 0, H - 1), np.clip(xx + wx, 0, W - 1)], order=0) > 0
del wx, wy
lab, n = ndimage.label(land); sizes = ndimage.sum(land, lab, range(1, n + 1))
land &= np.isin(lab, np.nonzero(sizes >= 40)[0] + 1)
sea_lab, n = ndimage.label(~land); sizes = ndimage.sum(~land, sea_lab, range(1, n + 1))
land |= np.isin(sea_lab, np.nonzero(sizes < 60)[0] + 1)
del lab, sea_lab
log("береговая линия")

del xx, yy

# ---------------- грубая сетка ----------------
qland = land[Q // 2::Q, Q // 2::Q][:QH, :QW]
qy, qx = np.mgrid[0:QH, 0:QW]
qlon, qlat = unpx(qx * Q + Q / 2, qy * Q + Q / 2)

# ---------------- рельеф ----------------
RIDGES = [
    [(5.5, 45.5), (7.5, 46.2), (10, 46.6), (13, 46.8), (15.5, 47.2)], [(-1.8, 42.8), (1.5, 42.6), (3, 42.4)],
    [(8.5, 44.2), (11, 43.9), (13.5, 42.3), (15.5, 40.8), (16.2, 39)], [(15, 45), (17.5, 43.5), (20, 42), (21.5, 40), (22, 38)],
    [(-8, 31), (-5, 32), (-1, 33.5), (3, 35.5), (8, 35.6)], [(29, 37), (32, 37), (35, 37.6), (38, 38.5), (42, 38.5)],
    [(22, 45.5), (25, 45.6), (26, 46.5), (25, 47.8), (22.5, 48.7), (19, 49.3)], [(23.5, 42.2), (26, 42.7)], [(-6, 40.5), (-3, 40.6)],
    [(37.5, 44.5), (41, 43.3), (44.5, 42.6), (48.5, 41.2)], [(43, 37.5), (46, 35), (49, 32.5), (52, 30), (56, 28)],
    [(49, 36.8), (52, 36), (55, 36.8), (59, 37.3)], [(62, 34.6), (66, 35), (70, 35.6), (72, 36.3)],
    [(73, 35.5), (77, 34), (80, 31), (84, 29), (88, 28), (92, 28), (95, 28.5), (97, 27.5)],
    [(75, 36.5), (80, 36), (85, 35.8), (90, 35.8), (95, 35), (100, 34)], [(70, 40), (75, 41.5), (80, 42.2), (85, 43), (90, 43.5)],
    [(85, 49.5), (89, 49), (93, 47), (97, 46)], [(59.5, 50), (59.5, 55), (60, 60), (60.5, 65), (63, 68)],
    [(6, 59), (8, 61.5), (11, 63), (14, 66), (17, 68)], [(37, 8), (38.5, 11), (39.5, 13.5)], [(27, -31), (29, -29.5), (30.5, -27)],
    [(-150, 61), (-140, 60), (-125, 55), (-120, 50), (-115, 46), (-111, 42), (-108, 38), (-106, 34)],
    [(-108, 30), (-105, 25), (-102, 21), (-98, 18.5), (-96, 17)], [(-78, 8), (-76, 3), (-78, -2), (-79, -6), (-76, -11), (-72, -15), (-69, -18), (-68.5, -23), (-69.5, -28), (-70, -33), (-71, -38), (-72, -44), (-73, -50)],
    [(-84, 34), (-81, 36.5), (-78, 39), (-75, 41.5), (-72, 44)], [(146, -38), (149, -35), (151, -31), (151.5, -27), (147, -20)],
    [(105, 34), (108, 33.5), (112, 33.8)], [(126, 66), (134, 66), (140, 64), (147, 63)], [(130, 32), (134, 34), (137, 36), (140, 38.5), (141, 41)],
    [(102, 28), (101, 25), (100, 21), (98.5, 17)], [(168, -45), (171, -43), (174, -40)],
]
PLATEAUS = [(76, 104, 28, 37, 0.55, "tibet"), (52, 62, 29, 36, 0.3, "iran"), (31, 42, 37, 40, 0.25, "anatolia"),
            (36, 42, 7, 13, 0.35, "ethiopia"), (-104, -97, 19, 24, 0.3, "mexico"), (-70, -65, -22, -15, 0.5, "altiplano"),
            (88, 97, 31, 35, 0.5, "tibet2"), (78, 88, 30, 35, 0.5, "tibet3")]
rimg = Image.new("L", (QW, QH), 0); rd = ImageDraw.Draw(rimg)
for rg in RIDGES:
    xs, ys = px([p[0] for p in rg], [p[1] for p in rg])
    rd.line(list(zip((xs / Q).tolist(), (ys / Q).tolist())), fill=255, width=2)
dist = ndimage.distance_transform_edt(np.array(rimg) == 0)
warp = noise(QH, QW, 4, 8, 11)
ridged = 1 - np.abs(noise(QH, QW, 5, 90, 12) * 2 - 1)
mmask = np.exp(-(dist / (5 + 6 * warp)) ** 2)
mount = mmask * 0.12 + mmask * (ridged ** 3) * 0.8
plateau = np.zeros((QH, QW), np.float32)
for lo0, lo1, la0, la1, hgt, _ in PLATEAUS:
    m = (qlon >= lo0) & (qlon <= lo1) & (qlat >= la0) & (qlat <= la1)
    plateau = np.maximum(plateau, m * hgt)
plateau = ndimage.gaussian_filter(plateau, 16) * 0.7
hills = noise(QH, QW, 6, 14, 13)
qh = mount + plateau + (hills ** 2) * 0.35
log("рельеф")

# ---------------- биомы (грубо) ----------------
DESERTS = [(-17, 33, 16, 31), (35, 58, 15, 31), (69, 74, 24, 29), (54, 62, 28, 35), (95, 115, 38, 46), (77, 90, 36, 41),
           (53, 64, 37, 43), (12, 25, -28, -18), (118, 142, -32, -19), (-71, -69, -28, -18), (-120, -108, 28, 40), (44, 52, 26, 35)]
STEPPE = [(30, 60, 44, 52), (60, 90, 42, 52), (90, 120, 42, 50), (-110, -95, 32, 52), (-65, -58, -40, -30), (-15, 40, 10, 16),
          (15, 35, -20, -8), (130, 150, -30, -18)]
JUNGLE = [(-78, -45, -12, 5), (10, 30, -5, 5), (95, 125, -8, 12), (-90, -77, 7, 18), (130, 150, -8, -2)]
def boxmask(boxes, soft=1.5):
    m = np.zeros((QH, QW), np.float32)
    for lo0, lo1, la0, la1 in boxes:
        m = np.maximum(m, ((qlon >= lo0) & (qlon <= lo1) & (qlat >= la0) & (qlat <= la1)).astype(np.float32))
    return ndimage.gaussian_filter(m, 10 * soft)
bn = noise(QH, QW, 4, 10, 21)
desert = np.clip(boxmask(DESERTS) * 1.4 + (bn - 0.5) * 0.6, 0, 1)
# долина Нила и Месопотамия — зелёные
green = np.zeros((QH, QW), np.float32)
for lo, la0, la1, wdt in [(31.2, 22, 30.8, 0.35), (44.5, 30.5, 36.5, 1.0)]:
    green = np.maximum(green, np.exp(-((qlon - lo) / wdt) ** 2) * ((qlat > la0) & (qlat < la1)))
desert *= 1 - 0.85 * ndimage.gaussian_filter(green, 2)
steppe = np.clip(boxmask(STEPPE) * 1.3 + (bn - 0.5) * 0.5, 0, 1) * (1 - desert)
jungle = np.clip(boxmask(JUNGLE) * 1.4, 0, 1) * (1 - desert)
boreal = np.clip((np.abs(qlat) - 50) / 6, 0, 1) * np.clip((66 - np.abs(qlat)) / 4, 0, 1) * (1 - steppe) * (1 - desert)
tundra = np.clip((np.abs(qlat) - 63) / 5, 0, 1)
ice = ((qlon > -55) & (qlon < -20) & (qlat > 66)).astype(np.float32) * np.clip((qh * 0 + 1), 0, 1)
ice = ndimage.gaussian_filter(ice, 8)
log("биомы")

# ---------------- текстура рельефа ----------------
def hexc(h): h = h.lstrip("#"); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32)
def mix(a, b, t): return a + (b - a) * t[..., None]
base = np.broadcast_to(hexc("#8a9e62"), (QH, QW, 3)).astype(np.float32)
base = mix(base, np.broadcast_to(hexc("#a3a067"), (QH, QW, 3)), steppe)
base = mix(base, np.broadcast_to(hexc("#5f7f4a"), (QH, QW, 3)), boreal * 0.8)
base = mix(base, np.broadcast_to(hexc("#4f7a3c"), (QH, QW, 3)), jungle)
base = mix(base, np.broadcast_to(hexc("#d6bd86"), (QH, QW, 3)), desert)
base = mix(base, np.broadcast_to(hexc("#98968a"), (QH, QW, 3)), tundra * 0.8)
rock = np.clip((qh - 0.3) / 0.4, 0, 1)
base = mix(base, np.broadcast_to(hexc("#8d8273"), (QH, QW, 3)), rock * 0.85)
snow = np.clip((qh - 0.95) / 0.3, 0, 1) * 0.8 + tundra * 0.15
base = mix(base, np.broadcast_to(hexc("#e9e8e2"), (QH, QW, 3)), np.clip(np.maximum(snow, ice), 0, 1))
# на полную
full = np.stack([up(base[..., i]) for i in range(3)], -1)
hfull = up(qh) + up(noise(QH, QW, 3, 120, 31)) * 0.035
hfull = ndimage.gaussian_filter(hfull, 1.0)
gy, gx = np.gradient(hfull * 45)
shade = np.clip(1.0 + (-gx - gy) * 1.1, 0.7, 1.2)
del gy, gx
grain = up(noise(QH, QW, 2, 300, 41))
full *= (shade * (0.95 + grain * 0.1))[..., None]
# море
dsea = ndimage.distance_transform_edt(~land).astype(np.float32)
v = np.clip(dsea / 90, 0, 1) ** 0.6
seaimg = mix(np.broadcast_to(hexc("#2f5878"), (H, W, 3)), np.broadcast_to(hexc("#1b324c"), (H, W, 3)), v)
seaimg *= (0.97 + grain * 0.06)[..., None]
terrain = np.where(land[..., None], full, seaimg)
coast = land & ndimage.binary_dilation(~land)
terrain[coast] *= 0.55
del full, seaimg
Image.fromarray(np.clip(terrain, 0, 255).astype(np.uint8)).save(os.path.join(OUT, "terrain.jpg"), quality=88)
del terrain
log("terrain.jpg")

# ---------------- семена провинций ----------------
core = ((qlon > -12) & (qlon < 125) & (qlat > 5) & (qlat < 56)).astype(np.float32)
core = ndimage.gaussian_filter(core, 20)
dens = (0.45 + 1.6 * core) * (1 - 0.55 * desert) * (1 - 0.6 * tundra) * (1 - 0.4 * boreal)
lat_area = np.cos(np.radians(qlat)) ** 2  # Миллер растягивает высокие широты — компенсируем
dens = dens * qland
def sample(weights, k, seed):
    p = weights.ravel() / weights.sum()
    idx = np.random.default_rng(seed).choice(p.size, k, replace=False, p=p)
    return np.stack([idx % QW, idx // QW], 1).astype(np.float32) + 0.5
def lloyd(seeds, mask, weights, iters):
    ys, xs = np.nonzero(mask); wts = weights[ys, xs]
    pts = np.stack([xs + 0.5, ys + 0.5], 1)
    for _ in range(iters):
        _, nn = cKDTree(seeds).query(pts, workers=-1)
        sw = np.bincount(nn, wts, len(seeds)) + 1e-9
        cx = np.bincount(nn, wts * pts[:, 0], len(seeds)) / sw
        cy = np.bincount(nn, wts * pts[:, 1], len(seeds)) / sw
        ok = sw > 1e-6
        seeds[ok, 0] = cx[ok]; seeds[ok, 1] = cy[ok]
    return seeds
N_LAND = 2700
weights = dens * (1 / np.clip(lat_area, 0.15, 1))  # плотнее на экране там, где растянуто
pix_w = np.clip(dens, 1e-3, None) ** 1.0 / np.clip(lat_area, 0.15, 1) ** 0
lseeds = sample(dens / np.clip(lat_area, 0.15, 1) ** 0.5 * qland + 1e-12 * qland, N_LAND, 1)
lseeds = lloyd(lseeds, qland, dens / np.clip(lat_area, 0.15, 1) ** 0.5, 5)
# острова без семян
lab, n = ndimage.label(qland)
has = np.zeros(n + 1, bool)
sx = np.clip(lseeds[:, 0].astype(int), 0, QW - 1); sy = np.clip(lseeds[:, 1].astype(int), 0, QH - 1)
has[lab[sy, sx]] = True
sizes = ndimage.sum(qland, lab, range(1, n + 1))
extra = []
for i in range(1, n + 1):
    if not has[i] and sizes[i - 1] >= 30:
        ys, xs = np.nonzero(lab == i); k = len(ys) // 2
        order = np.lexsort((xs, ys)); extra.append((xs[order[k]] + 0.5, ys[order[k]] + 0.5))
if extra: lseeds = np.vstack([lseeds, np.array(extra, np.float32)])
# семена должны лежать на суше
_, nn = cKDTree(np.stack(np.nonzero(qland)[::-1], 1) + 0.5).query(lseeds)
lp = np.stack(np.nonzero(qland)[::-1], 1) + 0.5
lseeds = lp[nn].astype(np.float32)
lseeds = np.unique(lseeds, axis=0)
log("семена суши", len(lseeds), "островных", len(extra))
qsea = ~qland & (qlat < 78)
N_SEA = 420
sseeds = sample(qsea.astype(np.float32), N_SEA, 2)
sseeds = lloyd(sseeds, qsea, qsea.astype(np.float32), 5)
log("семена моря", len(sseeds))

# ---------------- назначение пикселей ----------------
NL = len(lseeds)
ID = np.zeros((H, W), np.int32)
bwx = (up(noise(QH, QW, 4, 50, 51)) - 0.5) * 16
bwy = (up(noise(QH, QW, 4, 50, 52)) - 0.5) * 16
ltree = cKDTree(lseeds * Q); stree = cKDTree(sseeds * Q)
CH = 256
for y0 in range(0, H, CH):
    y1 = min(H, y0 + CH)
    yy, xx = np.mgrid[y0:y1, 0:W]
    qx_ = xx + bwx[y0:y1]; qy_ = yy + bwy[y0:y1]
    pts = np.stack([qx_.ravel(), qy_.ravel()], 1)
    lm = land[y0:y1].ravel()
    out = np.zeros(pts.shape[0], np.int32)
    if lm.any(): out[lm] = ltree.query(pts[lm], workers=-1)[1] + 1
    sm = ~lm
    if sm.any(): out[sm] = stree.query(pts[sm], workers=-1)[1] + 1 + NL
    ID[y0:y1] = out.reshape(y1 - y0, W)
del bwx, bwy
# морские зоны у полюса (выше 78°) — без провинции
ID[:int(px(0, 78)[1]), :][~land[:int(px(0, 78)[1]), :]] = 0
log("назначение пикселей")

# Сжимаем номера: убираем пустые
used = np.unique(ID); used = used[used > 0]
is_sea_old = used > NL
order = np.concatenate([used[~is_sea_old], used[is_sea_old]])
remap = np.zeros(ID.max() + 1, np.int32); remap[order] = np.arange(1, len(order) + 1)
ID = remap[ID]
NLAND = int((~is_sea_old).sum()); NTOT = len(order)
log("провинций суши", NLAND, "морских зон", NTOT - NLAND)

# ---------------- соседство ----------------
def pairs(a, b):
    m = a != b
    lo = np.minimum(a[m], b[m]); hi = np.maximum(a[m], b[m])
    return lo.astype(np.int64) * 65536 + hi
pr = np.unique(np.concatenate([pairs(ID[:, 1:], ID[:, :-1]), pairs(ID[1:, :], ID[:-1, :]),
                               pairs(ID[:, :1], ID[:, -1:])]))
neigh = [[] for _ in range(NTOT + 1)]
for code in pr:
    a, b = int(code // 65536), int(code % 65536)
    if a == 0 or b == 0: continue
    neigh[a].append(b); neigh[b].append(a)
log("соседство", len(pr))

# ---------------- проливы ----------------
# Армии могут переправляться через узкие проливы (Мессина, Босфор, Гибралтар…): ищем сушу
# другой провинции на расстоянии до STRAIT_PX по прямой через море.
STRAIT_PX = 40
ID2 = ID[::2, ::2]
land2 = (ID2 > 0) & (ID2 <= NLAND)
coast2 = land2 & ~ndimage.binary_erosion(land2, iterations=1, border_value=1)
straits = set()
for k in range(16):
    ang = 2 * np.pi * k / 16
    alive = coast2.copy()
    for d in range(1, STRAIT_PX // 2 + 1):
        dx, dy = int(round(np.cos(ang) * d)), int(round(np.sin(ang) * d))
        sh = np.roll(np.roll(ID2, -dy, axis=0), -dx, axis=1)
        if dy > 0: sh[-dy:, :] = 0
        if dy < 0: sh[:-dy, :] = 0
        is_land = (sh > 0) & (sh <= NLAND)
        hit = alive & is_land & (sh != ID2)
        if d >= 2 and hit.any():
            a_ = ID2[hit]; b_ = sh[hit]
            for code in np.unique(np.minimum(a_, b_).astype(np.int64) * 65536 + np.maximum(a_, b_)):
                straits.add(int(code))
        alive &= ~is_land
        if not alive.any(): break
strait_links = [[] for _ in range(NTOT + 1)]
for code in straits:
    a, b = code // 65536, code % 65536
    if b in neigh[a]: continue
    strait_links[a].append(b); strait_links[b].append(a)
log("проливов", sum(len(x) for x in strait_links) // 2)

# ---------------- свойства провинций ----------------
idx = np.arange(1, NTOT + 1)
area = ndimage.sum(np.ones_like(ID, np.float32), ID, idx)
ys_, xs_ = np.mgrid[0:H, 0:W]
cx = ndimage.sum(xs_.astype(np.float32), ID, idx) / np.maximum(area, 1)
cy = ndimage.sum(ys_.astype(np.float32), ID, idx) / np.maximum(area, 1)
del ys_, xs_
# центр внутри провинции
cxi = np.clip(cx.astype(int), 0, W - 1); cyi = np.clip(cy.astype(int), 0, H - 1)
bad = ID[cyi, cxi] != idx
qID = ID[Q // 2::Q, Q // 2::Q][:QH, :QW]
for i in np.nonzero(bad)[0]:
    ys, xs = np.nonzero(qID == idx[i])
    if len(ys):
        d = (xs * Q - cx[i]) ** 2 + (ys * Q - cy[i]) ** 2; k = np.argmin(d)
        cx[i], cy[i] = xs[k] * Q + Q / 2, ys[k] * Q + Q / 2
# усреднённые биомы
def pmean(a):
    return ndimage.mean(a, qID, idx)
m_h, m_des, m_ste, m_jun, m_bor, m_tun = [pmean(a) for a in (qh, desert, steppe, jungle, boreal, tundra)]
m_rough = pmean(mount)
plon, plat = unpx(cx, cy)
provinces = []
place_tree = None
for i in range(NTOT):
    pid = i + 1; sea = pid > NLAND
    if sea:
        terr = "sea"
    elif m_h[i] > 0.62 or m_rough[i] > 0.45: terr = "mountains"
    elif m_des[i] > 0.55: terr = "desert"
    elif m_tun[i] > 0.5: terr = "tundra"
    elif m_jun[i] > 0.5: terr = "jungle"
    elif m_h[i] > 0.36: terr = "hills"
    elif m_bor[i] > 0.45: terr = "forest"
    elif m_ste[i] > 0.5: terr = "steppe"
    else: terr = "forest" if rng.random() < 0.3 else "plains"
    provinces.append({"id": pid, "sea": bool(sea), "terrain": terr, "x": round(float(cx[i]), 1), "y": round(float(cy[i]), 1),
                      "area": int(area[i]), "lon": round(float(plon[i]), 2), "lat": round(float(plat[i]), 2),
                      "neighbors": sorted(neigh[pid])})
    if strait_links[pid]: provinces[-1]["straits"] = sorted(strait_links[pid])
# население (тыс.) и ресурсы
POP_BY = {"plains": 60, "forest": 30, "hills": 35, "mountains": 15, "desert": 6, "tundra": 3, "jungle": 18, "steppe": 20}
core_full = ndimage.map_coordinates(core, [np.clip(cy / Q, 0, QH - 1), np.clip(cx / Q, 0, QW - 1)], order=1)
for i, p in enumerate(provinces):
    if p["sea"]: continue
    coastal = any(provinces[n - 1]["sea"] for n in p["neighbors"])
    base_pop = POP_BY[p["terrain"]] * (0.6 + 1.8 * core_full[i]) * (1.25 if coastal else 1.0)
    p["pop"] = int(max(1, base_pop * (0.6 + 0.8 * rng.random())))
    p["coastal"] = bool(coastal)
    t = p["terrain"]; roll = rng.random(); res = None
    if t in ("mountains", "hills") and roll < 0.22: res = "iron"
    elif t in ("plains", "steppe") and roll < 0.14: res = "horses"
    elif t in ("forest", "jungle") and roll < 0.16: res = "wood"
    elif t in ("hills", "mountains") and roll < 0.30: res = "copper"
    elif t == "desert" and roll < 0.08: res = "oil"
    elif t in ("plains", "hills") and roll < 0.20: res = "coal"
    elif t == "jungle" and roll < 0.30: res = "rubber"
    elif t == "desert" and roll < 0.12: res = "saltpeter"
    if res: p["resource"] = res

# ---------------- имена ----------------
land_idx = [p["id"] for p in provinces if not p["sea"]]
named = {}
for name, lo, la in PLACES:
    x, y = px(lo, la); xi, yi = int(x), int(y)
    if 0 <= xi < W and 0 <= yi < H:
        pid = int(ID[yi, xi])
        if pid == 0 or provinces[pid - 1]["sea"]:
            # ближайшая суша
            d = [(abs(provinces[q - 1]["x"] - x) + abs(provinces[q - 1]["y"] - y), q) for q in land_idx]
            pid = min(d)[1]
        if pid not in named: named[pid] = name
counters = {}
for p in provinces:
    if p["id"] in named: p["name"] = named[p["id"]]; p["city"] = True; continue
    if p["sea"]:
        reg = "Море"
    else:
        reg = "Земли"
        for rn, lo0, lo1, la0, la1 in REGIONS:
            if lo0 <= p["lon"] <= lo1 and la0 <= p["lat"] <= la1: reg = rn; break
    counters[reg] = counters.get(reg, 0) + 1
    p["name"] = f"{reg} {counters[reg]}"
log("имена: исторических", len(named))

# ---------------- сценарий ----------------
seed_list = []
for cid, cname, col, pts in COUNTRIES:
    for lo, la, rad in pts:
        seed_list.append((cid, lo, la, rad))
def gdist(lo1, la1, lo2, la2):
    p1, p2 = np.radians(la1), np.radians(la2); dl = np.radians(lo2 - lo1)
    return 6371 * np.arccos(np.clip(np.sin(p1) * np.sin(p2) + np.cos(p1) * np.cos(p2) * np.cos(dl), -1, 1))
owners = {}
for p in provinces:
    if p["sea"]: continue
    best = None
    for cid, lo, la, rad in seed_list:
        d = gdist(p["lon"], p["lat"], lo, la)
        if d <= rad and (best is None or d / rad < best[0]): best = (d / rad, cid)
    if best: owners[p["id"]] = best[1]
countries = []
for cid, cname, col, pts in COUNTRIES:
    mine = [pid for pid, c in owners.items() if c == cid]
    if not mine: log("! пустая страна", cid); continue
    lo, la, _ = pts[0]
    cap = min(mine, key=lambda q: gdist(provinces[q - 1]["lon"], provinces[q - 1]["lat"], lo, la))
    want = CAPITALS.get(cid)
    hist = [q for q in mine if provinces[q - 1]["name"] == want]
    if hist: cap = hist[0]
    elif want and not provinces[cap - 1].get("city"):
        provinces[cap - 1]["name"] = want
    provinces[cap - 1]["city"] = True
    countries.append({"id": cid, "name": cname, "color": col, "capital": cap})
scenario = {"id": "264bc", "name": "Античность: 264 г. до н.э.", "year": -264, "era": 1,
            "countries": countries, "owners": {str(k): v for k, v in sorted(owners.items())}}
json.dump(scenario, open(os.path.join(OUT, "scenarios", "264bc.json"), "w"), ensure_ascii=False)
log("стран", len(countries), "провинций с владельцем", len(owners))

# ---------------- запись ----------------
rgb = np.zeros((H, W, 3), np.uint8)
rgb[..., 0] = ID & 255; rgb[..., 1] = (ID >> 8) & 255
Image.fromarray(rgb).save(os.path.join(OUT, "provinces.png"), optimize=True)
meta = {"width": W, "height": H, "projection": "miller", "latTop": LAT_TOP, "latBottom": LAT_BOT,
        "landCount": NLAND, "provinces": provinces}
json.dump(meta, open(os.path.join(OUT, "map.json"), "w"), ensure_ascii=False, separators=(",", ":"))
log("готово")
