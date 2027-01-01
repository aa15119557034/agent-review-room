"""Shared tools for the street kit models. Run with Blender's Python module (pip install bpy==5.3.1 pillow).
Everything is modelled in metres with x right, y up, z forward, and turned to Blender's axes only on export."""
import bpy, bmesh, math
from mathutils import Matrix, Vector

PALETTE = {}  # name -> (r, g, b, roughness, metalness), sRGB bytes
def swatch(name, colour, rough=.6, metal=0.):
    h = colour.lstrip('#')
    PALETTE[name] = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (rough, metal)
    return name

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PALETTE.clear()

parts = []  # (object, swatch or None, material group)
item = ['']  # set item[0] to put the parts that follow into one of several models in the file
def link(bm, name='part'):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return o
def add(o, colour, group='body', smooth=38, bend=True):
    o['colour'] = colour or ''; o['group'] = group; o['smooth'] = smooth; o['bend'] = bend; o['item'] = item[0]
    parts.append(o); return o
def drop(*objects):
    for o in objects: bpy.data.objects.remove(o, do_unlink=True)

# ------------------------------------------------------------ outlines
def rounded(points, r, n=5):
    """Polygon with its corners rounded. r: one radius or one per corner."""
    out, k = [], len(points)
    for i, p in enumerate(points):
        p = Vector(p); a = Vector(points[i - 1]) - p; b = Vector(points[(i + 1) % k]) - p
        rad = r[i] if isinstance(r, (list, tuple)) else r
        half = a.angle(b) / 2
        if rad <= 0 or half > math.pi / 2 - .02: out.append(tuple(p)); continue
        cut = min(rad / math.tan(half), a.length * .49, b.length * .49); rad = cut * math.tan(half)
        s, e = p + a.normalized() * cut, p + b.normalized() * cut
        c = p + (a.normalized() + b.normalized()).normalized() * (rad / math.sin(half))
        u, v = s - c, e - c; ang = u.angle(v)
        for j in range(n + 1):
            t = j / n
            out.append(tuple(c + (u * math.sin((1 - t) * ang) + v * math.sin(t * ang)) / math.sin(ang)))
    return out
def grow(points, d):
    """Move every side of a polygon outwards by d."""
    k = len(points); area = sum(points[i - 1][0] * points[i][1] - points[i][0] * points[i - 1][1] for i in range(k)); s = 1 if area > 0 else -1
    out = []
    for i in range(k):
        p = Vector(points[i]); a = (p - Vector(points[i - 1])); b = (Vector(points[(i + 1) % k]) - p)
        if a.length < 1e-7: a = b
        if b.length < 1e-7: b = a
        na, nb = Vector((a.y, -a.x)).normalized() * s, Vector((b.y, -b.x)).normalized() * s
        m = na + nb
        out.append(tuple(p + m * (d / max(.3, 1 + na.dot(nb)))))
    return out
def rect(x0, y0, x1, y1): return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
def curve(points, n=6, closed=False):
    """Catmull-Rom through the points."""
    out, k = [], len(points)
    for i in range(k if closed else k - 1):
        g = lambda j: Vector(points[j % k] if closed else points[max(0, min(k - 1, j))])
        a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
        for j in range(n):
            t = j / n
            out.append(tuple(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)))
    if not closed: out.append(tuple(points[-1]))
    return out

# ------------------------------------------------------------ solids
SIDE = Matrix(((0, 0, 1, 0), (0, 1, 0, 0), (1, 0, 0, 0), (0, 0, 0, 1)))    # outline (z, y), pushed along x
FRONT = Matrix.Identity(4)                                                    # outline (x, y), pushed along z
TOP = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))       # outline (x, z), pushed along y
def prism(points, lo, hi, frame=FRONT, bevel=0, segments=3, name='prism'):
    bm = bmesh.new()
    a = [bm.verts.new((p[0], p[1], lo)) for p in points]; b = [bm.verts.new((p[0], p[1], hi)) for p in points]
    bm.faces.new(a); bm.faces.new(b)
    caps = [e for e in bm.edges]
    k = len(points)
    for i in range(k): bm.faces.new((a[i - 1], a[i], b[i], b[i - 1]))
    if bevel: bmesh.ops.bevel(bm, geom=caps, offset=bevel, segments=segments, profile=.5, affect='EDGES', clamp_overlap=True)
    bm.transform(frame); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link(bm, name)
def box(size, at, bevel=0, segments=2, turn=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((*size, 1)))
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * .49), segments=segments, profile=.5, affect='EDGES', clamp_overlap=True)
    bm.transform(Matrix.Translation(at) @ (turn.to_4x4() if turn else Matrix.Identity(4)))
    return link(bm, 'box')
def lathe(profile, n=24, axis='x', at=(0, 0, 0), closed=False):
    """profile: (radius, height along the axis)."""
    bm = bmesh.new(); rings = []
    for i in range(n):
        a = i / n * 2 * math.pi
        rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), h)) for r, h in profile])
    k = len(profile)
    for i in range(n):
        for j in range(k if closed else k - 1):
            q = [rings[i][j], rings[i][(j + 1) % k], rings[(i + 1) % n][(j + 1) % k], rings[(i + 1) % n][j]]
            bm.faces.new(q)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    turn = {'x': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'y': Matrix.Rotation(-math.pi / 2, 4, 'X'), 'z': Matrix.Identity(4)}[axis]
    bm.transform(Matrix.Translation(at) @ turn); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link(bm, 'lathe')
def tube(points, r, n=8, closed=False):
    """A round bar along a path; flat ends."""
    pts = [Vector(p) for p in points]; bm = bmesh.new(); rings = []; k = len(pts); up = None
    for i, p in enumerate(pts):
        d = ((pts[(i + 1) % k] if closed or i < k - 1 else p) - (pts[i - 1] if closed or i else p)).normalized()
        if up is None: up = d.orthogonal().normalized()
        up = (up - d * up.dot(d)).normalized(); side = d.cross(up)
        rings.append([bm.verts.new(p + (up * math.cos(a) + side * math.sin(a)) * r) for a in (j / n * 2 * math.pi for j in range(n))])
    for i in range(k if closed else k - 1):
        for j in range(n): bm.faces.new((rings[i][j], rings[i][(j + 1) % n], rings[(i + 1) % k][(j + 1) % n], rings[(i + 1) % k][j]))
    if not closed: bm.faces.new(rings[0]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link(bm, 'tube')
def panel(corners, uv=(0, 0, 1, 1), nx=1, ny=1):
    """A printed face: corners bottom left, bottom right, top right, top left."""
    a, b, c, d = map(Vector, corners); bm = bmesh.new(); L = bm.loops.layers.uv.new('UVMap')
    g = [[bm.verts.new(a.lerp(b, i / nx).lerp(d.lerp(c, i / nx), j / ny)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))
            for loop, (p, q) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[L].uv = (uv[0] + (uv[2] - uv[0]) * p / nx, uv[1] + (uv[3] - uv[1]) * q / ny)
    return link(bm, 'panel')

def cut(o, *tools, how='DIFFERENCE', keep=False):
    for t in tools:
        m = o.modifiers.new('cut', 'BOOLEAN'); m.object = t; m.operation = how; m.solver = 'EXACT'
        bake(o)
        if not keep: drop(t)
    return o
def groove(o, *tools):
    """What these tools cut into `o` gets black walls: a pale groove seen at an angle breaks up into specks."""
    a, b = (bpy.data.materials.get(n) or bpy.data.materials.new(n) for n in ('skin', 'groove'))
    for x in (*([] if len(o.data.materials) > 1 else [o]), *tools):
        x.data.materials.clear(); x.data.materials.append(a); x.data.materials.append(b)
    for t in tools:
        for f in t.data.polygons: f.material_index = 1
    return tools
def bake(o):
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    o.modifiers.clear(); old = o.data; o.data = me; bpy.data.meshes.remove(old)
def copy(o):
    c = o.copy(); c.data = o.data.copy(); bpy.context.collection.objects.link(c); return c
def soften(o, width, segments=2, angle=35):
    m = o.modifiers.new('soft', 'BEVEL'); m.width = width; m.segments = segments; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(angle); m.use_clamp_overlap = True
    bake(o); return o
def mirrored(make):
    return [make(-1), make(1)]
def grid(o, step, axes='xyz'):
    """Cut long faces up so that they can bend."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    for a, s in enumerate('xyz'):
        if s not in axes: continue
        lo, hi = min(v.co[a] for v in bm.verts), max(v.co[a] for v in bm.verts); n = Vector((0, 0, 0)); n[a] = 1
        t = math.ceil(lo / step + .01) * step
        while t < hi - 1e-4:
            c = Vector((0, 0, 0)); c[a] = t
            bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=c, plane_no=n, dist=1e-5); t += step
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
    bm.to_mesh(o.data); bm.free(); return o
def warp(o, f):
    for v in o.data.vertices: v.co = f(v.co)

# ------------------------------------------------------------ finishing
def finish(out, name, bend=None, decal=None, glass=((.55, .68, .72), .22), ao=48, lamps=None, floor=True):
    """One mesh per material group. Plain colours come from a palette texture, so the whole body is one material; baked shade sits in the vertex colours."""
    from PIL import Image
    import os, tempfile
    names = list(PALETTE); CELL, SIDE_ = 8, 8
    colour, rough = Image.new('RGB', (CELL * SIDE_,) * 2), Image.new('RGB', (CELL * SIDE_,) * 2)
    for i, n in enumerate(names):
        r, g, b, q, m = PALETTE[n]; at = (i % SIDE_ * CELL, i // SIDE_ * CELL)
        colour.paste((r, g, b), (*at, at[0] + CELL, at[1] + CELL)); rough.paste((255, round(q * 255), round(m * 255)), (*at, at[0] + CELL, at[1] + CELL))
    tmp = tempfile.mkdtemp(); colour.save(f'{tmp}/{name}-palette.png'); rough.save(f'{tmp}/{name}-rough.png')
    spot = lambda n: ((names.index(n) % SIDE_ + .5) / SIDE_, 1 - (names.index(n) // SIDE_ + .5) / SIDE_)
    def image(path, data=False):
        im = bpy.data.images.load(path); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; return im
    def material(group):
        m = bpy.data.materials.new(f'{name}-{group}'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']
        def tex(path, data=False):
            n = t.nodes.new('ShaderNodeTexImage'); n.image = image(path, data); n.interpolation = 'Linear'; return n
        if group == 'glass':
            b.inputs['Base Color'].default_value = (*glass[0], 1); b.inputs['Alpha'].default_value = glass[1]; b.inputs['Roughness'].default_value = .04; m.surface_render_method = 'BLENDED'
        elif group == 'decal':
            c = tex(decal); t.links.new(c.outputs[0], b.inputs['Base Color']); t.links.new(c.outputs[1], b.inputs['Alpha']); b.inputs['Roughness'].default_value = .45; m.surface_render_method = 'BLENDED'
        else:
            c = tex(f'{tmp}/{name}-palette.png'); q = tex(f'{tmp}/{name}-rough.png', True); s = t.nodes.new('ShaderNodeSeparateColor')
            t.links.new(c.outputs[0], b.inputs['Base Color']); t.links.new(q.outputs[0], s.inputs[0]); t.links.new(s.outputs[1], b.inputs['Roughness']); t.links.new(s.outputs[2], b.inputs['Metallic'])
            if group.startswith('lamp') or group.startswith('emissive'):
                t.links.new(c.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = (lamps or {}).get(group, .25)
        m.use_backface_culling = group not in ('decal', 'leaves')
        return m
    groups = {}
    for o in parts:
        if bend and o['bend']: warp(o, bend)
        me = o.data
        if o['colour']:
            layer = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap'); u = spot(o['colour'])
            for d in layer.data: d.uv = u
            if len(me.materials) > 1:  # walls of a groove, see groove()
                u = spot('rubber')
                for f in me.polygons:
                    if f.material_index:
                        for i in f.loop_indices: layer.data[i].uv = u
        for other in [l.name for l in me.uv_layers if l.name != 'UVMap']: me.uv_layers.remove(me.uv_layers[other])
        me.transform(Matrix.Rotation(math.pi / 2, 4, 'X'))
        # Faces must look outwards: engines draw one side only, and the baked shade needs it too.
        bm = bmesh.new(); bm.from_mesh(me)
        if not o.name.startswith(('panel', 'lathe')) and bm.calc_volume(signed=True) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(me)
        bm.free()
        me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(o['smooth']))
        me.materials.clear(); groups.setdefault((o['item'] or name, o['group']), []).append(o)
    roots, materials, made = {}, {}, {}
    for (which, group), list_ in groups.items():
        if which not in roots: roots[which] = bpy.data.objects.new(which, None); bpy.context.collection.objects.link(roots[which])
        if group not in materials: materials[group] = material(group)
        bpy.ops.object.select_all(action='DESELECT')
        for o in list_: o.select_set(True)
        bpy.context.view_layer.objects.active = list_[0]
        if len(list_) > 1: bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active; o.name = o.data.name = f'{which}-{group}'; o.data.materials.append(materials[group]); o.parent = roots[which]; made[which, group] = o
        if group in ('body',) or group.startswith('lamp'):
            m = o.modifiers.new('n', 'WEIGHTED_NORMAL'); m.keep_sharp = True; m.weight = 60; bpy.ops.object.modifier_apply(modifier='n')
    if ao:
        scene = bpy.context.scene; scene.render.engine = 'CYCLES'; scene.cycles.samples = ao; scene.cycles.device = 'CPU'
        scene.world = bpy.data.worlds.new('w'); scene.world.light_settings.distance = .5
        ground = box((8, .01, 8), (0, -.005, 0)); ground.data.transform(Matrix.Rotation(math.pi / 2, 4, 'X'))
        bodies = [o for (_, g), o in made.items() if g == 'body']
        if not floor: drop(ground)
        scene.render.bake.target = 'VERTEX_COLORS'
        for (which, group), o in made.items():
            if group != 'body': continue
            for (other, g), x in made.items(): x.hide_render = other != which or g in ('glass', 'decal')
            o.data.color_attributes.new('shade', 'FLOAT_COLOR', 'CORNER'); o.data.color_attributes.active_color_index = 0
            bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
            bpy.ops.object.bake(type='AO')
            for d in o.data.color_attributes['shade'].data:
                q = min(1, d.color[0] / .92); k = .35 + .65 * q; d.color = (k, k, k, 1)
        for x in made.values(): x.hide_render = False
        if floor: drop(ground)
        t = materials['body'].node_tree; b = t.nodes['Principled BSDF']; c = b.inputs['Base Color'].links[0].from_socket
        v = t.nodes.new('ShaderNodeVertexColor'); v.layer_name = 'shade'; mix = t.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1
        t.links.new(c, mix.inputs[6]); t.links.new(v.outputs[0], mix.inputs[7]); t.links.new(mix.outputs[2], b.inputs['Base Color'])
    bpy.ops.object.select_all(action='SELECT')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, use_selection=True, export_apply=True, export_vertex_color='MATERIAL', export_animations=False, export_cameras=False, export_lights=False, export_extras=False)
    tris = {g: sum(len(p.vertices) - 2 for p in o.data.polygons) for (_, g), o in made.items()} if len(roots) == 1 else {w: sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for (x, _), o in made.items() if x == w) for w in roots}
    print('MODEL', name, tris, sum(tris.values()), os.path.getsize(out)); return made

def picture(path, eye, look, size=(1100, 800), fov=35, samples=48, sun=(2.2, 3.4, 2.6)):
    """A check picture; the shop light of the game is not the point here, the shape is."""
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = samples; s.cycles.use_denoising = False; s.render.resolution_x, s.render.resolution_y = size; s.render.filepath = path
    b = lambda p: Vector((p[0], -p[2], p[1]))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam); s.camera = cam; cam.data.angle = math.radians(fov)
    cam.location = b(eye); cam.rotation_euler = (b(look) - b(eye)).to_track_quat('-Z', 'Y').to_euler()
    l = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); bpy.context.collection.objects.link(l); l.data.energy = 3; l.data.angle = .05; l.rotation_euler = b(sun).to_track_quat('Z', 'Y').to_euler()
    if not s.world: s.world = bpy.data.worlds.new('w')
    s.world.use_nodes = True; s.world.node_tree.nodes['Background'].inputs[0].default_value = (.62, .74, .9, 1); s.world.node_tree.nodes['Background'].inputs[1].default_value = .7
    me = box((30, .01, 30), (0, -.006, 0)); me.data.transform(Matrix.Rotation(math.pi / 2, 4, 'X')); g = bpy.data.materials.new('g'); g.use_nodes = True; g.node_tree.nodes['Principled BSDF'].inputs[0].default_value = (.3, .3, .32, 1); me.data.materials.append(g)
    s.view_settings.view_transform = 'Standard'; bpy.ops.render.render(write_still=True); drop(cam, l, me)
