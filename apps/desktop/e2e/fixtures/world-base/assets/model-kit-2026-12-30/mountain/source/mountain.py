from pathlib import Path
import sys, random
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
out = Path(__file__).resolve().parents[1]

# Square-to-disc mapping with a continuous central divide and offset spurs.
N = 176
v,u = np.mgrid[-1:1:177j,-1:1:177j]
x,z = 1150*u*np.sqrt(1-v*v/2),1150*v*np.sqrt(1-u*u/2)
r = np.hypot(x,z)/1150
a,b = .814*x+.581*z,-.581*x+.814*z
noise = np.zeros_like(r)
rng = np.random.default_rng(19)
for scale in [5,10,20,40,80]:
    field = Image.fromarray(rng.normal(size=(scale,scale)).astype('f'))
    noise += (5/scale)**.64*np.abs(np.asarray(field.resize(r.shape,Image.Resampling.BICUBIC)))
divide = b-60*np.sin(a/140)-31*np.sin(a/60)
h = np.maximum(0,1-r)**1.36*325
for offset,summit in [(0,477),(-312,377),(396,328),(-640,216),(660,182)]:
    gap = a-offset+.25*divide*np.sin(offset+1)+18*np.sin(b/50)
    h = np.maximum(h,summit-.39*abs(gap)-.55*abs(divide))
    h = np.maximum(h,summit*.86-.76*abs(gap+divide*.32)-.32*abs(divide))
h = np.maximum(0,h-(noise*27+8*np.sin(z/18))*np.clip(r*7,0,1))
h *= np.clip((1-r)*5,0,1)
h = np.minimum(h,477-r*210)
dz,dx = np.gradient(h,1150*2/N)
slope = np.hypot(dx,dz)
atlas = Image.new('RGB',(2048,2048))
palette = np.array([[53,83,79],[76,107,92],[113,126,115],[122,126,136],[148,144,143],[184,190,201],[242,244,246],[255,252,244]])
def paint(field):
    return Image.fromarray(palette[field].astype('uint8')).resize(atlas.size,Image.Resampling.BILINEAR)
rock = np.where(noise>1.4,3,4)
field = np.where(h<78+noise*14,np.where(noise>1,0,1),np.where(h<135,2,rock))
snow = h-169-slope*137+noise*22
field = np.where(snow>0,np.where(noise>1.65,6,7),np.where(snow>-22,5,field))
atlas = paint(field)
m = Mesh()
for j in range(N+1):
    for i in range(N+1):
        p = V(x[j,i],h[j,i],z[j,i])
        k = m.point(p,unit(V(-dx[j,i],1,-dz[j,i])),(i/N,j/N),max(.64,1-noise[j,i]*.087))
        if i*j: m.quad(k-N-2,k-1,k,k-N-1)
# Irregular conifer stands in the foothills.
for j,i in rng.choice(np.argwhere((h>24)&(h<101)&(b>0)),size=1760,replace=False):
    p = V(x[j,i],h[j,i]-5,z[j,i])
    size = rng.uniform(5,12)
    ring = [p+V(cos(k*pi/2)*size,0,sin(k*pi/2)*size) for k in range(4)]
    uv = [(.43,.93)]*3
    for k in range(4):
        m.face([ring[k-1],p+Y*size*1.75,ring[k]],uv,.75)
save(out/'mountain.glb',{'mountain':{('body',0):m}},[material('alpine-snow-rock-fir')],[atlas])
