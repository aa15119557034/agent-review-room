from pathlib import Path
import sys, random
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
out = Path(__file__).resolve().parents[1]

from PIL import ImageFilter

# Rotate the disc into street space. Front half gets 75% of the UV height.
N=194
v,u=np.mgrid[-1:1:195j,-1:1:195j]
a,b=1150*u*np.sqrt(1-v*v/2),1150*v*np.sqrt(1-u*u/2)
ca,sa=901/hypot(901,644),644/hypot(901,644)
x,z=ca*a-sa*b,sa*a+ca*b
r=np.hypot(a,b)/1150
rng=np.random.default_rng(19)
def noise(n):
    field=Image.fromarray(rng.standard_normal((n,n)).astype('f'))
    return np.asarray(field.resize(r.shape,Image.Resampling.BICUBIC))
coarse=noise(20)
detail=noise(100)
crest=80*np.sin(a/156)+31*np.sin(a/58)+12*np.sin(a/21)
divide=b-crest
h=np.maximum(0,1-r)**1.4*295
for offset,summit in [(0,477),(-285,389),(340,355),(-586,254),(621,213)]:
    gap=a-offset+.3*divide*sin(offset+1)+11*np.sin(b/46)
    h=np.maximum(h,summit-.53*abs(gap)-.72*abs(divide))
    h=np.maximum(h,summit*.9-.94*abs(gap+divide*.37)-.4*abs(divide))
flutes=np.abs(np.sin((a+.24*b+15*coarse)/42))+.54*np.abs(np.sin((a-.18*b)/14))
h+=np.clip(r*18,0,1)*np.clip((h-70)/125,0,1)*(14*coarse+6*detail-27*flutes)
h-=np.minimum(1,r*24)*np.clip((h-180)/150,0,1)*abs(18*np.sin(a/24)+7*np.sin(b/18))
h=np.clip(h,0,477-r*235)*np.clip((1-r)*5,0,1)
h*=1-.82*np.clip(b/850,0,1)**2
# Continuous canopy at the foot with a few outlying narrow firs.
forest=np.clip((110-h+coarse*8)/14,0,1)*np.clip((h-17)/18,0,1)
h+=forest*(11+2.6*detail)
db,da=np.gradient(h,2300/N)
slope=np.hypot(da,db)
score=h-127-slope*123+8*coarse+14*flutes-21*detail
S=4096
def expand(data):
    field=Image.fromarray(data.astype('f'))
    halves=[field.crop((0,0,N+1,98)),field.crop((0,97,N+1,195))]
    return np.vstack([np.asarray(im.resize((S,height),Image.Resampling.BICUBIC))
                      for im,height in zip(halves,[1024,3072])])
def texture_noise(w,h):
    return np.asarray(Image.fromarray(rng.standard_normal((h,w)).astype('f')).resize((S,S),Image.Resampling.BILINEAR))
grain=texture_noise(520,127)+.42*texture_noise(1180,439)
cover=expand(score)+20*grain
mask=Image.fromarray((cover>0).astype('uint8')*255).filter(ImageFilter.GaussianBlur(.55))
mask.save(out/'snow-mask.png')
base=Image.fromarray(np.where((expand(h)<116+grain*6)[:,:,None],
                        np.uint8([49,82,68]),np.uint8([117,109,109])))
base.paste((252,249,241),(0,0,S,S),mask)
# Tangent detail comes from fluted rock relief, independent of the solar angle.
dV,dU=np.gradient(grain)
power=np.where(cover>0,.24,1.27).astype('f')
norm=np.stack((-dU*power,dV*power,np.ones_like(grain)),axis=2)
norm/=np.linalg.norm(norm,axis=2)[:,:,None]
normal=Image.fromarray(np.uint8((norm+1)*127.5))
mesh=Mesh()
for j in range(N+1):
    for i in range(N+1):
        p=V(x[j,i],h[j,i],z[j,i])
        normal3=unit(V(-.814*da[j,i]+.581*db[j,i],1,-.581*da[j,i]-.814*db[j,i]))
        uv=(i/N,.25+v[j,i]*(.75 if j>=97 else .25))
        k=mesh.point(p,normal3,uv)
        if i*j:mesh.quad(k-N-2,k-1,k,k-N-1)
for j,i in rng.choice(np.argwhere((forest>.68)&(b>0)&(b<510)&(h>78)),size=135,replace=False):
    p=V(x[j,i],h[j,i]-12,z[j,i])
    height=rng.uniform(15,22)
    ring=[p+V(cos(k*pi/2)*3,0,sin(k*pi/2)*3) for k in range(4)]
    for k in range(4):
        mesh.face([ring[k-1],p+Y*height,ring[k]],[(.4,.98),(.401,.979),(.402,.98)])
save(out/'mountain.glb',{'mountain':{('body',0):mesh}},
     [material('alpine-snow-rock-fir',normalTexture=dict(index=1))],[base,normal])
