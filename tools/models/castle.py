# Замок столицы: стены и четыре башни из камня, донжон, крыши и знамя цвета страны.
cam = reset(); R = root()
stone = mat('stone', (0.7, 0.66, 0.58)); dark = mat('dark', (0.35, 0.32, 0.28))
team = mat('team', (0.72, 0.72, 0.72), team=True); wood = mat('wood', (0.35, 0.22, 0.12))
L = 2.2
for x in (L / 2, -L / 2):
    part('cube', (x, 0, 0.5), (0.3, L, 1.0), m=stone)
for y in (L / 2, -L / 2):
    part('cube', (0, y, 0.5), (L, 0.3, 1.0), m=stone)
for x in (L / 2, -L / 2):
    for y in (L / 2, -L / 2):
        part('cyl', (x, y, 0.75), (0.65, 0.65, 1.5), m=stone, verts=8)
        part('cone', (x, y, 1.85), (0.8, 0.8, 0.7), m=team, verts=8)
part('cube', (0, 0, 1.15), (1.1, 1.1, 2.3), m=stone, bevel=0.03)                # донжон
part('cone', (0, 0, 2.75), (1.55, 1.55, 0.9), m=team, verts=4, rot=(0, 0, 45))
part('cube', (L / 2 + 0.16, 0, 0.35), (0.04, 0.55, 0.7), m=wood)                # ворота
part('cyl', (0, 0, 3.6), (0.05, 0.05, 1.2), m=dark, verts=6)                     # флагшток
part('cube', (-0.3, 0, 3.95), (0.6, 0.04, 0.4), m=team)
