"""Smooth union of tapered branches around the crotch, meshed with surface nets."""
from geometry import *

def collar(mesh,base,r,arms,step):
    # Local Y includes the upper trunk, collars and the start of each scaffold.
    extent=int(ceil(3.4*r/step))
    pts=np.moveaxis(np.mgrid[tuple(slice(-extent,extent+1) for _ in range(3))],0,-1)*step
    def taper(start,end,r0,r1):
        d=end-start
        t=np.clip((pts-start)@d/(d@d),0,1)
        return np.linalg.norm(pts-start-t[...,None]*d,axis=-1)-r0-t*(r1-r0)
    field=taper(-Y*1.72*r,Y*.08*r,r*.92,r*.77)
    for p,q,radius in arms:
        d=unit(q-p)
        start=(p-base)*.68
        for lo,hi,r0,r1 in [(0,.8,radius/r*1.21,radius/r*1.06),(.8,1.48,radius/r*1.06,radius/r*.82)]:
            other=taper(start+lo*r*d,start+hi*r*d,r0*r,r1*r)
            blend=np.maximum(.43*r-np.abs(field-other),0)
            field=np.minimum(field,other)-blend**2/(1.72*r)
    # Each crossing contributes one quad incident on four adjacent cells.
    cells={}
    faces=[]
    for axis in range(3):
        a,b=np.roll(np.eye(3,dtype=int),-axis,axis=0)[1:]
        edge=np.eye(3,dtype=int)[axis]
        for p in np.argwhere(np.diff(field<0,axis=axis)):
            f,g=field[tuple(p)],field[tuple(p+edge)]
            point=(p+edge*f/(f-g)-extent)*step
            ring=[tuple(v) for v in (p,p-a,p-a-b,p-b)]
            faces.append(ring if f<0 else ring[::-1])
            for key in ring:cells.setdefault(key,[]).append(point)
    pos={key:np.mean(v,axis=0) for key,v in cells.items()}
    normals={k:np.zeros(3) for k in cells}
    for face in faces:
        p,q,s,t=(pos[k] for k in face)
        n=np.cross(s-p,t-q)
        for key in face:normals[key]+=n
    indices={}
    for face in faces:
        angles=[atan2(pos[k][2],pos[k][0])/tau+.5 for k in face]
        ids=[]
        for key,u in zip(face,angles):
            seam=max(angles)-min(angles)>.5 and u<.5
            if (key,seam) not in indices:
                p=pos[key]
                uv=(u+int(seam),.25-p[1]/(14*r))
                indices[key,seam]=mesh.point(base+p,unit(normals[key]),uv,.92)
            ids.append(indices[key,seam])
        mesh.quad(*ids)
