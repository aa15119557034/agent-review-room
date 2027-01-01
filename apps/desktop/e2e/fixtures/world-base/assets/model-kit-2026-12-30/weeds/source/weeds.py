from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'pots/source'))
from flora import *
out=Path(__file__).resolve().parents[1]
import random
rng=random.Random(305)
swatches(14,'fdc244 f0a733 facfda edafc5 fde9ea fff296')
def grass(p,a,h,w,l,c):
    rows=[]
    for u in [0,.26,.55,.84,1]:
        q=p+D(a)*l*u*u+Y*h*(u+.18*sin(pi*u))
        width=w*(.05+sin(pi*(.09+.91*u))**.63)
        row=[q+D(a+pi/2)*v*width+D(a)*abs(v)*width*.31 for v in [-1,0,1]]
        if rows:
            for k in [0,1]:
                f.face([rows[-1][k],row[k],row[k+1],rows[-1][k+1]],[uv(c)]*4,.74+.24*u,[u-.16,u,u,u-.16])
        rows.append(row)
for t in range(3):
    m,f=Mesh(),Mesh()
    for j in range([7,5,9][t]):
        p=V([-.23,-.197,-.137,-.015,.012,.169,.222][j] if t==0 else (j-(2 if t==1 else 4))*.045,0,.02+rng.random()*.052)
        h=[.13,.31,.21][t]*rng.uniform(.66,1.2)
        if t==0:h*=[.6,.94,1.1,.77,1.34,.64,.89][j]
        pipe(m,[p,p+Y*h*.82],[.004,.001],7,5)
        for k in range(9):
            grass(p,2.4*k+j,h*rng.uniform(.38,1),[.004,.014,.009][t],rng.uniform(.032,.107)*(.61 if t==0 else 1),6+k%4)
    if t==1:
        for j in range(4):
            p=V(.068*(j-1.5),0,.035)
            q=p+V(.04*cos(j),.278+.052*sin(j),.024)
            pipe(m,[p,q],[.003,.0015],8,5)
            for i in range(11):
                leaf(f,q+(p-q)*i*.022,j*2.4+i*2.4,.011,.003,.021,9,.11)
    plant('weed-crack-'+'abc'[t],m,f)
m,f=Mesh(),Mesh()
swatches(20,'416749 507752 709363')
def ivy(p,size,a,c):
    right=V(cos(a),sin(a),0)
    down=unit(V(sin(a),-cos(a),.48))
    up=unit(np.cross(down,right))
    # Five tapering lobes, petiole notch and a softly convex face.
    outline=[(0,0),(-.19,-.081),(-.337,-.033),(-.37,.104),(-.32,.21),(-.48,.455),(-.21,.412),(0,1),(.19,.439),(.468,.48),(.327,.22),(.366,.112),(.325,-.026),(.17,-.069)]
    base=f.point(p+down*size*.315+up*.004,up,uv(c),.96,.35)
    for x,y in outline:
        v=p+size*(right*x*(1.04+.14*cos(a*3))+down*y+up*(.06-.29*x*x-.13*(y-.3)**2))
        f.point(v,unit(up+right*.58*x+down*.32*(y-.3)),uv(c),.94,min(1,max(0,y)))
    for i in range(14):f.f.append((base,base+i+1,base+1+(i+1)%14))
local=random.Random(114)
for j in range(8):
    x=(j-3.5)*.117
    h=[.42,.78,.56,.73,.87,.55,.39,.68][j]
    path=[V(x+.043*sin(k*.83+j)+.034*sin(j*4)*k/10,h*k/10,.012+.004*sin(j+k)) for k in range(11)]
    pipe(m,path,[.005-.00037*k for k in range(11)],20,4)
    def runner(a,b,w):
        d=unit(b-a)
        side=V(-d[1],d[0],0)*w
        f.face([a-side,b-side*.63,b+side*.63,a+side],[uv(20)]*4)
    def shoot(p,k,top=False):
        sign=(-1)**(k+j)
        if abs(p[0])>.41:sign=-np.sign(p[0])
        phi=local.uniform(-.95,.94)
        q=p+V(sign*cos(phi),sin(phi),.19)*local.uniform(.021,.048)
        q[1]=max(.064,q[1])
        runner(p,q,.00145)
        size=.065*local.uniform(.60 if top else .85,.87 if top else 1.20)
        ivy(q,size,sign*local.uniform(.15,1.18),22 if top else 20+(k+j)%2)
    for k in range(14):
        t=1.25+8.57*k/13
        b=int(t)
        shoot(path[b]+(path[b+1]-path[b])*(t-b),k,k>=12)
    for l in range(4):
        p=path[min(8,max(1,round((.091+.106*l)*10/h)))]
        sign=(-1)**(l+j)
        if j in (0,7):sign=1 if not j else -1
        for k in range(3):
            q=p+V(sign*.038,.016*sin(k*2+j+l),.003)
            if abs(q[0])>.435:q[0]=p[0]-sign*.038
            runner(p,q,.0027)
            shoot((p+q)/2,k*2)
            shoot(q,k*2+1)
            p=q
    if j in (0,2,5,7):
        side=1 if j>=4 else -1
        p=path[-1]
        pipe(m,[p,p+V(.022*side,.039,.003),p+V(.068*side,.062,0),p+V(.083*side,.054,.001)],[.0025,.002,.0015,.0008],21,4)
lo,hi=np.min(np.array(f.p+m.p)[:,0]),np.max(np.array(f.p+m.p)[:,0])
for mesh in [m,f]:
    mesh.p=[V((v[0]-lo)/(hi-lo)-.5,max(0,v[1]),v[2]-.002) for v in mesh.p]
    mesh.n=[unit(v*V(hi-lo,1,1)) for v in mesh.n]
plant('ivy-wall-a',m,f)
m,f=Mesh(),Mesh()
for j in range(18):grass(Y*0,j*2.4,.045+.022*sin(j),.014,.105,6+j%4)
for j in range(3):
    p=D(j*2.4)*.05+Y*(.18+.021*j)
    pipe(m,[Y*0,p*.6+D(j)*.015,p],[.004,.003,.002],7,8)
    lathe(m,p[0],p[2],[(p[1]-.01,.004),(p[1],.015),(p[1]+.008,.01)],15,12)
    for k in range(33):leaf(f,p,k*2.4,.026-.0004*k,.004,.009+k*.00032,19 if k%4 else 14,-.13)
plant('dandelion-a',m,f)
m,f=Mesh(),Mesh()
for i in range(245):
    p=D(i*2.4)*rng.random()**.52*V(.273,0,.125)+Y*rng.uniform(.0004,.0028)
    a=rng.random()*tau
    w=D(a+pi/2)*.009
    d=D(a)*rng.uniform(.017,.031)
    ring=[p,p+d*.58+w,p+d+w*.4,p+d*.86,p+d-w*.4,p+d*.58-w]
    for j in range(6):f.face([p+d*.49+Y*.002,ring[j-1],ring[j]],[uv(16+i%3)]*3)
items['fallen-petals-a']={('leaves',1):f}
save(out/'weeds.glb',items,[material('stalk'),material('leaf-crown',doubleSided=True)],[atlas])
