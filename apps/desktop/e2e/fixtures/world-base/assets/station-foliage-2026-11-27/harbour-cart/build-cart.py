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
            grain.append(tuple(x * (4 if axis == "peel" else 1.8 if j == axis else 30)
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
    part(points, faces, tint, "peel" if peel else 2, gain)


def hoop(pos, radius, thick, tint, axis=(0, 0, 1), sides=20):
    profile = [(thick*sin(i*tau/6), radius + thick*cos(i*tau/6)) for i in range(6)]
    lathe(pos, profile, tint, sides, axis, closed=True)


oak, dark, gold, iron, teal, red, cream = "C18A53", "754632", "EBA955", "49424B", "257174", "D55635", "FFE2A1"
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

    hub = Vector((-0.6, s*0.572, 0.50))
    axle = (0, s, 0)
    lathe(hub, [(-0.05, 0.487), (0.05, 0.487), (0.05, 0.426), (-0.05, 0.426)], oak, 32, axle, True)
    lathe(hub, [(-0.046, 0.50), (0.046, 0.50), (0.046, 0.484), (-0.046, 0.484)], iron, 32, axle, True)
    hoop(hub+Vector(axle)*0.05, 0.438, 0.009, gold, axle, 32)
    for i in range(12):
        a = tau*(i+0.3)/12
        d = Vector((cos(a), 0, sin(a)))
        beam(hub+0.058*d, hub+0.435*d, 0.033, 0.045, dark if i%2 else "925835")
        if i%2 == 0:
            lathe(hub+0.463*d+Vector(axle)*0.048, [(0, 0.015), (0.011, 0.012)], iron, 6, axle)
    lathe(hub, [(-0.064, 0.096), (0.082, 0.085), (0.092, 0.07)], red, 12, axle)
    lathe(hub, [(0.087, 0.062), (0.11, 0.052)], gold, 8, axle)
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
            lathe((x, y, z), [(-0.073, 0.039), (-0.042, 0.073), (0.018, 0.083),
                             (0.061, 0.058), (0.073, 0.024)],
                  random.choice(["FF9324", "FFB72A", "FFCA38", "FF7626"]),
                  12 if layer >= 2 else 8, warp=0.018, peel=True)
            if layer >= 2 or (layer == 1 and i in (0, 3)):
                a = random.random()*tau
                p = Vector((x, y, z+0.067))
                d, n = Vector((cos(a), sin(a), 0.35)), Vector((-sin(a), cos(a), 0))
                leaf = [p, p+0.054*d-0.026*n, p+0.091*d, p+0.049*d+0.026*n,
                        p+0.05*d+Vector((0, 0, 0.018))]
                part(leaf, [(q, (q+1)%4, 4) for q in range(4)], "88AC43")
fruit_end = len(polygons)

# Coopered barrel, iron hoops with brass lips, bung and coiled line.
p = (-0.084, -0.118, 0.66)
lathe(p, [(0, 0.208), (0.105, 0.229), (0.294, 0.247), (0.492, 0.231),
          (0.58, 0.212), (0.592, 0.197), (0.566, 0.191)], "BF7640")
for i in range(16):
    a = tau*i/16
    points = [(p[0]-r*cos(a), p[1]-r*sin(a), p[2]+z) for z, r in
              [(0, 0.208), (0.105, 0.229), (0.294, 0.247), (0.492, 0.231), (0.58, 0.212)]]
    for q, r in zip(points, points[1:]):
        beam(q, r, 0.006, 0.006, "7B4933")
for z, r in [(0.06, 0.23), (0.267, 0.254), (0.528, 0.234)]:
    lathe(p, [(z-0.025, r), (z+0.025, r), (z+0.025, r-0.022), (z-0.025, r-0.022)], iron, 16, closed=True)
    hoop((p[0], p[1], p[2]+z+0.018), r, 0.005, gold, sides=16)
for i in range(5):
    hoop((p[0], p[1], 1.239+0.022*(i//3)), 0.099+0.027*(i%3), 0.0145, "ECC385", sides=18)
lathe((p[0], p[1], 1.224), [(0, 0.048), (0.035, 0.041)], dark, 9)

# Narrow parcel between the cask and the rail, with a gathered neck.
p = (-0.272, 0.214, 0.654)
lathe(p, [(0, 0.131), (0.074, 0.169), (0.221, 0.184), (0.314, 0.153),
          (0.389, 0.042), (0.48, 0.084)], "ECE1B4", 13, warp=0.075, peel=True)
for i in range(3):
    hoop((p[0], p[1], 1.034+0.012*i), 0.059, 0.009, red, sides=12)

mesh = bpy.data.meshes.new("Citrus handcart")
mesh.from_pydata(verts, [], polygons)
mesh.update()
for face in mesh.polygons[fruit_start:fruit_end]:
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
bpy.ops.uv.smart_project(angle_limit=1.07, island_margin=0.002, margin_method="FRACTION",
                         rotate_method="AXIS_ALIGNED")
bpy.ops.object.mode_set(mode="OBJECT")
print("UV and geometry", len(mesh.vertices), len(mesh.loop_triangles), flush=True)

# Bake diffuse pigment, wood fibres and ray-traced short-range occlusion together.
# No directional light is stored here; the town supplies sun and cloud shadows.
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 2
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
for e, (pos, value) in zip(tones.color_ramp.elements, [(0.33, 0.60), (0.64, 1.25)]):
    e.position, e.color = pos, (value, value, value, 1)
link(noise.outputs["Fac"], tones.inputs["Fac"])
ao = new("ShaderNodeAmbientOcclusion")
ao.inputs["Distance"].default_value = 0.37
ao.samples = 16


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
image = bpy.data.images.new("Citrus paint", 1536, 1536, alpha=False)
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
