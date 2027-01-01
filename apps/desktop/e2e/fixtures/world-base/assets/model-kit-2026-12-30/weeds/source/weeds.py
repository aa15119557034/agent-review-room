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
        p=V((j-3)*.067 if t==0 else (j-(2 if t==1 else 4))*.045,0,.02+rng.random()*.052)
        h=[.13,.31,.21][t]*rng.uniform(.66,1.2)
        pipe(m,[p,p+Y*h*.82],[.004,.001],7,5)
        for k in range(9):
            grass(p,2.4*k+j,h*rng.uniform(.38,1),[.007,.014,.009][t],rng.uniform(.032,.107),6+k%4)
    if t==1:
        for j in range(4):
            p=V(.068*(j-1.5),0,.035)
            q=p+V(.04*cos(j),.278+.052*sin(j),.024)
            pipe(m,[p,q],[.003,.0015],8,5)
            for i in range(11):
                leaf(f,q+(p-q)*i*.022,j*2.4+i*2.4,.011,.003,.021,9,.11)
    plant('weed-crack-'+'abc'[t],m,f)
m,f=Mesh(),Mesh()
for j in range(8):
    x=(j-3.5)*.117
    h=[.44,.79,.59,.73,.87,.55,.39,.7][j]
    path=[V(x+.046*sin(k*.79+j)+.033*sin(j*4)*k/9,h*k/9,.013) for k in range(10)]
    pipe(m,path,[.006-.00048*k for k in range(10)],7,4)
    for k,p in enumerate(path[1:]):
        u=(-1)**k*.021
        q=p+V(u,-.092,.027)
        pts=[p,p+V(-.033,.01,.014),p+V(-.047,-.033,.027),q,p+V(.047,-.032,.029),p+V(.03,.011,.017)]
        for i in range(6):
            f.face([p+V(0,-.024,.036),pts[i-1],pts[i]],[uv(6+(k+j)%4)]*3,.96,[.45,.75,1])
    for k in [2,4,6,7,8]:
        p=path[k]
        v=p+V(.062*(-1)**k,.02,.022)
        pts=[p,v+V(-.042,.016,.007),v+V(-.046,-.021,.016),v+V(.019,-.077,.031),v+V(.048,-.021,.017),v+V(.04,.018,.009)]
        for i in range(6):f.face([v+V(0,-.013,.034),pts[i-1],pts[i]],[uv(7+k%3)]*3,.92,[.32,.12,.95])
lo,hi=np.min(np.array(f.p)[:,0]),np.max(np.array(f.p)[:,0])
for mesh in [m,f]:
    mesh.p=[V((v[0]-lo)/(hi-lo)-.5,max(0,v[1]),v[2]-.006) for v in mesh.p]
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
