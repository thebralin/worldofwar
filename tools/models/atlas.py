# Атлас моделей карты: строка модели — 8 направлений (кадр 96×96), под ней — строка масок цвета страны.
# Выход: public/models/atlas.webp и src/render/modelAtlas.ts (строки, масштаб рендера, якорь основания).
# python3 tools/models/atlas.py  (после рендера в Blender: tools/models/rig.py + <модель>.py)
import json, os
from PIL import Image
ROOT = os.path.expanduser('~/dev/worldofwar')
OUT = f'{ROOT}/tools/models/out'
F = 96
MODELS = ['soldier_ancient', 'soldier_musket', 'soldier_modern', 'cavalry', 'tank', 'catapult', 'cannon',
          'galley', 'sailship', 'warship', 'plane', 'castle']
A = Image.new('RGBA', (F * 8, F * 2 * len(MODELS)), (0, 0, 0, 0))
meta = {}
for k, m in enumerate(MODELS):
    info = json.load(open(f'{OUT}/{m}.json'))
    for i in range(8):
        b = Image.open(f'{OUT}/{m}_{i}.png').convert('RGBA').resize((F, F), Image.LANCZOS)
        mk = Image.open(f'{OUT}/{m}_m{i}.png').convert('RGBA').resize((F, F), Image.LANCZOS)
        A.paste(b, (F * i, F * 2 * k)); A.paste(mk, (F * i, F * 2 * k + F))
    meta[m] = {'row': k, 'scale': info['scale'], 'anchorY': info['anchorY']}
os.makedirs(f'{ROOT}/public/models', exist_ok=True)
A.save(f'{ROOT}/public/models/atlas.webp', quality=88, method=6)  # webp: втрое меньше png
ts = ('// Сгенерировано tools/models/atlas.py — не править руками.\n'
      '// Модели карты (ночь на 12-е, 2026-12-12): строка row*2 — 8 направлений, row*2+1 — маска цвета страны.\n'
      f'export const MODEL_FRAME = {F};\n'
      f'export const MODEL_ATLAS = {json.dumps(meta, ensure_ascii=False, indent=2)} as const;\n'
      'export type ModelId = keyof typeof MODEL_ATLAS;\n')
open(f'{ROOT}/src/render/modelAtlas.ts', 'w').write(ts)
print(A.size, os.path.getsize(f'{ROOT}/public/models/atlas.webp'))
