# Стенд для моделей карты (ночь на 12-е, 2026-12-12): low-poly модели собираются кодом,
# рендерятся с 8 сторон (камера сверху под углом, как на карте) в PNG 128×128 с прозрачным фоном
# плюс маска «цвета страны» (белым — детали, которые в игре красятся в цвет хозяина).
# Запуск в Blender: exec(open('tools/models/rig.py').read()); затем код модели (tools/models/<id>.py).
import bpy, math, os
from mathutils import Vector

OUT = os.path.expanduser('~/dev/worldofwar/tools/models/out')
SIZE = 128
DIRS = 8
ELEV = math.radians(50)  # угол камеры над горизонтом

def reset():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)
    sc = bpy.context.scene
    try: sc.render.engine = 'BLENDER_EEVEE_NEXT'
    except TypeError:
        try: sc.render.engine = 'BLENDER_EEVEE'
        except TypeError as e: print('engine', e)
    sc.render.resolution_x = sc.render.resolution_y = SIZE
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    try: sc.view_settings.view_transform = 'Standard'
    except TypeError: pass
    try: sc.eevee.taa_render_samples = 16
    except Exception: pass
    # мир: мягкий свет со всех сторон
    w = sc.world or bpy.data.worlds.new('World'); sc.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (0.75, 0.78, 0.85, 1); bg.inputs[1].default_value = 0.45
    # солнце сверху-слева (как свет на карте)
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    sun.data.energy = 2.6; sun.rotation_euler = (math.radians(40), math.radians(-25), math.radians(-35))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    cam.data.type = 'ORTHO'
    sc.collection.objects.link(cam); sc.camera = cam
    # обводка — читается на любой карте
    sc.render.use_freestyle = True
    sc.render.line_thickness_mode = 'ABSOLUTE'; sc.render.line_thickness = 1.1
    vl = sc.view_layers[0]; vl.use_freestyle = True
    ls = vl.freestyle_settings.linesets[0] if vl.freestyle_settings.linesets else vl.freestyle_settings.linesets.new('L')
    ls.select_by_visibility = True
    ls.linestyle.color = (0.05, 0.05, 0.06); ls.linestyle.thickness = 1.1
    return cam

def mat(name, color, team=False, rough=0.8, metal=0.0, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        try: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 2
        except KeyError: pass
    m['team'] = team
    return m

ROOT = None
def root():
    global ROOT
    ROOT = bpy.data.objects.new('Root', None); bpy.context.scene.collection.objects.link(ROOT)
    return ROOT

def part(kind, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), m=None, verts=8, parent=None, bevel=0):
    """Примитив (cube/cyl/cone/sphere/ico) — сразу ребёнок Root, с материалом"""
    ops = bpy.ops.mesh
    if kind == 'cube': ops.primitive_cube_add(size=1)
    elif kind == 'cyl': ops.primitive_cylinder_add(vertices=verts, radius=0.5, depth=1)
    elif kind == 'cone': ops.primitive_cone_add(vertices=verts, radius1=0.5, radius2=0, depth=1)
    elif kind == 'sphere': ops.primitive_uv_sphere_add(segments=verts, ring_count=max(4, verts // 2), radius=0.5)
    elif kind == 'ico': ops.primitive_ico_sphere_add(subdivisions=1, radius=0.5)
    o = bpy.context.active_object
    o.location = loc; o.scale = scale; o.rotation_euler = tuple(math.radians(r) for r in rot)
    if m: o.data.materials.append(m)
    if bevel:
        bm = o.modifiers.new('B', 'BEVEL'); bm.width = bevel; bm.segments = 1
    o.parent = parent or ROOT
    bpy.ops.object.shade_flat()
    return o

def frame(cam, margin=1.04):
    """Камера смотрит с юга под ELEV. Кадр — впритык по всем 8 поворотам; по горизонтали центр — ось модели
    (точка опоры). Возвращает якорь: где на картинке (доли 0..1) стоит основание модели."""
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    se, ce = math.sin(ELEV), math.cos(ELEV)
    xm = 0; umin = 1e9; umax = -1e9
    base = ROOT.rotation_euler.z
    for i in range(DIRS):
        ROOT.rotation_euler.z = base + i * 2 * math.pi / DIRS
        bpy.context.view_layer.update()
        for o in objs:
            for c in o.bound_box:
                p = o.matrix_world @ Vector(c)
                xm = max(xm, abs(p.x)); u = p.y * se + p.z * ce
                umin = min(umin, u); umax = max(umax, u)
    ROOT.rotation_euler.z = base; bpy.context.view_layer.update()
    scale = max(2 * xm, umax - umin) * margin
    cam.data.ortho_scale = scale
    uc = (umin + umax) / 2
    # центр кадра — точка (0, y, z) с p.y*se + p.z*ce = uc на луче камеры через ось модели
    d = 30
    cy, cz = uc * se, uc * ce  # точка на оси «вверх» камеры
    cam.location = (0, cy - d * ce, cz + d * se)
    cam.rotation_euler = (math.pi / 2 - ELEV, 0, 0)
    # основание модели (0,0,0) на картинке: u=0 → сверху вниз
    ay = 0.5 + uc / scale
    return {'scale': round(scale, 3), 'anchorY': round(ay, 4)}

def render(name, cam, dirs=DIRS):
    """8 направлений: кадр i — модель смотрит под углом i*45° от «вправо» против часовой (на экране)"""
    info = frame(cam)
    sc = bpy.context.scene
    os.makedirs(OUT, exist_ok=True)
    base_rot = ROOT.rotation_euler.z
    for i in range(dirs):
        ROOT.rotation_euler.z = base_rot + i * 2 * math.pi / dirs
        sc.render.filepath = f'{OUT}/{name}_{i}.png'
        bpy.ops.render.render(write_still=True)
    # маска: детали цвета страны — белым, остальное — «дырка» (holdout), обводки нет
    saved = {}
    for m in bpy.data.materials:
        nt = m.node_tree; out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        saved[m.name] = out.inputs[0].links[0].from_socket if out.inputs[0].links else None
        if m.get('team'):
            e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (1, 1, 1, 1); e.inputs[1].default_value = 1
        else:
            e = nt.nodes.new('ShaderNodeHoldout')
        e.name = '__mask'; nt.links.new(e.outputs[0], out.inputs[0])
    sc.render.use_freestyle = False
    try:
        for i in range(dirs):
            ROOT.rotation_euler.z = base_rot + i * 2 * math.pi / dirs
            sc.render.filepath = f'{OUT}/{name}_m{i}.png'
            bpy.ops.render.render(write_still=True)
    finally:
        sc.render.use_freestyle = True
        for m in bpy.data.materials:
            nt = m.node_tree; out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
            if saved.get(m.name): nt.links.new(saved[m.name], out.inputs[0])
            for n in [n for n in nt.nodes if n.name.startswith('__mask')]: nt.nodes.remove(n)
        ROOT.rotation_euler.z = base_rot
    import json
    json.dump(info, open(f'{OUT}/{name}.json', 'w'))
    print('rendered', name, info)
    return info
