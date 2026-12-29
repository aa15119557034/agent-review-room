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
# Piecewise ridgeline through the real summit. Staggered shelves to the east.
crest=31*np.sin(a/132)+14*np.sin(a/53)+6*np.sin(a/19)
divide=b-crest
profile=np.interp(a*1.14,[-1150,-680,-480,-344,-279,-202,-167,-112,-55,0,34,77,140,166,220,297,367,516,800,1150],
                  [0,87,170,244,353,326,371,415,455,477,465,460,389,419,393,327,257,168,65,0])
# Channel positions diverge down the face. Heights are measured in metres.
s=divide.clip(0)
cross=(a+.087*s+12*np.sin(s/75+a/122))/(1+s*.001)
ribs=np.zeros_like(r)
for center,width,drop in [(-285,51,34),(-186,36,46),(-115,37,53),(-38,46,42),
                          (42,36,56),(109,30,38),(184,48,57),(265,33,41),(357,52,46)]:
    offset=abs(cross-center)
    ribs=np.maximum(ribs,drop*np.maximum(0,1-offset/width)**1.3)
face=np.clip((s-14)/145,0,1)*np.clip((profile-.51*s-70)/107,0,1)
h=profile-abs(divide)*.71+ribs*face
h+=np.clip(r*21,0,1)*(coarse*4+detail*1.4)
h=np.maximum(h,np.maximum(0,1-r)**1.4*249)
h=np.clip(h,0,477-r*110)*np.clip((1-r)*5,0,1)
h*=1-.82*np.clip(b/850,0,1)**2
# Continuous canopy at the foot with a few outlying narrow firs.
forest=np.clip((110-h+coarse*8)/14,0,1)*np.clip((h-17)/18,0,1)
h+=forest*(11+2.6*detail)
db,da=np.gradient(h,2300/N)
slope=np.hypot(da,db)
line=h-256+coarse*18+detail*8
exposure=32-ribs*face+np.clip(1.15-slope,-.6,.7)*10+np.maximum(h-375,0)*.79+np.clip(215-s,0,90)*.29
score=np.minimum(line,exposure*2.6)
S=4096
def expand(data):
    field=Image.fromarray(data.astype('f'))
    halves=[field.crop((0,0,N+1,98)),field.crop((0,97,N+1,195))]
    return np.vstack([np.asarray(im.resize((S,height),Image.Resampling.BICUBIC))
                      for im,height in zip(halves,[1024,3072])])
def texture_noise(w,h):
    return np.asarray(Image.fromarray(rng.standard_normal((h,w)).astype('f')).resize((S,S),Image.Resampling.BILINEAR))
grain=texture_noise(520,127)+.42*texture_noise(1180,439)
cover=expand(score)+grain*(3+14*np.clip(1-abs(expand(line))/55,0,1))
mask=Image.fromarray((cover>0).astype('uint8')*255).filter(ImageFilter.GaussianBlur(.55))
mask.save(out/'snow-mask.png')
base=Image.fromarray(np.where((expand(h)<116+grain*6)[:,:,None],
                        np.uint8([49,82,68]),np.uint8([117,109,109])))
base.paste((252,249,241),(0,0,S,S),mask)
# Tangent detail comes from fluted rock relief, independent of the solar angle.
dV,dU=np.gradient(grain)
power=np.where(cover>0,.105,.36).astype('f')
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
