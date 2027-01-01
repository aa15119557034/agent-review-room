from pathlib import Path
import subprocess,heapq
from math import sqrt
import numpy as np
from PIL import Image
src=Path(__file__).parent
N=1024
def resize(a,n):
    return np.asarray(Image.fromarray(a.astype('f')).resize((n,n),Image.Resampling.BICUBIC))
def bilinear(a,i,j):
    x=np.minimum(np.int32(i),len(a)-2)
    z=np.minimum(np.int32(j),len(a)-2)
    s,t=i-x,j-z
    return (a[z,x]*(1-s)+a[z,x+1]*s)*(1-t)+(a[z+1,x]*(1-s)+a[z+1,x+1]*s)*t

# Multiresolution uplift and stream power follow the project study 649fc068.
def noise(n,cells,seed):
    a=np.random.default_rng(seed).standard_normal((cells+3,)*2)
    return np.clip(resize(a,round(n*(cells+3)/cells))[n//(2*cells):n//(2*cells)+n,n//(2*cells):n//(2*cells)+n],-2,2)

def fields(n):
    z,x=np.mgrid[-1:1:n*1j,-1:1:n*1j]
    u=x+.10*noise(n,5,3)
    v=z+.10*noise(n,5,4)
    radius=np.hypot(u/.86,v/.8)
    spine=.07*np.sin(3.1*x+.6)
    core=np.exp(-((v-spine)/.42)**2-(abs(u)/.74)**2.4)
    t=np.clip((.97-radius)/.5,0,1)
    t=t*t*(3-2*t)
    lift=(.10+.90*core)*(.06+.94*t)*(1+.16*noise(n,7,5))
    lift*=1-.27*np.exp(-((x+.37)/.26)**2-((z-.25)/.32)**2)
    lift+=.43*np.exp(-(x/.39)**2-(z/.17)**2)
    r=np.hypot(x,z)
    lift=np.where((radius<.97)&(r<.92),np.maximum(.004,lift),0)
    shore=np.clip((.776-r)/.35,0,1)
    lift*=shore*shore*(3-2*shore)*(.34+.66*np.exp(-((x/.65)**2+(z/.43)**2)))
    strength=.35*noise(n,12,6)
    if n>=512:strength+=.19*noise(n,75,42)+.08*noise(n,135,53)
    critical=1.15*np.exp(.15*noise(n,24,8)+.10*noise(n,60,9))
    strength-=.24*np.exp(-(r/.32)**2)
    if n>=512:
        strength+=np.exp(-(r/.28)**2)*(.28+.32*noise(n,53,36))
    return lift,.16*np.exp(strength),critical

def erode(U=2.95):
    rng=np.random.default_rng(7)
    for n,steps in [(256,120),(512,60),(1024,25)]:
        h=rng.random((n,n))*5 if n==256 else resize(h,n).clip(0)+rng.random((n,n))*(768/n)
        lift,k,sc=fields(n)
        data=np.stack((h,lift*U,k,sc)).astype('<f8')
        raw=subprocess.check_output(['node',str(src/'erosion.cjs'),str(steps),str(n)],input=data.tobytes())
        h,area=np.frombuffer(raw,'<f8').reshape(2,n,n)
        print(n,h.max(),np.unravel_index(h.argmax(),h.shape),flush=True)
    # Regional uplift shared by the bed and channels, separated from
    # local relief so the hillslope limiter cannot erase the massif.
    z,x=np.mgrid[-1:1:1024j,-1:1:1024j]
    dome=np.clip(1-(x/.76)**2-((z-.035*np.sin(x*6))/.65)**2,0,1)**2.45
    h=h+228*dome
    print("summit",h.max(),flush=True)
    shift=tuple(512-i for i in np.unravel_index(h.argmax(),h.shape))
    h=np.roll(h,shift,(0,1))
    j,i=np.indices(h.shape)
    r=np.hypot(i-512,j-512)*2300/1023
    h=h*(477/h.max())
    w=np.clip((850-r)/125,0,1)
    h=h*w*w*(3-2*w)-np.clip((r-800)/350,0,1)*10
    raw=subprocess.check_output(['node',str(src/'erosion.cjs'),'0','1024'],input=np.stack((h,lift,k,sc)).astype('<f8').tobytes())
    area=np.frombuffer(raw,'<f8').reshape(2,1024,1024)[1]
    return h,area
def reduce_grid(h,splits=4050):
    # Dyadic subdivision by departure from local linear interpolation.
    # Shared boundary samples prevent T-junctions between unequal cells.
    L=1024
    z,x=np.mgrid[-1:1:1025j,-1:1:1025j]
    a=x*np.sqrt(1-z*z*.5)
    b=z*np.sqrt(1-x*x*.5)
    grid=bilinear(h,np.clip(512+a*511.5,0,1023),np.clip(512+b*511.5,0,1023))
    peak=np.unravel_index(grid.argmax(),grid.shape)
    grid*=477/grid.max()
    queue=[]
    def add(i,j,w):
        m=w//2
        f=grid[j:j+w+1:m,i:i+w+1:m]
        e=max(abs(f[1,1]*4-f[::2,::2].sum())*.25,
              np.max(abs(f[0]+f[2]-2*f[1]))*.5,
              np.max(abs(f[:,0]+f[:,2]-2*f[:,1]))*.5)
        score=(e+.06)*sqrt(w)
        if f.max()<0:score*=.025
        if w>32 and (i==0 or j==0 or i+w==L or j+w==L):score+=1000
        if j<=peak[0]<=j+w and i<=peak[1]<=i+w:score+=10000
        heapq.heappush(queue,(-score,i,j,w))
    add(0,0,L)
    for _ in range(splits):
        item=heapq.heappop(queue)
        frozen=[]
        while item[3]<=2:
            frozen.append(item)
            item=heapq.heappop(queue)
        for el in frozen:heapq.heappush(queue,el)
        _,i,j,w=item
        for u in [i,i+w//2]:
            for v in [j,j+w//2]:add(u,v,w//2)
    rows,cols={},{}
    for _,i,j,w in queue:
        for u in [i,i+w]:
            for v in [j,j+w]:
                rows.setdefault(v,set()).add(u)
                cols.setdefault(u,set()).add(v)
    points=[]
    index={}
    faces=[]
    def point(i,j):
        if (i,j) not in index:
            index[i,j]=len(points)
            x,z=a[j,i],b[j,i]
            points.append((1150*x,grid[j,i],1150*z,(512.5+511.5*x)/1024,(512.5+511.5*z)/1024))
        return index[i,j]
    for _,i,j,w in sorted(queue):
        c=point(i+w//2,j+w//2)
        ring=[point(i,v) for v in sorted(cols[i]) if j<=v<j+w]
        ring+=[point(u,j+w) for u in sorted(rows[j+w]) if i<=u<i+w]
        ring+=[point(i+w,v) for v in sorted(cols[i+w],reverse=True) if j<v<=j+w]
        ring+=[point(u,j) for u in sorted(rows[j],reverse=True) if i<u<=i+w]
        for k,v in enumerate(ring):faces.append((c,ring[k-1],v))
    return points,faces
