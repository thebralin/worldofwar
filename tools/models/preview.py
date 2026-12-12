# Лист предпросмотра: 8 направлений модели и её маска, на «траве» (python3 tools/models/preview.py <id>)
import sys, os
from PIL import Image
OUT = os.path.expanduser('~/dev/worldofwar/tools/models/out')
name = sys.argv[1]
W = Image.new('RGBA', (128 * 8, 256), (70, 110, 60, 255))
for i in range(8):
    b = Image.open(f'{OUT}/{name}_{i}.png').convert('RGBA'); W.alpha_composite(b, (128 * i, 0))
    m = Image.open(f'{OUT}/{name}_m{i}.png').convert('RGBA'); W.alpha_composite(m, (128 * i, 128))
W.save(f'/tmp/claude-1000/sheet_{name}.png')
