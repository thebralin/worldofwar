# Пехота XX–XXI вв. (поколения 5–6, десант): трое в касках, с винтовками; мундир — цвет страны (темнее), у одного — флажок.
cam = reset(); R = root()
skin = mat('skin', (0.85, 0.62, 0.45))
team = mat('team', (0.55, 0.55, 0.55), team=True)
olive = mat('olive', (0.3, 0.33, 0.2))
black = mat('black', (0.1, 0.1, 0.11))
gun = mat('gun', (0.18, 0.18, 0.2), rough=0.4, metal=0.5)
pack = mat('pack', (0.38, 0.33, 0.22))

def soldier(x, y, flag=False):
    part('cube', (x, y + 0.12, 0.3), (0.18, 0.15, 0.6), m=olive)
    part('cube', (x, y - 0.12, 0.3), (0.18, 0.15, 0.6), m=olive)
    part('cube', (x, y + 0.12, 0.08), (0.24, 0.17, 0.16), m=black)
    part('cube', (x, y - 0.12, 0.08), (0.24, 0.17, 0.16), m=black)
    part('cube', (x, y, 0.88), (0.42, 0.56, 0.6), m=team, bevel=0.05)   # куртка
    part('cube', (x - 0.27, y, 0.95), (0.18, 0.42, 0.45), m=pack, bevel=0.04)  # ранец
    part('sphere', (x + 0.03, y, 1.42), (0.4, 0.4, 0.42), m=skin, verts=10)
    part('sphere', (x, y, 1.55), (0.52, 0.52, 0.36), m=olive, verts=12)  # каска
    part('cyl', (x, y, 1.47), (0.56, 0.56, 0.05), m=olive, verts=12)
    # винтовка наперевес
    part('cube', (x + 0.32, y - 0.28, 0.95), (0.95, 0.07, 0.1), rot=(0, -25, 0), m=gun)
    part('cube', (x + 0.05, y - 0.28, 0.82), (0.25, 0.08, 0.14), rot=(0, -25, 0), m=pack)
    if flag:
        part('cyl', (x - 0.1, y + 0.36, 1.3), (0.05, 0.05, 2.4), m=gun, verts=6)
        part('cube', (x - 0.38, y + 0.36, 2.25), (0.55, 0.04, 0.38), m=team)

soldier(0.45, 0)
soldier(-0.45, 0.7, flag=True)
soldier(-0.45, -0.7)
