from craft import *

def statue(mesh,sign):
    step=.020
    pts=np.moveaxis(np.mgrid[-17:18,-5:45,-19:19],0,-1)*step
    field=np.ones(pts.shape[:-1])
    def stroke(a,b,r,s,blend=.026):
        nonlocal field
        a,b=V(*a),V(*b)
        d=b-a
        t=np.clip((pts-a)@d/(d@d),0,1)
        dist=np.linalg.norm(pts-a-t[...,None]*d,axis=-1)-r-t*(s-r)
        field=np.minimum(field,dist)-np.maximum(blend-abs(field-dist),0)**2/(4*blend)
    stroke((0,.14,-.073),(0,.37,.044),.128,.097)
    stroke((0,.34,.036),(0,.565,.061),.112,.072)
    stroke((0,.585,.064),(0,.58,.105),.104,.088)
    stroke((0,.574,.135),(0,.555,.225),.066,.029)
    for i in [-1,1]:
        stroke((i*.061,.592,.075),(i*.094,.745,.05),.053,.006,.014)
        stroke((i*.058,.586,.074),(i*.112,.535,.04),.057,.013)
        stroke((i*.065,.352,.067),(i*.056,.058,.118),.057,.026)
        stroke((i*.056,.036,.099),(i*.057,.034,.179),.036,.033)
        stroke((i*.092,.115,-.103),(i*.104,.17,-.011),.087,.064)
        stroke((i*.117,.05,-.112),(i*.118,.043,.071),.048,.042)
    tail=[((0,.099,-.13),.053),((sign*.13,.121,-.192),.06),((sign*.18,.254,-.153),.064),((sign*.148,.366,-.123),.051),((sign*.178,.483,-.076),.009)]
    for (a,r),(b,s) in zip(tail,tail[1:]):stroke(a,b,r,s,.018)
    # Each crossing contributes one quad incident on four adjacent cells.
    cells={}
    faces=[]
    for axis in range(3):
        a,b=np.roll(np.eye(3,dtype=int),-axis,axis=0)[1:]
        edge=np.eye(3,dtype=int)[axis]
        for p in np.argwhere(np.diff(field<0,axis=axis)):
            f,g=field[tuple(p)],field[tuple(p+edge)]
            point=(p+edge*f/(f-g)-np.array([17,5,19]))*step
            ring=[tuple(v) for v in (p,p-a,p-a-b,p-b)]
            faces.append(ring if f<0 else ring[::-1])
            for key in ring:cells.setdefault(key,[]).append(point)
    pos={key:np.mean(v,axis=0) for key,v in cells.items()}
    normals={k:np.zeros(3) for k in cells}
    for face in faces:
        p,q,s,t=(pos[k] for k in face)
        n=np.cross(s-p,t-q)
        for key in face:normals[key]+=n
    low=min(p[1] for p in pos.values())
    scale=.75/(max(p[1] for p in pos.values())-low)
    ids={k:mesh.point(V(x,.78+(y-low)*scale,z),unit(normals[k]),uv(0),.96) for k,(x,y,z) in pos.items()}
    for face in faces:mesh.quad(*(ids[k] for k in face))
