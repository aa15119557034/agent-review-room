"""Blender 5.2: blender -b --factory-startup --python-exit-code 1 -P build-river-sedge.py

Metres. The mesh origin is the planting point. The two objects deliberately
overlap at the origin so either can be exported with an identity transform.
"""
from pathlib import Path
from math import sin, cos, pi
import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parent
# Tuft A spreads over low gravel. B has an upright heart with a longer,
# swept perimeter. Each entry specifies the root and tip in XZ (Y up),
# height, full lamina width, lateral sweep and droop, all lengths in metres.
TUFTS = {
    "river-sedge-a": [
        (-.066, -.029, -.2631911, -.137, .187, .037,  .020, .73),
        ( .030,  .064,  .089, .2079074, .207, .030, -.019, .48),
        ( .089, -.011,  .302, -.178, .165, .037,  .030, .83),
        ( .084,  .050,  .3411679, .132, .184, .036, -.028, .67),
        (-.038,  .038, -.169, .162, .220, .032, -.028, .48),
        (-.016, -.013, -.110, -.040, .271, .028, -.016, .19),
        ( .015,  .016,  .131, .072, .2890858, .034, .021, .25),
        (-.015, -.066, -.014, -.256, .206, .033, .022, .51),
        ( .037, -.043,  .173, -.234, .252, .028, .024, .38),
        (-.052, -.080, -.126, -.383386, .173, .036, -.022, .84),
        ( .045,  .014,  .223, -.009, .245, .027, -.022, .47),
    ],
    "river-sedge-b": [
        ( .080, .018, .3115565, .094, .229, .036, .022, .69),
        (-.064, .069, -.1301397, .267, .289, .032, -.024, .38),
        ( .081,-.044, .243, -.199, .329, .034, -.021, .32),
        (-.035,-.053,-.099, -.253, .266, .036, .023, .48),
        (-.027, .019,-.057, .171, .343, .028, .019, .30),
        ( .003, .078, .088, .304, .267, .035, .024, .55),
        ( .028,-.043, .050,-.175, .351, .029, -.015, .21),
        ( .059, .062, .229, .281, .215, .034, -.020, .76),
        (-.006, .004, .025, .110, .3791762, .033, -.017, .16),
        (-.030, .096,-.025, .3556556, .296, .033, -.021, .70),
        ( .046,-.081, .145,-.3212495, .278, .031, .018, .56),
    ]
}


def plant(name, blades):
    points, faces, colours, normals = [], [], [], []
    up = Vector((0, 0, 1))
    for j, (x0, z0, x1, z1, height, width, sweep, droop) in enumerate(blades):
        root = Vector((x0, -z0, 0))
        lean = Vector((x1, -z1, 0)) - root
        across = up.cross(lean).normalized()
        phase = (j * .618034) % 1
        # Sample a quadratic arch. The spine veers sideways too, so each
        # facing sees both a long edge and a shorter, turned-back edge.
        leaf, tint = [], []
        for t, span in [(0, 0), (.315, .5), (.675, .337), (1, 0)]:
            centre = (root + lean * (t * (.19 + .81 * t))
                      + across * (4 * sweep * t * (1 - t))
                      + up * (height * t * (1 + droop * (1 - t))))
            tangent = (lean * (.19 + 1.62 * t)
                       + across * (4 * sweep * (1 - 2 * t))
                       + up * (height * (1 + droop * (1 - 2 * t)))).normalized()
            side = up.cross(tangent).normalized()
            face = tangent.cross(side)
            turn = (.82 * phase - .41) * (.18 + 1.17 * t)
            lateral = side * cos(turn) + face * sin(turn)
            normal = tangent.cross(lateral)
            for u in ((-1, 0, 1) if span else (0,)):
                midrib = (1 - abs(u)) * span
                leaf.append(centre + lateral * (u * width * span)
                            + normal * (width * .38 * midrib))
                root_colour = Vector((.067, .154, .085))
                blade_colour = Vector((.245 + .151 * phase, .455 + .093 * phase, .096))
                tone = root_colour.lerp(blade_colour, t ** .83)
                tint.append(tone * (.94 + .38 * midrib + .056 * u + .035 * sin(j * 4)))
        strips = [(0, 2, 1), (0, 3, 2), (1, 2, 4), (2, 5, 4),
                  (2, 3, 5), (3, 6, 5), (4, 5, 7), (5, 6, 7)]
        # The fixture discards GLB material sidedness and draws FrontSide.
        # Pair each front with reversed winding and independent smooth normals.
        # Tilt the normals towards the sky to suggest thin, translucent tissue,
        # checking every adjacent face stays in the outward hemisphere.
        for underside in (False, True):
            offset = len(points)
            points.extend(leaf)
            neighbours = [[] for _ in leaf]
            for a, b, c in strips:
                if not underside:
                    b, c = c, b
                tri = (leaf[b] - leaf[a]).cross(leaf[c] - leaf[a])
                assert tri.length > 1e-8
                faces.append((offset + a, offset + b, offset + c))
                for i in (a, b, c):
                    neighbours[i].append(tri.normalized())
            for point, ring in enumerate(neighbours):
                n = sum(ring, Vector()).normalized()
                sky = (n + up * max(.23, .24 - n.z)).normalized()
                while min(sky.dot(f) for f in ring) < .09:
                    assert min(n.dot(f) for f in ring) > .10
                    sky = sky.lerp(n, .3).normalized()
                normals.append(sky)
                colours.append((*[c * (1.09 if underside else 1) for c in tint[point]], 1))

    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    assert not mesh.validate()
    assert len(mesh.polygons) == 176
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.normals_split_custom_set_from_vertices(normals)
    layer = mesh.color_attributes.new(name="Blade", type='FLOAT_COLOR', domain='POINT')
    for entry, value in zip(layer.data, colours):
        entry.color = value
    mesh.color_attributes.active_color = layer
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = .91
    colour = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    colour.layer_name = layer.name
    mat.node_tree.links.new(colour.outputs["Color"], shader.inputs["Base Color"])
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    for name, blades in TUFTS.items():
        bpy.ops.object.select_all(action='DESELECT')
        obj = plant(name, blades)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        status = bpy.ops.export_scene.gltf(
            filepath=str(ROOT / (name + '.glb')), export_format='GLB', use_selection=True,
            export_yup=True, export_normals=True, export_texcoords=False, export_vertex_color='ACTIVE',
            export_animations=False, export_materials='EXPORT')
        assert 'FINISHED' in status
        print(name, len(obj.data.polygons), 'triangles')
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'river-sedge.blend'), compress=True)


if __name__ == "__main__":
    build()
