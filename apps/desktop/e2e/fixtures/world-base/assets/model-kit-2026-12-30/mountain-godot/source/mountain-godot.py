from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
out=Path(__file__).resolve().parents[1]
from terrain import erode,reduce_grid
height,area=erode()
np.save(out/'height.npy',height.astype('<f4'))
np.save(out/'catchment.npy',area.astype('<f4'))
area=area.astype('<f4')
im=Image.fromarray(np.clip(255*np.log(area/area.min())/np.log(area.max()/area.min()),0,255).astype('uint8'))
im.save(out/'catchment.jpg',quality=97)
from surface import paint

def build(splits,limit):
    m=Mesh()
    points,faces=reduce_grid(height,splits)
    for x,y,z,u,v in points:m.point(V(x,y,z),Y,(u,v))
    m.f=faces
    tri=np.array(m.f)
    a,b,c=np.array(m.p)[tri].transpose(1,0,2)
    norm=np.zeros_like(m.p)
    np.add.at(norm,tri,np.cross(b-a,c-a)[:,None,:])
    m.n=norm/np.linalg.norm(norm,axis=1)[:,None]
    assert m.n[:,1].min()>0 and len(m.f)<=limit
    return {('mass',0):m}

levels={'mountain':build(4050,60000),'mountain-lod1':build(705,10000)}
albedo,normal=paint(height,area,out)
mat=material('mountain',normalTexture=dict(index=1))
mat['pbrMetallicRoughness']['roughnessFactor']=.91
save(out/'mountain.glb',levels,[mat],[albedo,normal])
