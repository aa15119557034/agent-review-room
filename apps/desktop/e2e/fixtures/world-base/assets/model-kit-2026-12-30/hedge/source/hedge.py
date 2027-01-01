from pathlib import Path
import sys,struct,json
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
import random
swatches(0,'55432c 806347 244635 315639 406a40 508047 649352 759f5a 8fb663 a5c873')
# Dense hand-built elliptical leaf mosaic, reserved lower atlas.
paint=random.Random(362)
draw.rectangle((0,510,2047,2047),'#172c18')
for i in range(46000):
    x,y=paint.uniform(0,2048),paint.uniform(510,2048)
    a=paint.uniform(0,tau)
    r=paint.uniform(10,19)
    pts=[(x+r*(cos(a)*cos(t)-.48*sin(a)*sin(t)),y+r*(sin(a)*cos(t)+.48*cos(a)*sin(t))) for t in np.arange(9)*tau/9]
    draw.polygon(pts,paint.choice(['#203e22','#294b2b','#345833']))
atlas=atlas.convert('RGBA')
draw=ImageDraw.Draw(atlas)
for variant in range(3):
    x=768+variant*400
    draw.rectangle((x,0,x+399,399),(0,0,0,0))
    draw.line([(x+194,388),(x+200,35)],'#67834b',6)
    for j in range(14):
        a=2.4*j+.42*variant
        cx=x+200+cos(a)*(64+52*(j%3)/2)
        cy=200+sin(a)*(63+51*(j%3)/2)
        draw.line([(x+200,200),(cx,cy)],'#577435',5)
        a+=paint.uniform(-.7,.7)
        pts=[(cx+71*cos(a)*cos(t)-45*sin(a)*sin(t),cy+71*sin(a)*cos(t)+45*cos(a)*sin(t)) for t in np.arange(18)*tau/18]
        draw.polygon(pts,['#406438','#57824a','#719754'][(j+variant)%3])
        draw.line([(cx-61*cos(a),cy-61*sin(a)),(cx+49*cos(a),cy+49*sin(a))],'#89a367',3)
for i,color in enumerate('55432c 806347 244635 315639 406a40 508047 649352 759f5a 8fb663 a5c873'.split()):
    draw.rectangle((i*184,409,i*184+182,499),'#'+color)
def uv(i):return ((i*184+90)/2048,455/2048)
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
    if lod!=2:
        for u0,y0 in [(.21,.37),(.55,.68),(.79,.49)]:
            r-=.036*exp(-((u-u0)/.117)**2-((y/h-y0)/.14)**2)*sin(pi*u)**.35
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

    if lod==2:return
    # Unwrap both flanks and the ends independently.
    for i,p in enumerate(m.p):
        if i<(steps+1)*k:
            u=(i//k)/steps
            v=(p[1]+.26*max(0,m.n[i][1]))/1.56
        else:
            u=.5+p[2] if not corner or i<len(m.p)-k else .5+p[0]
            v=p[1]/1.35
        m.uv[i]=(.03+.47*u+.08*idx,.28+.69*v)
        m.ao[i]=[.95]*3

def sprig(u,t,new=False):
    if u<0:
        p=V(rng.uniform(-.209,.209),rng.uniform(.19,h-.098),.494)
        n=V(0,0,1)
    else:p,n=sample(u,t)
    p-=n*.001
    x=unit(np.cross(n,Y if abs(n[1])<.89 else V(1,0,0)))
    z=np.cross(n,x)
    if new:
        q=p+Y*rng.uniform(.061,.115)+x*.022
        pipe(m,[p,q],[.003,.001],6,4)
        p=q
    for j in range(3):
        a=2.4*j+u*30+t*14
        d=x*cos(a)+z*sin(a)
        normal=unit(n+d*.4+Y*.51)
        length=rng.uniform(.030,.040)
        axis=unit(d+n*rng.uniform(.12,.81)+Y*.21)
        side=unit(np.cross(axis,normal))*length*rng.uniform(.23,.37)
        q=p+axis*length*.52+n*.002
        tip=p+axis*length
        verts=[p,q+side,tip-axis*.004+side*.68,tip,tip-axis*.004-side*.68,q-side]
        tone=8+rng.randrange(2) if new else min(8,int(3+3*p[1]/h+rng.uniform(-.65,1.7)))
        f.face(verts,[uv(tone)]*len(verts),min(1,.68+.32*p[1]/h),[.08]+[1]*(len(verts)-1))
        f.n[-len(verts):]=[normal]*len(verts)

def card(u,t,i):
    if u<0:
        p=V(rng.uniform(-.212,.212),rng.uniform(.21,h-.09),.494)
        n=V(0,0,1)
    else:p,n=sample(u,t)
    c=p+n*(.012+.011*(i%3))
    a=rng.random()*tau
    x=unit(np.cross(n,Y if abs(n[1])<.9 else V(1,0,0)))
    z=np.cross(n,x)
    w=(.125 if lod else .068)*rng.uniform(.95,1.08)
    l=(x*cos(a)+z*sin(a)+n*rng.uniform(-.18,.18))*w
    b=(-x*sin(a)+z*cos(a)+n*rng.uniform(-.16,.16))*w
    slot=768+400*rng.randrange(3)
    base=center(max(0,u))[0] if u>=0 else p-n*.27
    normal=unit(p-base-Y*h*.5+n*.48)
    for j in ([-1,1] if lod else [-1,0,1]):
        for k in [-1,1]:
            f.point(c+l*j+b*k-n*.01*j*j,normal,((slot+200+197*j)/2048,(200+197*k)/2048),.92,.6)
        if j!=-1:
            v=len(f.p)-4
            f.quad(v,v+2,v+3,v+1)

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
        weights=np.linalg.norm(np.diff(track,axis=0),axis=1)
        if corner:weights*=1-.5*np.cos(tau*ts[:-1])
        distance=np.r_[0,np.cumsum(weights)]
        count=(540 if corner else 620) if not lod else (102 if corner else 120)
        for i in range(count):
            u=(i%10+rng.uniform(.17,.83))/10
            card(u,np.interp((i//10+rng.random())*10/count*distance[-1],distance,ts),i)
        if corner:
            for i in range(80 if not lod else 18):card(-1,0,i)
        if not lod:
            for i in range(105):
                sprig(rng.random(),rng.uniform(.17,.33) if i%2 else rng.choice([.01,.99])*.5)
        if not lod:
            for j in range(6):sprig(rng.uniform(.04,.96),rng.uniform(.19,.31),True)
    name='hedge-'+key+['','-lod1','-shadow'][lod]
    assert len(m.f)+len(f.f)<=[5000,800,60][lod]
    items[name]={('body',0):m}
    if f.f:items[name]['leaves',1]=f
save(out/'hedge.glb',items,[material('wood-green'),material('leaf-crown',doubleSided=True,alphaMode='MASK',alphaCutoff=.5)],[atlas])
