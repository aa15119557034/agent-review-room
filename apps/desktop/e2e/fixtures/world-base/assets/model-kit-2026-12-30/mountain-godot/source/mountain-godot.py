from pathlib import Path
import sys,struct,json
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
out=Path(__file__).resolve().parents[1]
N=172
v,u=np.mgrid[-1:1:173j,-1:1:173j]
x=1150*u*np.sqrt(1-.5*v*v)
z=1150*v*np.sqrt(1-.5*u*u)
r=np.hypot(x,z)/1150
rng=np.random.default_rng(777)
def rough(size):
    field=Image.fromarray(rng.normal(size=(size,size)).astype('f'))
    return np.asarray(field.resize(x.shape,Image.Resampling.BICUBIC))
def fade(a):
    a=np.clip(a,0,1)
    return a*a*(3-2*a)
warp=rough(13)
grain=rough(49)
divide=62*np.sin(x/141)+31*np.sin(x/64)-13*np.sin(x/32)
t=z-divide
crest=np.interp(x,[-1150,-920,-702,-550,-445,-351,-252,-185,-111,-69,0,49,101,180,250,339,412,507,649,745,952,1150],
                [0,89,208,285,276,379,369,413,457,452,477,473,461,417,410,370,394,284,250,168,88,0])
d=np.abs(t)
flow=x-.21*t+21*warp+13*np.sin(z/66+x/140)
h=crest*np.exp(-(d/(404+49*np.sin(x/177)))**1.07)
relief=np.zeros_like(h)
for i,(a,drift,width) in enumerate([(-735,-.12,70),(-564,-.27,59),(-357,-.12,68),(-214,.08,46),(-119,-.21,60),(14,.15,61),(102,.33,41),(241,.04,62),(430,.21,58),(601,.25,65)]):
    offset=x-a-drift*t+warp*14+11*np.sin(z/61+i)
    spread=width+.083*d
    branch=np.minimum(abs(offset),abs(offset+(-1)**i*.47*(d-136))+np.maximum(0,136-d))
    relief=np.maximum(relief,np.exp(-branch/spread))
h+=(relief*148-77)*fade(d/93)*fade((810-d)/485)
h+=(7*warp+5*grain-16*abs(np.sin(flow/24+grain*.25))+3*rough(114))*fade(r*13)*fade(h/215)
h*=fade((1-r)/.37)*(1-.49*fade((z-25)/660))
# Cut smaller tributaries into the high apron and break up the central buttress.
incision=np.abs(flow-38*np.sin(z/96)-18*np.sin(z/32))
h-=34*np.exp(-incision/23)*fade(d/85)*fade((580-d)/215)
h-=13*np.exp(-abs(np.sin(flow/34+warp*.28))*4)*fade(h/180)*fade(r*19)
h=np.clip(h,0,477-68*r)
h[N//2,N//2]=477
ca,sa=901/hypot(901,644),644/hypot(901,644)
points=np.stack((ca*x-sa*z,h,sa*x+ca*z),axis=2)
m=Mesh()
for j in range(N+1):
    for i in range(N+1):
        k=m.point(points[j,i],Y,((u[j,i]+1)/2,(v[j,i]+1)/2))
        if i and j:
            a=k-N-2
            if (i+j)%2:m.quad(a,k-1,k,a+1)
            else:m.f.extend([(a,k-1,a+1),(k-1,k,a+1)])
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
