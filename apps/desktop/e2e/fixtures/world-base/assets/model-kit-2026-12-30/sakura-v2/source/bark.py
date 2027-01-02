"""Poly Haven sakura_bark, CC0. Source URLs and transformations in NOTES."""
from geometry import *
from PIL import ImageFilter
src=Path(__file__).parent
def read(key):return Image.open(src/('sakura_bark_'+key+'_2k.jpg'))
height=np.asarray(read('disp').convert('L').filter(ImageFilter.GaussianBlur(27)),float)
height=np.clip((height-height.mean())/(1.9*height.std()),-1,1)*.017
def textures(atlas):
    rgb=np.asarray(read('diff').convert('RGB'),dtype=np.float32)
    mono=rgb.mean(2)
    low=np.asarray(Image.fromarray(mono.astype('uint8')).filter(ImageFilter.GaussianBlur(74)))
    new=(mono-.77*low-.23*mono.mean())[:,:,None]*.84+.34*(rgb-mono[:,:,None])+[100,84,78]
    return [Image.fromarray(np.clip(new,34,195).astype('uint8')),atlas,read('nor_gl').convert('RGB')]

def scar(m,q,d,u):
    x=np.cross(Y,d)
    rings=[]
    for scale,z in [(1.32,-.6),(1.14,.17),(.92,.38),(.72,.24),(.61,-.09),(.25,-.19)]:
        ring=[]
        for j in range(19):
            a=tau*j/18
            n=x*cos(a)+Y*sin(a)
            p=q+u*(x*cos(a)*scale+Y*sin(a)*scale*1.31+d*z)
            ring.append(m.point(p,unit(d+n*(scale-.65)*2),(.41+cos(a)*scale*.08,.68-sin(a)*scale*.12),.72 if scale<.7 else .98))
        if rings:
            for j in range(18):m.quad(rings[-1][j],rings[-1][j+1],ring[j+1],ring[j])
        rings.append(ring)
    mid=m.point(q-d*u*.21,d,(.41,.68),.61)
    for j in range(18):m.f.append((ring[j],ring[j+1],mid))

class Bark(Mesh):
    def __init__(self,base,r):
        super().__init__()
        self.base=base
        self.radius=r
        self.pieces=[]
    def tube(self,path,r,k,uv,**kw):
        a=len(self.p)
        super().tube(path,r,k,uv,**kw)
        root=np.linalg.norm(path[0]-self.base)<.01
        trunk=a==0
        dist=np.r_[0,np.cumsum(np.linalg.norm(np.diff(path,axis=0),axis=1))]
        span=tau*r[0]/1.6
        if span>1:span=round(span)
        for i,l in enumerate(dist):
            off=a+i*(k+1)+(k if i else 0)
            for j in range(k+1):
                self.uv[off+j]=(span*j/k+.23,.41-l/1.6)
        if root or trunk:self.pieces.append((a,len(self.p),trunk,k,len(path)))

    def finish(self,lo,hi):
        p=np.asarray(self.p)
        n=np.asarray(self.n)
        uv=np.asarray(self.uv)
        radius=self.radius
        # A common cylindrical chart spans the fork and the entering tubes.
        # Blend toward branch arc length away from the shared collar.
        dist=np.linalg.norm(p-self.base,axis=1)
        selected=np.zeros(len(p),bool)
        select=np.zeros(len(p),bool)
        select[lo:hi]=True
        selected[lo:hi]=True
        for a,b,trunk,k,ns in self.pieces:
            selected[a:b]=True
            select[a:b]=dist[a:b]<2.55*radius
        ids=np.where(select)[0]
        v=p[ids]-self.base
        uv[ids,0]=-np.arctan2(v[:,2],v[:,0])/tau*max(1,round(tau*radius/1.6))
        uv[ids,1]=.41-self.base[1]/1.6-v[:,1]/1.6
        # Continue each tube from its closest collar ring, transporting
        # the phase around the circumference and length along its centre.
        for a,b,trunk,k,nrings in self.pieces:
            rings=np.array([np.arange(a+i*(k+1)+(k if i else 0),a+i*(k+1)+(k if i else 0)+k+1) for i in range(nrings)])
            if trunk:rings=rings[::-1]
            centres=p[rings[:,:-1]].mean(1)
            arc=np.r_[0,np.cumsum(np.linalg.norm(np.diff(centres,axis=0),axis=1))]
            anchor=np.argmin(abs(arc-1.12*radius))
            ring=rings[anchor]
            frac=np.arange(k+1)/k
            period=max(1,round(tau*radius/1.6)) if trunk else 1
            offset=np.angle(np.exp(2j*pi*(uv[ring,0]-period*frac)).mean())/tau
            for i,row in enumerate(rings):
                if i<anchor:continue
                target=np.stack((offset+period*frac,np.full(k+1,uv[ring,1].mean()+(1 if trunk else -1)*(arc[i]-arc[anchor])/1.6)),axis=1)
                t=np.clip((arc[i]-arc[anchor])/(radius*.88),0,1)
                if t<1:
                    src=uv[row]
                    target=target+(src-target-np.round(src-target))*(1-t)
                uv[row]=target
        # Average across the two independently tessellated parts of the fork.
        old=n.copy()
        near=np.where(select & ((np.arange(len(p))<lo)|(np.arange(len(p))>=hi)))[0]
        shell=p[lo:hi]
        for j in near:
            delta=shell-p[j]
            d=np.sum(delta*delta,axis=1)
            mask=(d<(.38*radius)**2)&((old[lo:hi]@old[j])>.12)
            if not np.any(mask):continue
            w=np.exp(-d[mask]/(.24*radius)**2)
            avg=unit(w@old[lo:hi][mask])
            n[j]=unit(avg+old[j])
            n[lo:hi][mask]=normalize_rows(n[lo:hi][mask]+w[:,None]*old[j])
        # UV seams split only attributes. Displacement uses the unsplit surface.
        u,v=np.floor((uv%1)*2048).astype(int).T
        weight=np.clip((3.15-p[:,1])/.5,0,1)*selected
        focus=np.where(selected)[0]
        _,first,lookup=np.unique(p[focus].round(6),axis=0,return_index=True,return_inverse=True)
        delta=n*(height[v,u]*weight)[:,None]
        p[focus]+=delta[focus[first[lookup.reshape(-1)]]]
        p[:,1]=np.maximum(p[:,1],-.05)
        self.p=list(p)
        self.n=list(n)
        self.uv=list(uv)
        for i,face in enumerate(self.f):
            if not select[face[0]] and not select[face[1]] and not select[face[2]]:continue
            tri=list(face)
            for j in (1,2):
                shift=np.round(uv[tri[0]]-uv[tri[j]])
                if np.any(shift):
                    a=tri[j]
                    tri[j]=self.point(p[a],n[a],uv[a]+shift,self.ao[a][0])
            self.f[i]=tuple(tri)
def normalize_rows(v):return v/np.linalg.norm(v,axis=1)[:,None]
