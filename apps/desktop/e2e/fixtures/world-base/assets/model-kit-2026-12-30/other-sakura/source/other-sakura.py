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
    starts=wood.twig_starts
    assert len(starts)*cards*4==len(flowers.p)
    verts=flowers.p
    flowers.p=list(verts)
    flowers.n=list(flowers.n)
    for i,start in enumerate(starts):
        root=wood.p[start:start+3].mean(0)
        tip=wood.p[start+7:start+10].mean(0)
        if weeping:
            # Extend individual hanging stems below the scaffold; cards follow the stem.
            end=root+(tip-root)*V(.83,1,.83)-Y*(.18+.41*(i%9)/8)
            # Rotate the twig cross section with the droop direction.
            old,new=unit(tip-root),unit(end-root)
            x,y,z=np.cross(old,new)
            skew=np.array([[0,-z,y],[z,0,-x],[-y,x,0]])
            rot=np.eye(3)+skew+skew@skew/(1+old@new)
            for j,p,q in [(start,root,root),(start+7,tip,end)]:
                wood.p[j:j+7]=(wood.p[j:j+7]-p)@rot.T+q
                wood.n[j:j+7]=wood.n[j:j+7]@rot.T
            tip=end
            facing=unit(V(tip[0],.82,tip[2]))
            for j in range(cards):
                idx=(i*cards+j)*4
                p=verts[idx:idx+4]
                center=root+(tip-root)*(.23+.76*j/(cards-1))
                flowers.p[idx:idx+4]=center+(p-p.mean(0))*.72
                flowers.n[idx:idx+4]=[facing]*4
        extra=3 if lod else (8 if weeping else 11)
        for j in range(extra):
            idx=(i*cards+j%cards)*4
            points=verts[idx:idx+4]
            delta=(root-tip)*(.13+.68*j/extra)
            # Rotate the extra cluster around the stem, preserving petal size.
            axis=unit(tip-root)
            moved=2*np.outer((points-tip)@axis,axis)-(points-tip)
            if weeping:
                moved=(moved-moved.mean(0))*.61
            flowers.face(tip+delta+moved,flowers.uv[idx:idx+4],.91,[0,.55,1,.65])
            facing=unit(.8*flowers.n[idx]+.2*unit(V(tip[0],.85,tip[2])))
            flowers.n[-4:]=[facing]*4
    # Keep the authored outward normal on the front of each double-sided patch.
    patches=np.asarray(flowers.p).reshape(-1,4,3)
    normals=np.asarray(flowers.n)[::4]
    geometric=np.cross(patches[:,1]-patches[:,0],patches[:,3]-patches[:,0])
    reverse=np.sum(geometric*normals,axis=1)<0
    patches[reverse]=patches[reverse][:,[0,3,2,1]]
    flowers.p=patches.reshape(-1,3)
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
save(out/'other-sakura.glb',items,[material('warm-lenticel-bark',normalTexture=dict(index=2)),material('sakura-sprays',1,alphaMode='MASK',alphaCutoff=.48,doubleSided=True)],textures())
