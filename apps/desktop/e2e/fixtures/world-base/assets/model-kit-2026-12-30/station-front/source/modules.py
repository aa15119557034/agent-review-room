from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
from math import *
import random
swatches(0,'dcd4bf eee8d4 888881 565f65 343d45 394c54 302b28 fff6dc b04c42 703b35 604839 825e43 ad8057 d2aa7b dca844 f3ebd2 4a8279 74a094 224344 879875 b0a285 aa4436 d39b99 594135 b3b2a7 faf6e7 34494b 8d9996 625e55 423d3c b8d5d9 fffbe6')
def weighted(mesh):
    if not mesh.f:return
    tri=np.asarray(mesh.f)
    p=np.asarray(mesh.p)
    a,b,c=p[tri].transpose(1,0,2)
    sums=np.zeros_like(p)
    np.add.at(sums,tri,np.cross(b-a,c-a)[:,None,:])
    groups={}
    for i,pos in enumerate(p):groups.setdefault(tuple(pos.round(6)),[]).append(i)
    n=np.array(mesh.n)
    for group in groups.values():
        for i in group:
            ids=[j for j in group if n[i]@n[j]>.45]
            total=sums[ids].sum(0)
            if total@total>1e-18:mesh.n[i]=unit(total)

class Part:
    def __init__(self,key,lod):
        self.key,self.lod=key,lod
        self.meshes=[Mesh() for _ in range(3)]
    def box(self,x,y,z,w,h,d,c=0,level=2,b=.008,a=0,slot=0):
        if self.lod>level:return
        beam(self.meshes[slot],V(x,y,z),(w,h,d),c,0 if self.lod else b,a)
    def pipe(self,path,r,c=3,level=1,k=12):
        if self.lod>level:return
        pipe(self.meshes[0],[V(*p) for p in path],r,c,k if not self.lod else 6)
    def frame(self,x,y,z,w,h,c=10,r=.05,depth=.09,level=1):
        for sign in [-1,1]:
            self.box(x+sign*(w-r)/2,y,z,r,h,depth,c,level)
            self.box(x,y+sign*(h-r)/2,z,w-2*r,r,depth,c,level)
    def pane(self,x,y,z,w,h,c=10,r=.055):
        self.frame(x,y,z,w,h,c,r)
        self.box(x,y,z-.012,w-2*r,h-2*r,.016,30,1,.002,slot=1)
    def finish(self):
        parts={}
        for j,m in enumerate(self.meshes):
            if not m.f:continue
            if self.lod==0:weighted(m)
            if self.lod==2:assert not j
            parts[(['body','glass','lamp'][j],3 if self.lod==2 else j)]=m
        assert parts,self.key
        items[self.key+['','-lod1','-shadow'][self.lod]]=parts
def export(path,light='lamp-warm'):
    save(path,items,[material('paint-wood'),transparent('glass',.34),material(light,emissiveFactor=[1,.83,.56]),dict(name='shadow-only',alphaMode='OPAQUE')],[atlas])
