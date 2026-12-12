"""Blender 5.2, background + factory startup. Build and Cycles-bake Larkhaven's citrus cart."""
import math
import random
from pathlib import Path

import bpy
from math import cos, sin, tau
from mathutils import Vector

out = Path(__file__).resolve().parent
random.seed(452)
scene = bpy.context.scene
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
verts, polygons, ink, grain = [], [], [], []


def linear(hexcode, scale=1):
    return tuple((int(hexcode[i:i+2], 16) / 255)**2.2 * scale for i in (0, 2, 4)) + (1,)


def part(points, faces, tint, axis=None, gain=1):
    start = len(verts)
    verts.extend(points)
    col = linear(tint, gain)
    for face in faces:
        polygons.append(tuple(i + start for i in face))
        for i in face:
            ink.append(col)
            # High frequency stipple for peel, neutral for paint and metal.
            grain.append(tuple(x * (0 if axis is None else 27 if axis == "peel" else 1.65 if j == axis else 32)
                               for j, x in enumerate(points[i])))


def beam(a, b, w, h, tint, gain=1):
    a, b = Vector(a), Vector(b)
    d = (b-a).normalized()
    side = d.cross(Vector((0, 1, 0) if abs(d.z) > 0.98 else (0, 0, 1))).normalized()
    up = d.cross(side)
    f = min(0.009, w*0.16, h*0.16)
    x, y = w/2, h/2
    ring = [(x-f, y), (-x+f, y), (-x, y-f), (-x, -y+f),
            (-x+f, -y), (x-f, -y), (x, -y+f), (x, y-f)]
    v = [p + side*u + up*z for p in (a, b) for u, z in ring]
    faces = [(i, (i+1)%8, (i+1)%8+8, i+8) for i in range(8)]
    faces.extend([tuple(reversed(range(8))), tuple(range(8, 16))])
    part(v, faces, tint, max(range(3), key=lambda i: abs(d[i])), gain)


def lathe(center, profile, tint, sides=16, axis=(0, 0, 1), closed=False, warp=0, gain=1, peel=False):
    # Profile runs from the bottom outside rim to the top, optionally returning down the inside.
    axis = Vector(axis).normalized()
    u = axis.cross(Vector((0, 0, 1) if abs(axis.z) < 0.98 else (0, 1, 0))).normalized()
    v = axis.cross(u)
    points, faces = [], []
    for z, r in profile:
        for i in range(sides):
            t = tau*i/sides
            d = r*(1+warp*(sin(3*t+z*5)+0.48*cos(7*t)))
            points.append(Vector(center) + u*(d*cos(t)) + v*(d*sin(t)) + axis*z)
    for j in range(len(profile) - int(not closed)):
        for i in range(sides):
            a, b = j*sides+i, j*sides+(i+1)%sides
            faces.append((a, b, (b+sides)%len(points), (a+sides)%len(points)))
    if not closed:
        faces.extend([tuple(reversed(range(sides))), tuple(range(len(points)-sides, len(points)))])
    part(points, faces, tint, "peel" if peel else 2 if tint in (oak, "BF7640") else None, gain)


def hoop(pos, radius, thick, tint, axis=(0, 0, 1), sides=20):
    profile = [(thick*sin(i*tau/6), radius + thick*cos(i*tau/6)) for i in range(6)]
    lathe(pos, profile, tint, sides, axis, closed=True)


oak, dark, gold, iron, teal, red, cream = "C18A53", "754632", "DCAB65", "494850", "337678", "C75035", "FFE2A1"
# Bed, runners and iron-shod handles. Wheel and parking foot touch the surveyed quay.
for i in range(5):
    y = (i-2)*0.18
    beam((-1.4, y, 0.636), (0.33, y, 0.636), 0.176, 0.055, oak, 0.85+i*0.05)
beam((-0.6, -0.62, 0.50), (-0.6, 0.62, 0.50), 0.09, 0.09, dark)
beam((1.46, -0.44, 0.704), (1.46, 0.44, 0.704), 0.072, 0.066, oak)
for s in (-1, 1):
    y = s*0.438
    beam((-1.46, y, 0.492), (1.52, y, 0.70), 0.082, 0.095, dark)
    beam((1.06, y, 0.668), (1.46, y, 0.699), 0.086, 0.099, teal)
    for x in (1.04, 1.41):
        z = 0.70-(1.52-x)*0.07
        beam((x, y, z), (x+0.034, y, z+0.002), 0.092, 0.105, gold)
    beam((0.28, y, 0.59), (0.39, y, 0.006), 0.07, 0.08, dark)
    beam((0.365, y, 0.112), (0.389, y, 0.005), 0.077, 0.092, iron)
    for x in (-1.37, -0.58, 0.30):
        beam((x, y, 0.55), (x, y, 0.888), 0.05, 0.05, dark)
    beam((-1.426, y*1.08, 0.774), (0.35, y*1.08, 0.774), 0.035, 0.132, teal)
    beam((-1.426, y*1.08, 0.831), (0.35, y*1.08, 0.831), 0.041, 0.023, gold)
    for x in (-1.36, -0.58, 0.30):
        lathe((x, s*0.492, 0.757), [(0, 0.021), (0.011, 0.017)], gold, 8, (0, s, 0))
    # Painted harbour stripe, notches where the two board fasteners sit.
    for x0, x1 in ((-1.3, -0.64), (-0.52, .24)):
        beam((x0, s*.491, .725), (x1, s*.491, .725), .004, .008, cream)
        beam((x0, s*.491, .793), (x1, s*.491, .793), .004, .005, cream)

    hub = Vector((-0.6, s*0.572, 0.50))
    axle = (0, s, 0)
    lathe(hub, [(-0.05, 0.487), (0.046, 0.487), (0.05, 0.480), (0.05, 0.432),
                (0.042, 0.426), (-0.05, 0.426)], oak, 56, axle, True)
    lathe(hub, [(-0.046, 0.50), (0.041, 0.50), (0.047, 0.493),
                (0.047, 0.484), (-0.046, 0.484)], iron, 56, axle, True)
    hoop(hub+Vector(axle)*0.05, 0.438, 0.008, gold, axle, 56)
    for i in range(12):
        a = tau*(i+0.3)/12
        d = Vector((cos(a), 0, sin(a)))
        beam(hub+0.058*d, hub+0.435*d, 0.033, 0.045, dark if i%2 else "925835")
        if i%2 == 0:
            lathe(hub+0.463*d+Vector(axle)*0.048, [(0, 0.015), (0.011, 0.012)], iron, 6, axle)
    lathe(hub, [(-0.064, 0.096), (0.082, 0.085), (0.092, 0.07)], red, 24, axle)
    hoop(hub+Vector(axle)*0.053, 0.086, 0.009, iron, axle, 24)
    lathe(hub, [(0.087, 0.062), (0.096, 0.062), (0.103, 0.054)], gold, 24, axle)
    lathe(hub, [(0.102, 0.035), (0.118, 0.035), (0.122, 0.028)], iron, 6, axle)
    lathe(hub, [(0.121, 0.018), (0.126, 0.015)], gold, 12, axle)
beam((-1.392, -0.46, 0.774), (-1.392, 0.46, 0.774), 0.03, 0.132, teal)

# Slatted fruit crate with a painted band and a pile of mandarins.
cx = -0.98
for j in range(4):
    x = cx+(j-1.5)*0.17
    beam((x, -0.36, 0.692), (x, 0.36, 0.692), 0.166, 0.068, dark)
for s in (-1, 1):
    for e in (-1, 1):
        x, y = cx+s*0.323, e*0.319
        beam((x, y, 0.702), (x, y, 1.058), 0.052, 0.052, dark)
    for j, tint in enumerate([oak, "E7B36A", "D9904B"]):
        z = 0.754+j*0.116
        x, y = cx+0.369*s, s*0.36
        beam((cx-0.36, y, z), (cx+0.36, y, z), 0.035, 0.10, tint)
        beam((x, -0.375, z), (x, 0.375, z), 0.034, 0.10, tint)
    beam((cx-0.388, s*0.36, 1.041), (cx+0.388, s*0.36, 1.041), 0.041, 0.032, red)
    beam((cx+0.369*s, -0.342, 1.041), (cx+0.369*s, 0.342, 1.041), 0.041, 0.032, red)
    for e in (-1, 1):
        x, y = cx+e*.345, s*.38
        beam((x, y, .72), (x, y, 1.028), .056, .011, "79503B")
        for level in (.752, .87, .985):
            lathe((x, y, level), [(.004,.009),(.010,.007)], gold, 8, (0,s,0))
    # Enamel badge on the top slat, a citrus slice and a leaf.
    lathe((cx, s*.377, .985), [(0,.046),(.006,.046)], cream, 20, (0,s,0))
    lathe((cx, s*.383, .985), [(0,.037),(.004,.037)], "EB8331", 20, (0,s,0))
    for angle in (0, tau/6, tau/3):
        a = Vector((cx, s*.388, .985))
        b = Vector((.035*cos(angle), 0, .035*sin(angle)))
        beam(a-b, a+b, .003, .003, cream)
    beam((cx+.058, s*.38, .986), (cx+.189, s*.38, .986), .005, .012, red)
    beam((cx-.058, s*.38, .986), (cx-.189, s*.38, .986), .005, .012, red)
    # Stamped sun emblem, a short pull of green and two short stripes.
    x = cx+s*0.387
    lathe((x, 0, 0.874), [(0, 0.087), (0.006, 0.087)], cream, 12, (s, 0, 0))
    lathe((x+s*0.006, 0, 0.872), [(0, 0.061), (0.005, 0.061)], red, 12, (s, 0, 0))
    beam((x+s*0.013, 0, 0.931), (x+s*0.013, 0.048, 0.946), 0.01, 0.021, teal)
    for e in (-1, 1):
        beam((x, e*0.116, 0.873), (x, e*0.278, 0.873), 0.012, 0.027, red)

fruit_start = len(polygons)
for layer, count in enumerate((4, 4, 3, 2)):
    for i in range(count):
        for j in range(count):
            x = cx+(i-0.5*(count-1))*0.157 + random.uniform(-0.005, 0.005)
            y = (j-0.5*(count-1))*0.157 + random.uniform(-0.005, 0.005)
            # Offset layers nest between the four mandarins below.
            z = (0.795, 0.934, 1.049, 1.162)[layer] + random.uniform(-0.003, 0.003)
            top = [(-0.073, 0.028), (-0.064, 0.050), (-0.041, 0.070), (-0.012, 0.080),
                   (0.014, 0.080), (0.043, 0.071), (0.065, 0.050), (0.074, 0.027),
                   (0.069, 0.011)]
            lathe((x, y, z), top if layer >= 2 else top[::2],
                  random.choice(["FF9226", "FFAE29", "F6BC39", "F97726"]),
                  20 if layer >= 2 else 8, warp=0.015, peel=True)
            if layer >= 2 or (layer == 1 and i in (0, 3)):
                a = random.random()*tau
                p = Vector((x, y, z+0.067))
                lathe(p, [(0, 0.014), (0.009, 0.009), (0.021, 0.004)], "607839", 6)
                d, n = Vector((cos(a), sin(a), 0)), Vector((-sin(a), cos(a), 0))
                # Curved leaf, central fold and two different faces to the light.
                for side in (-1, 1):
                    leaf = []
                    for k in range(6):
                        t = k/5
                        mid = p+0.10*t*d+Vector((0, 0, 0.016+0.026*sin(t*2.85)))
                        leaf.extend((mid, mid+(0.001+0.023*sin(t*math.pi))*side*n-
                                     Vector((0, 0, 0.013*sin(t*math.pi)))))
                    part(leaf, [(k, k+2, k+3, k+1) for k in range(0, 10, 2)],
                         "6E9537" if side < 0 else "97B842")
fruit_end = len(polygons)

# Coopered barrel, iron hoops with brass lips, bung and coiled line.
p = (-0.084, -0.118, 0.66)
lathe(p, [(0, 0.208), (0.105, 0.229), (0.294, 0.247), (0.492, 0.231),
          (0.58, 0.212), (0.592, 0.197), (0.566, 0.191)], "BF7640", 32)
for i in range(16):
    a = tau*i/16
    points = [(p[0]-r*cos(a), p[1]-r*sin(a), p[2]+z) for z, r in
              [(0, 0.208), (0.105, 0.229), (0.294, 0.247), (0.492, 0.231), (0.58, 0.212)]]
    for q, r in zip(points, points[1:]):
        beam(q, r, 0.006, 0.006, "7B4933")
for z, r in [(0.06, 0.23), (0.267, 0.254), (0.528, 0.234)]:
    lathe(p, [(z-0.025, r), (z+0.025, r), (z+0.025, r-0.022), (z-0.025, r-0.022)], iron, 32, closed=True)
    hoop((p[0], p[1], p[2]+z+0.018), r, 0.005, gold, sides=32)
    for i in range(8):
        a = tau*(i+0.25)/8
        lathe((p[0]+r*cos(a), p[1]+r*sin(a), p[2]+z-0.005),
              [(-0.003, 0.009), (0.003, 0.009), (0.006, 0.005)], "AC8957", 8, (cos(a), sin(a), 0))
for i in range(5):
    hoop((p[0], p[1], 1.239+0.022*(i//3)), 0.099+0.027*(i%3), 0.0145, "ECC385", sides=18)
lathe((p[0], p[1], 1.224), [(0, 0.048), (0.035, 0.041)], dark, 9)

# Narrow parcel between the cask and the rail, with a gathered neck.
p = (-0.272, 0.214, 0.654)
canvas_start = len(polygons)
# A turned in lip, stitched selvedge and folds radiating from the drawstring.
cloth = [(0, .137), (.041, .164), (.083, .174), (.098, .177), (.107, .178),
         (.119, .180), (.139, .183), (.18, .184), (.222, .181), (.256, .174),
         (.300, .158), (.331, .134), (.36, .094), (.38, .057), (.396, .048),
         (.408, .054), (.43, .067), (.467, .088), (.475, .088), (.475, .081),
         (.465, .080), (.42, .052), (.398, .038)]
pleats = 48
rows = []
for j, (z, radius) in enumerate(cloth):
    row = []
    for k in range(pleats):
        a = k*tau/pleats
        close = max(0, 1-abs(z-.365)/.15)
        fold = sin(8*a-2*z) + 0.4*cos(13*a+4*z)
        r = radius * (1+.043*cos(3*a+z*4)+(.009+.085*close)*fold+.028*sin(a*5+z*22))
        hem = max(0, (z-.405)/.07)
        level = z + (.004*sin(4*a+z*20)+.012*hem*sin(5*a))*min(1, z*25)
        row.append(Vector(p)+Vector((r*cos(a), r*sin(a), level)))
    rows.append(row)
panels = [(j+i, j+(i+1)%pleats, j+(i+1)%pleats+pleats, j+i+pleats)
          for j in range(0, (len(rows)-1)*pleats, pleats) for i in range(pleats)]
panels.extend([tuple(reversed(range(pleats))), tuple(range((len(rows)-1)*pleats, len(rows)*pleats))])
start = len(ink)
part([v for row in rows for v in row], panels, "EFDEB4", "peel")
for j, color in [(3, "466F78"), (5, "376571"), (17, "D6BC88"), (19, "D6BC88")]:
    ink[start+(j-1)*4*pleats:start+j*4*pleats] = [linear(color)]*(4*pleats)
ink[-pleats:] = [linear("9D764F")]*pleats
canvas_end = len(polygons)
for i in range(3):
    hoop((p[0], p[1], 1.034+0.012*i), 0.057, 0.009, red, sides=24)
for side in (-1, 1):
    points = [Vector(p)+Vector((side*x, y, z)) for x, y, z in
              [(0,.058,.393), (.014,.084,.381), (.036,.139,.345),
               (.05,.16,.31 if side > 0 else .328)]]
    for a, b in zip(points, points[1:]):
        beam(a, b, .014, .011, red)
    end = points[-1]
    beam(end, end + Vector((side*.009, .013, -.025)), .019, .012, red)

mesh = bpy.data.meshes.new("Citrus handcart")
mesh.from_pydata(verts, [], polygons)
mesh.update()
for face in mesh.polygons[fruit_start:fruit_end]:
    face.use_smooth = True
for face in mesh.polygons[canvas_start:canvas_end]:
    face.use_smooth = True
obj = bpy.data.objects.new(mesh.name, mesh)
scene.collection.objects.link(obj)
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
paint = mesh.color_attributes.new(name="Pigment", type="FLOAT_COLOR", domain="CORNER")
paint.data.foreach_set("color", [v for c in ink for v in c])
direction = mesh.attributes.new(name="Fibres", type="FLOAT_VECTOR", domain="CORNER")
direction.data.foreach_set("vector", [v for c in grain for v in c])
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.uv.smart_project(angle_limit=1.07, island_margin=0.00165, margin_method="FRACTION",
                         rotate_method="AXIS_ALIGNED")
bpy.ops.object.mode_set(mode="OBJECT")
print("UV and geometry", len(mesh.vertices), len(mesh.loop_triangles), flush=True)

# Bake diffuse pigment, wood fibres and ray-traced short-range occlusion together.
# No directional light is stored here; the town supplies sun and cloud shadows.
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 4
scene.cycles.seed = 452
mat = bpy.data.materials.new("Paint and sky access")
mat.use_nodes = True
mesh.materials.append(mat)
nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
nodes.clear()
new = nodes.new
base, fibre = new("ShaderNodeAttribute"), new("ShaderNodeAttribute")
base.attribute_name, fibre.attribute_name = "Pigment", "Fibres"
noise = new("ShaderNodeTexNoise")
noise.inputs["Scale"].default_value = 3.8
noise.inputs["Detail"].default_value = 2.0
link(fibre.outputs["Vector"], noise.inputs["Vector"])
tones = new("ShaderNodeValToRGB")
for e, (pos, value) in zip(tones.color_ramp.elements, [(0.30, 0.78), (0.70, 1.19)]):
    e.position, e.color = pos, (value, value, value, 1)
link(noise.outputs["Fac"], tones.inputs["Fac"])
ao = new("ShaderNodeAmbientOcclusion")
ao.inputs["Distance"].default_value = 0.18
ao.samples = 24


def multiply(a, b, amount):
    node = new("ShaderNodeMixRGB")
    node.blend_type = "MULTIPLY"
    node.inputs[0].default_value = amount
    link(a, node.inputs[1])
    link(b, node.inputs[2])
    return node.outputs[0]


wood = multiply(base.outputs["Color"], tones.outputs["Color"], 0.77)
painted = multiply(wood, ao.outputs["Color"], 0.81)
emission = new("ShaderNodeEmission")
link(painted, emission.inputs["Color"])
surface = new("ShaderNodeOutputMaterial")
link(emission.outputs[0], surface.inputs[0])
image = bpy.data.images.new("Citrus paint", 2048, 2048, alpha=False)
target = new("ShaderNodeTexImage")
target.image = image
nodes.active = target
bpy.ops.object.bake(type="EMIT", margin=3, margin_type="EXTEND")
image.filepath_raw = str(out / "citrus.png")
image.file_format = "PNG"
image.save()
# Keep a single UV set and single material in the GLB. The PNG is loaded by the town shader.
mesh.materials.clear()
mesh.attributes.remove(mesh.attributes["Fibres"])
mesh.color_attributes.remove(mesh.color_attributes["Pigment"])
bpy.ops.export_scene.gltf(filepath=str(out / "citrus.glb"), export_format="GLB", use_selection=True,
                          export_materials="NONE", export_texcoords=True, export_normals=True,
                          export_yup=True, export_animations=False)
print("Baked citrus cart", len(mesh.loop_triangles), "triangles")
