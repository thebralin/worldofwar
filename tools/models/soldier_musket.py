# Пехота эпохи пороха (поколения 3–4): три мушкетёра в мундирах цвета страны, кивера, ружья со штыками; у среднего — знамя.
cam = reset(); R = root()
skin = mat('skin', (0.85, 0.62, 0.45))
team = mat('team', (0.68, 0.68, 0.68), team=True)
white = mat('white', (0.92, 0.92, 0.88))
black = mat('black', (0.1, 0.1, 0.12))
wood = mat('wood', (0.4, 0.25, 0.13))
iron = mat('iron', (0.72, 0.74, 0.78), rough=0.35, metal=0.7)
gold = mat('gold', (0.85, 0.68, 0.25), rough=0.4, metal=0.6)

def soldier(x, y, flag=False):
    part('cube', (x, y + 0.12, 0.3), (0.18, 0.15, 0.6), m=white)      # штаны
    part('cube', (x, y - 0.12, 0.3), (0.18, 0.15, 0.6), m=white)
    part('cube', (x, y + 0.12, 0.1), (0.24, 0.17, 0.2), m=black)      # сапоги
    part('cube', (x, y - 0.12, 0.1), (0.24, 0.17, 0.2), m=black)
    part('cube', (x, y, 0.9), (0.4, 0.55, 0.62), m=team, bevel=0.04)  # мундир
    part('cube', (x + 0.21, y, 0.9), (0.02, 0.5, 0.08), rot=(35, 0, 0), m=white)   # перевязи
    part('cube', (x + 0.21, y, 0.9), (0.02, 0.5, 0.08), rot=(-35, 0, 0), m=white)
    part('cube', (x, y, 1.18), (0.42, 0.62, 0.08), m=gold)             # эполеты
    part('sphere', (x + 0.03, y, 1.45), (0.42, 0.42, 0.44), m=skin, verts=10)
    part('cyl', (x, y, 1.78), (0.4, 0.4, 0.42), m=black, verts=10)     # кивер
    part('cyl', (x + 0.08, y, 1.62), (0.42, 0.42, 0.05), m=black, verts=10)  # козырёк
    part('sphere', (x + 0.2, y, 1.86), (0.1, 0.12, 0.12), m=team, verts=8)  # кокарда
    if flag:
        part('cyl', (x, y - 0.36, 1.35), (0.07, 0.07, 2.7), m=wood, verts=6)
        part('cube', (x - 0.4, y - 0.36, 2.35), (0.8, 0.05, 0.55), m=team)
        part('sphere', (x, y - 0.36, 2.72), (0.16, 0.16, 0.16), m=gold, verts=8)
    else:
        # ружьё на плече, штык вверх
        part('cyl', (x + 0.05, y - 0.33, 1.25), (0.08, 0.08, 1.5), rot=(0, 8, 0), m=wood, verts=6)
        part('cyl', (x + 0.16, y - 0.33, 2.15), (0.04, 0.04, 0.45), rot=(0, 8, 0), m=iron, verts=6)

soldier(0.45, 0)
soldier(-0.45, 0.7, flag=True)
soldier(-0.45, -0.7)
