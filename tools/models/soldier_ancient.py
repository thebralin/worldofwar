# Античная/средневековая пехота (поколения 1–2): три легионера — щит, копьё, шлем с гребнем; у среднего — значок.
cam = reset(); R = root()
skin = mat('skin', (0.85, 0.62, 0.45))
team = mat('team', (0.85, 0.85, 0.85), team=True)
bronze = mat('bronze', (0.72, 0.52, 0.22), rough=0.4, metal=0.7)
wood = mat('wood', (0.42, 0.27, 0.14))
iron = mat('iron', (0.6, 0.62, 0.66), rough=0.35, metal=0.8)
dark = mat('dark', (0.22, 0.18, 0.15))

def soldier(x, y, standard=False):
    # смотрит в +X; левая рука — +Y (щит), правая — −Y (копьё)
    part('cube', (x, y + 0.09, 0.32), (0.13, 0.11, 0.62), m=dark)      # ноги
    part('cube', (x, y - 0.09, 0.32), (0.13, 0.11, 0.62), m=dark)
    part('cube', (x, y, 0.85), (0.3, 0.42, 0.5), m=team, bevel=0.03)   # туника
    part('cube', (x, y, 1.08), (0.32, 0.44, 0.14), m=bronze)            # наплечник/пояс
    part('sphere', (x + 0.02, y, 1.32), (0.3, 0.3, 0.32), m=skin, verts=10)  # голова
    part('sphere', (x, y, 1.4), (0.34, 0.34, 0.26), m=bronze, verts=10)     # шлем
    part('cube', (x - 0.02, y, 1.56), (0.34, 0.06, 0.14), m=team)            # гребень
    # щит (скутум) слева, слегка вперёд
    part('cube', (x + 0.18, y + 0.3, 0.8), (0.12, 0.42, 0.78), m=team, bevel=0.04)
    part('sphere', (x + 0.25, y + 0.3, 0.8), (0.08, 0.12, 0.12), m=bronze, verts=8)  # умбон
    if standard:
        # значок: древко и полотнище цвета страны с орлом
        part('cyl', (x, y - 0.26, 1.15), (0.05, 0.05, 2.3), m=wood, verts=6)
        part('cube', (x, y - 0.26, 2.05), (0.04, 0.42, 0.36), m=team)
        part('sphere', (x, y - 0.26, 2.34), (0.16, 0.16, 0.16), m=bronze, verts=8)
    else:
        # копьё под углом вперёд
        part('cyl', (x + 0.15, y - 0.26, 1.05), (0.04, 0.04, 2.0), rot=(0, 20, 0), m=wood, verts=6)
        part('cone', (x + 0.5, y - 0.26, 2.0), (0.09, 0.09, 0.28), rot=(0, 20, 0), m=iron, verts=6)

soldier(0.35, 0, standard=False)
soldier(-0.35, 0.55, standard=True)
soldier(-0.35, -0.55)
# тень рисует игра (мягкий эллипс под моделью)
