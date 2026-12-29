from pathlib import Path
import sys, random
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
out = Path(__file__).resolve().parents[1]

from sakura import tree,textures
specs={
    'sakura-medium-a':(101,7,4.2,4.2,.55,2.1,5),
    'sakura-medium-b':(102,7.45,4.5,4.5,.55,2.25,5),
    'sakura-medium-c':(103,8.05,4.9,4.9,.55,2.34,6),
    'sakura-medium-d':(104,8.5,5.2,5.2,.55,2.5,6),
    'sakura-small-a':(105,5,2,2,.28,1.65,4),
    'sakura-small-b':(106,6.4,3.5,3.5,.28,1.93,5),
    'sakura-weeping':(107,6.9,3.9,3.9,.55,2.1,6)
}

def dress(spec,lod,weeping):
    seed,height,rx,rz,diam,fork,limbs=spec
    parts=tree(*spec,lod,True,weeping)
    wood,flowers=parts.values()
    # Add a second spray along each terminal shoot. The 3-sided twigs
    # have two rings of four vertices plus two caps of three vertices.
    cards=3 if lod else 6
    stems=[i for i,n in enumerate(wood.uv) if n==(0,1)]
    starts=[i for i,j in zip(stems,stems[1:]+[len(wood.p)]) if j-i==14]
    assert len(starts)*cards*4==len(flowers.p)
    verts=flowers.p
    flowers.p=list(verts)
    flowers.n=list(flowers.n)
    for i,start in enumerate(starts):
        root=wood.p[start:start+3].mean(0)
        tip=wood.p[start+7:start+10].mean(0)
        for j in range(3 if lod else 7):
            idx=(i*cards+j%cards)*4
            points=verts[idx:idx+4]
            delta=(root-tip)*(.28+.055*j)
            # Rotate the extra cluster around the stem, preserving petal size.
            axis=unit(tip-root)
            moved=2*np.outer((points-tip)@axis,axis)-(points-tip)
            flowers.face(tip+delta+moved,flowers.uv[idx:idx+4],.83,[0,.55,1,.65])
    allp=np.vstack([wood.p,flowers.p])
    scale=V(rx/max(abs(allp[:,0])),height/max(allp[:,1]),rz/max(abs(allp[:,2])))
    for m in parts.values():
        p=np.array(m.p)
        # Preserve the diameter at breast height by fitting only the crown.
        weight=np.clip((p[:,1]-1.35)/.65,0,1)
        weight=np.maximum(weight,np.clip((np.hypot(p[:,0],p[:,2])-1)/.75,0,1))
        m.p=p*(1+(scale-1)*weight[:,None])
        n=np.asarray(m.n)/(1+(scale-1)*weight[:,None])
        m.n=n/np.linalg.norm(n,axis=1)[:,None]
    return parts

items={}
for name,spec in specs.items():
    for lod in [False,True]:
        items[name+('-lod1' if lod else '')]=dress(spec,lod,'weeping' in name)
save(out/'other-sakura.glb',items,[material('warm-lenticel-bark'),material('sakura-sprays',1,alphaMode='MASK',alphaCutoff=.48,doubleSided=True)],textures())
