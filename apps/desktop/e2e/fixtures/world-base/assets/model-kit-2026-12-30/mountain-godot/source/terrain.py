from pathlib import Path
import subprocess,heapq
from math import hypot,sqrt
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

def erode(steps,K):
    # Invert the first study's square-to-disc mapping on a metric raster.
    base=resize(resize(np.load(src/'initial.npy'),33),173)
    z,x=np.mgrid[-1:1:1024j,-1:1:1024j]
    r=np.hypot(x,z)
    def inverse(x,z):
        a=2+x*x-z*z
        b=2*np.sqrt(2)*x
        return (np.sqrt(np.maximum(0,a+b))-np.sqrt(np.maximum(0,a-b)))*.5
    h=bilinear(base,86*(1+inverse(x,z)),86*(1+inverse(z,x)))
    h=374*(np.maximum(h,0)/h.max())**.84
    h+=28*np.exp(-(r/.131)**2)
    rng=np.random.default_rng(630)
    h+=resize(rng.normal(size=(180,180)),N)*1.85+rng.normal(size=h.shape)*.24
    # Fade to sea over the apron, keep the outer 300 m submerged.
    coast=790+np.clip(resize(rng.normal(size=(16,16)),N)*43,-114,55)
    w=np.clip((coast-r*1150)/236,0,1)
    h=h*w*w*(3-2*w)-np.clip((r*1150-815)/335,0,1)*10
    result=subprocess.check_output(['node',str(src/'erosion.cjs'),str(steps),str(K)],input=h.astype('<f8').tobytes())
    h,area=np.frombuffer(result,'<f8').reshape(2,N,N)
    print('raw peak',h.max(),np.unravel_index(h.argmax(),h.shape),'max area',area.max(),flush=True)
    # Translate both fields together; the offshore apron absorbs the offset.
    shift=tuple(512-i for i in np.unravel_index(h.argmax(),h.shape))
    # Taper the recentering towards the coast.
    w=np.clip((660-r*1150)/490,0,1)
    w=w*w*(3-2*w)
    j,i=np.indices(h.shape)
    h=bilinear(h,i-w*shift[1],j-w*shift[0])

    r=np.hypot(x,z)*1150
    s=np.clip((r-730)/120,0,1)
    h=h*(1-s*s*(3-2*s))-s*s*(3-2*s)*(1+np.maximum(0,r-850)*.03)
    for _ in range(4):
        h=.5*h+.125*sum(np.roll(h,d,a) for d in (-1,1) for a in (0,1))
    # Keep the summit anchored after the last one-cell diffusion.
    h[512,512]=h.max()+.001
    # Recompute drainage at the final submerged boundary.
    post=subprocess.check_output(['node',str(src/'erosion.cjs'),'0','0'],input=h.astype('<f8').tobytes())
    h,area=np.frombuffer(post,'<f8').reshape(2,N,N)
    return h*(477/h.max()),area

def reduce_grid(h):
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
    for _ in range(4050):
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
    ca,sa=901/hypot(901,644),644/hypot(901,644)
    def point(i,j):
        if (i,j) not in index:
            index[i,j]=len(points)
            x,z=a[j,i],b[j,i]
            points.append((1150*(ca*x-sa*z),grid[j,i],1150*(sa*x+ca*z),(512.5+511.5*x)/1024,(512.5+511.5*z)/1024))
        return index[i,j]
    for _,i,j,w in sorted(queue):
        c=point(i+w//2,j+w//2)
        ring=[point(i,v) for v in sorted(cols[i]) if j<=v<j+w]
        ring+=[point(u,j+w) for u in sorted(rows[j+w]) if i<=u<i+w]
        ring+=[point(i+w,v) for v in sorted(cols[i+w],reverse=True) if j<v<=j+w]
        ring+=[point(u,j) for u in sorted(rows[j],reverse=True) if i<u<=i+w]
        for k,v in enumerate(ring):faces.append((c,ring[k-1],v))
    return points,faces
