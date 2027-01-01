from pathlib import Path
import sys,struct,json
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
import random
swatches(0,'55432c 806347 244635 315639 406a40 508047 649352 759f5a 8fb663 a5c873')
def center(u):
    if corner:
        a=u*pi/2
        return V(-.5+.5*sin(a),0,.5-.5*cos(a)),V(-sin(a),0,cos(a))
    return V(u-.5,0,0),V(0,0,1)

def sample(u,t):
    p,d=center(u)
    ang=t*tau
    co,si=cos(ang),sin(ang)
    def powr(v,e):return copysign(abs(v)**e,v)
    radius=.255 if lod!=2 else .282
    z=powr(co,.42)*radius
    y=.135+(.5+.5*powr(si,.43))*(h-.175)
    ramp=1
    if end and u>.74:
        ramp=sqrt(max(.0001,1-((u-.74)/.26)**2))
        z*=ramp
    n=unit(d*powr(co,1.55)+Y*powr(si,1.55)*.56)
    if end:n=unit(n*ramp+V(sqrt(max(0,1-ramp*ramp)),0,0))
    r=(.016*sin(ang*5+u*21+idx)+.013*cos(u*33-ang*9))*sin(pi*u)**2 if lod!=2 else 0
    return p+d*z+Y*y+n*r,n

def surface():
    steps,k=[(16,24),(8,14),(3,8)][lod]
    for i in range(steps+1):
        for j in range(k):
            p,n=sample(i/steps,j/k)
            a=m.point(p,n,uv(3),.57+.41*min(1,p[1]/h))
            if i:
                b=a-1 if j else a+k-1
                m.quad(b-k,b,a,a-k)
    # Recess closures to avoid coplanar caps where modules meet.
    start_dir=V(1,0,0)
    last_dir=V(0,0,1) if corner else start_dir
    m.face([m.p[j]+start_dir*.006 for j in range(k)],[uv(3)]*k,.68)
    m.face([m.p[-k-1-j]-last_dir*(0 if end else .006) for j in range(k)],[uv(3)]*k,.68)

def sprig(u,t,new=False):
    p,n=sample(u,t)
    p-=n*.008
    x=unit(np.cross(n,Y if abs(n[1])<.89 else V(1,0,0)))
    z=np.cross(n,x)
    if new:
        q=p+Y*rng.uniform(.061,.115)+x*.022
        pipe(m,[p,q],[.003,.001],6,4)
        p=q
    for j in range(4 if lod==0 else 3):
        a=2.4*j+u*30+t*14
        d=x*cos(a)+z*sin(a)
        normal=unit(n+d*.4+Y*.51)
        length=rng.uniform(.061,.103)*(1.57 if lod else 1)*(.72 if new else 1)
        axis=unit(d+n*rng.uniform(.12,.81)+Y*.21)
        side=unit(np.cross(axis,normal))*length*rng.uniform(.23,.37)
        q=p+axis*length*.52+n*.009
        tip=p+axis*length
        verts=[p,q+side,tip,q-side]
        if not lod:verts=[p,q+side,tip,q-side,q-side*.7-axis*length*.23]
        tone=8+rng.randrange(2) if new else min(8,int(3+3*p[1]/h+rng.uniform(-.65,1.7)))
        f.face(verts,[uv(tone)]*len(verts),min(1,.68+.32*p[1]/h),[.08]+[1]*(len(verts)-1))
        f.n[-len(verts):]=[normal]*len(verts)

for idx,key in enumerate(['a','b','end','corner','low']):
 for lod in range(3):
    corner=key=='corner'
    end=key=='end'
    h=.78 if key=='low' else 1.26
    rng=random.Random(451+idx)
    m,f=Mesh(),Mesh()
    surface()
    if lod!=2:
        for j in range(3):
            p,d=center((j+rng.uniform(.28,.74))/3)
            q=p+Y*.21+d*rng.uniform(-.048,.048)
            pipe(m,[p-Y*.018,q],[.026,.015],0,5)
            if not lod:
                for s in (-1,1):
                    pipe(m,[p+Y*.076,q+d*s*.146+Y*.04],[.012,.006],1,5)
        ts=np.linspace(-.18,.68,481)
        track=np.array([sample(.27,t)[0] for t in ts])
        distance=np.r_[0,np.cumsum(np.linalg.norm(np.diff(track,axis=0),axis=1))]
        count=320 if not lod else 80
        for i in range(count):
            sprig((i%10+rng.random())/10,np.interp((i//10+rng.random())*10/count*distance[-1],distance,ts))
        if not lod:
            for j in range(6):sprig(rng.uniform(.04,.96),rng.uniform(.19,.31),True)
    name='hedge-'+key+['','-lod1','-shadow'][lod]
    assert len(m.f)+len(f.f)<=[5000,800,60][lod]
    items[name]={('body',0):m}
    if f.f:items[name]['leaves',1]=f
save(out/'hedge.glb',items,[material('wood-green'),material('leaf-crown',doubleSided=True)],[atlas])
