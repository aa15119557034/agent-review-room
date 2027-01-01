"""雪山灰模的侵蚀样例（C酱，X-51 B33）。只作做法参考，不是成品模型。
用法: python erosion.py 5 .06 1.15 .16 out.png   依赖 numpy numba scipy Pillow
参数依次是 抬升 U、坡面扩散、临界坡度、侵蚀系数 K；最后是预览图路径。
"""
import sys,time
from PIL import Image
from scipy.ndimage import map_coordinates
import numpy as np, numba as nb, heapq
from scipy.ndimage import gaussian_filter, zoom

L=2300.; rng=np.random.default_rng(7)
def noise(n,cells,seed):
    r=np.random.default_rng(seed); return np.clip(zoom(r.standard_normal((cells+3,cells+3)),(n/cells),order=3)[:n,:n],-2,2)
@nb.njit
def route(h,base,dx):
    n=h.shape[0]; N=n*n; z=h.ravel(); rec=np.arange(N); order=np.empty(N,np.int64); k=0
    done=np.zeros(N,nb.boolean); q=[(0.0,0)]; q.pop()
    for i in range(N):
        if base.ravel()[i]: done[i]=True; heapq.heappush(q,(z[i],i))
    dist=np.full(N,dx); fl=z.copy()
    while q:
        e,i=heapq.heappop(q); order[k]=i; k+=1; r=i//n; c=i%n
        for a in range(-1,2):
            for b in range(-1,2):
                y=r+a; x=c+b
                if (a or b) and 0<=y<n and 0<=x<n:
                    j=y*n+x
                    if not done[j]:
                        done[j]=True; fl[j]=max(z[j],e+1e-3); rec[j]=i; dist[j]=dx*(1.41421356 if a and b else 1.); heapq.heappush(q,(fl[j],j))
    # steepest descent on filled surface
    for i in range(N):
        if rec[i]==i: continue
        r=i//n;c=i%n;best=(fl[i]-fl[rec[i]])/dist[i]
        for a in range(-1,2):
            for b in range(-1,2):
                y=r+a;x=c+b
                if (a or b) and 0<=y<n and 0<=x<n:
                    j=y*n+x;d=dx*(1.41421356 if a and b else 1.);s=(fl[i]-fl[j])/d
                    if s>best: best=s;rec[i]=j;dist[i]=d
    order=np.argsort(fl)
    A=np.full(N,dx*dx)
    for t in range(N-1,-1,-1):
        i=order[t]
        if rec[i]!=i: A[rec[i]]+=A[i]
    return rec,dist,order,A
@nb.njit
def erode(z,rec,dist,order,A,K,dt,m,sc):
    for i in order:
        j=rec[i]
        if j!=i:
            f=K[i]*dt*A[i]**m/dist[i]; v=(z[i]+f*z[j])/(1+f)
            z[i]=min(v,z[j]+sc[i]*dist[i])
def run(n,h,steps,U,K,D,sc,m=.45,dt=1.):
    dx=L/(n-1); base=U<=0
    for s in range(steps):
        h=h+U*dt; h[base]=0
        rec,dist,order,A=route(h,base,dx); z=h.ravel().copy(); erode(z,rec,dist,order,A,K.ravel(),dt,m,(sc*np.exp(.22*noise(n,24,8)+.10*noise(n,60,9))).ravel()); h=z.reshape(n,n)
        for _ in range(1):
            p=np.pad(h,1,'edge'); h=h+D*(p[:-2,1:-1]+p[2:,1:-1]+p[1:-1,:-2]+p[1:-1,2:]-4*h)
        h[base]=0
    return h,A.reshape(n,n)
def fields(n):
    y,x=np.mgrid[-1:1:n*1j,-1:1:n*1j]
    w=.10*noise(n,5,3); x2=x+w; y2=y+.10*noise(n,5,4)
    r=np.sqrt((x2/.86)**2+(y2/.80)**2)          # coast
    spine=.07*np.sin(3.1*x+.6)
    g=np.exp(-((y2-spine)/.42)**2)*np.exp(-(np.abs(x2)/.74)**2.4)
    t=np.clip((.97-r)/.5,0,1); t=t*t*(3-2*t)
    u=(.10+.90*g)*(.06+.94*t)*(1+.16*noise(n,7,5)); u=np.clip(u,.004,None)
    u[r>=.97]=0
    K=np.exp(.35*noise(n,12,6))
    return u,K
UU,DD,SC,KK=map(float,sys.argv[1:5]);t=time.time(); n=256
u,K=fields(n); h=rng.random((n,n))*5; h,A=run(n,h,120,u*UU,K*KK,DD,SC)
n=512; u,K=fields(n); h=zoom(h,2,order=1)+rng.random((n,n))*1.5; h,A=run(n,h,60,u*UU,K*KK,DD,SC)
s=477/h.max(); h*=s; dx=L/(n-1)
gy,gx=np.gradient(h,dx); sl=np.degrees(np.arctan(np.hypot(gx,gy))); print('scale',s,'slope pct',np.percentile(sl[h>1],[10,50,90,97]),time.time()-t)

# perspective render by column ray-march from street camera
def view(cam,look,fov,sun,W=900,H=450):
    c=np.array(cam,float); f=np.array(look,float)-c; f/=np.linalg.norm(f); r=np.cross(f,[0,1,0]); r/=np.linalg.norm(r); up=np.cross(r,f)
    t=np.tan(np.radians(fov/2)); X,Y=np.meshgrid(np.linspace(-t,t,W),np.linspace(t*H/W,-t*H/W,H)); d=f+X[...,None]*r+Y[...,None]*up; d/=np.linalg.norm(d,axis=-1,keepdims=True)
    N=np.dstack([-gx,np.ones_like(h),-gy]); N/=np.linalg.norm(N,axis=-1,keepdims=True); L_=np.array(sun,float); L_/=np.linalg.norm(L_)
    sh=np.ones_like(h); yy,xx=np.mgrid[0:n,0:n]
    for q in np.arange(6,700,6.):
        a=np.clip(((yy*dx+L_[2]*q)/dx).round().astype(int),0,n-1); b=np.clip(((xx*dx+L_[0]*q)/dx).round().astype(int),0,n-1); sh[h[a,b]>h+L_[1]*q+2]=0
    img=np.clip(N@L_,0,1)*gaussian_filter(sh,.6)*.75+.25*(.6+.4*N[...,1])
    out=np.full((H,W),.68); hit=np.zeros((H,W),bool); T=np.zeros((H,W))
    for q in np.arange(100,3500,3.):
        P=c+d*q; a=((P[...,2]+L/2)/dx).astype(int); b=((P[...,0]+L/2)/dx).astype(int); ok=(a>=0)&(a<n)&(b>=0)&(b<n)
        g=map_coordinates(h,[(P[...,2]+L/2)/dx,(P[...,0]+L/2)/dx],order=1); k=(~hit)&(P[...,1]<=g); out[k]=map_coordinates(img,[((P[...,2]+L/2)/dx)[k],((P[...,0]+L/2)/dx)[k]],order=1,cval=.5); hit|=k
    return out
a=view((-644,10,901),(0,220,0),69,(-.7,.6,.35)); b=view((1500,560,1700),(0,150,0),60,(-.7,.5,.5)); 
m=np.log(A); m=(m-m.min())/(m.max()-m.min()); m=np.array(Image.fromarray((m*255).astype('uint8')).resize((450,450))); hl=np.array(Image.fromarray((h/477*255).astype('uint8')).resize((450,450)))
Image.fromarray(np.vstack([(a*255).clip(0,255),(b*255).clip(0,255),np.hstack([m,hl])]).astype('uint8')).save(sys.argv[5]); print(time.time()-t)
