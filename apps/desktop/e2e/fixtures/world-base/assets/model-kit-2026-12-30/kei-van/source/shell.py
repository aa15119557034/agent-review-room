"""Run inside clean background Blender. Rebuild project-authored van before lettering."""
import sys,bpy,bmesh,math,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[3]/'street-kit-2026-12-29/source'))
import kei_van as original
import kit
def record(o,*args,**kw):
    line=sys._getframe(1).f_lineno
    if 141<=line<=154 or 204<=line<=210 or line>=211:return o
    o['line']=line
    return kit.add(o,*args,**kw)
original.add=record
original.build()
records=[]
for o in kit.parts:
    if o['group']=='decal':continue
    if o['bend']:kit.warp(o,original.bend)
    bm=bmesh.new()
    bm.from_mesh(o.data)
    if not o.name.startswith(('panel','lathe')) and bm.calc_volume(signed=True)<0:bmesh.ops.reverse_faces(bm,faces=bm.faces)
    if o['line']==73:
        # The positive-X door skin is missing after the old groove boolean.
        bmesh.ops.bisect_plane(bm,geom=bm.verts[:]+bm.edges[:]+bm.faces[:],dist=.000001,
                               plane_co=(0,0,0),plane_no=(1,0,0),clear_outer=True)
        dup=bmesh.ops.duplicate(bm,geom=bm.verts[:]+bm.edges[:]+bm.faces[:])['geom']
        for v in dup:
            if isinstance(v,bmesh.types.BMVert):v.co.x=-v.co.x
        bmesh.ops.reverse_faces(bm,faces=[f for f in dup if isinstance(f,bmesh.types.BMFace)])
        bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.000005)
    bmesh.ops.triangulate(bm,faces=bm.faces[:])
    bm.to_mesh(o.data)
    bm.free()
    count=len(o.data.polygons)
    for lod in (0,1):
        if lod and o['line'] in [121,122,125,131,139,160,190,192,198,201,203]:continue
        ratio=(.123 if lod else .77) if count>48 else (.45 if lod else 1)
        mod=o.modifiers.new('detail','DECIMATE')
        mod.ratio=ratio if o['line']!=73 else (.122 if lod else .74)
        mod.use_collapse_triangulate=True
        me=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(o['smooth']))
        me.calc_loop_triangles()
        verts=[v.co[:] for v in me.vertices]
        normals=[n.vector[:] for n in me.corner_normals]
        faces=[(f.vertices[:],f.loops[:],f.material_index) for f in me.loop_triangles]
        records.append([lod,o['line'],o['colour'],o['group'],verts,normals,faces])
        o.modifiers.remove(mod)
Path(sys.argv[-1]).write_text(json.dumps([kit.PALETTE,records]))
