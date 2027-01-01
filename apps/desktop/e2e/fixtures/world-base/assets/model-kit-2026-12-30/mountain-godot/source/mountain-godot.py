from pathlib import Path
import sys,struct,json
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
out=Path(__file__).resolve().parents[1]
from terrain import erode,reduce_grid
height,area=erode(43,.016)
np.save(out/'height.npy',height.astype('<f4'))
np.save(out/'catchment.npy',area.astype('<f4'))
area=area.astype('<f4')
im=Image.fromarray(np.clip(255*np.log(area/area.min())/np.log(area.max()/area.min()),0,255).astype('uint8'))
im.save(out/'catchment.jpg',quality=97)
m=Mesh()
points,faces=reduce_grid(height)
for x,y,z,u,v in points:m.point(V(x,y,z),Y,(u,v))
m.f=faces
tri=np.array(m.f)
a,b,c=np.array(m.p)[tri].transpose(1,0,2)
norm=np.zeros_like(m.p)
np.add.at(norm,tri,np.cross(b-a,c-a)[:,None,:])
m.n=norm/np.linalg.norm(norm,axis=1)[:,None]
assert m.n[:,1].min()>0 and len(m.f)<=60000
path=out/'mountain.glb'
save(path,{'mountain':{('mass',0):m}},[dict(name='grey',pbrMetallicRoughness=dict(baseColorFactor=[.52,.52,.52,1],metallicFactor=0,roughnessFactor=1))],[])
raw=path.read_bytes()
n=struct.unpack_from('<I',raw,12)[0]
g=json.loads(raw[20:20+n])
del g['textures'],g['images']
data=json.dumps(g,separators=(',',':')).encode()
data+=b' '*(-len(data)%4)
path.write_bytes(raw[:8]+struct.pack('<II',len(raw)-n+len(data),len(data))+raw[16:20]+data+raw[20+n:])
