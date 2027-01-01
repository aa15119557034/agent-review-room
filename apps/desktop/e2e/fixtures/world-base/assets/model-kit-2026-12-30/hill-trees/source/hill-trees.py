from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'pots/source'))
from flora import *
out=Path(__file__).resolve().parents[1]
import random
swatches(6,'243e33 314f3c 43604a 596f4a 2e4b43 3b5a4e 4b6958 637955')
def crown(p,r,h,c,n,cone):
    rings=[]
    for y,w in ([(0,.28),(.16,1),(.54,.59),(1,.09)] if cone else [(0,.35),(.28,.93),(.65,1),(.92,.58),(1,.22)]):
        row=[]
        for j in range(n):
            a=j*tau/n
            offset=D(a)*w*r*rng.uniform(.65,1.31)
            q=p+offset+Y*h*(y+rng.uniform(-.14,.14)*w)+V(.13*y*r,0,0)
            if cone and y==.16:q[1]-=h*(.044 if j%2 else -.026)
            row.append(q)
        if rings:
            prev=rings[-1]
            for j in range(n):
                pts=[prev[j-1],row[j-1],row[j],prev[j]]
                f.face(pts,[uv(c+min(3,int(y*2+rng.random()*1.5)))]*4,.94,[.1,y,y,.1])
                for k,v in enumerate(pts):f.n[k-4]=unit(v-p-Y*h*.25)
        rings.append(row)
    for row in [rings[0],rings[-1][::-1]]:f.face(row,[uv(c+1)]*n)
def tree(p,t,s,low):
    first=len(f.p)
    cone=t<3
    h=[9.02,8.27,10.34,6.993,7.382][t]*s
    r=[2,2.19,1.7,2.52,2.43][t]*s
    pipe(m,[p,p+Y*h*.83],[.18*s,.065*s],0,6)
    if cone:
        for j in range(6 if low else 8):
            u=j/(5 if low else 7)
            crown(p+D(j*2.4+t)*r*.113*(1-u*.81)+Y*h*(.11+.64*u),r*(1-.74*u),h*(.37-.12*u),10 if t!=1 else 6,6 if low else 9,True)
    else:
        for j in range(5 if low else 7):
            a=j*2.4+t
            u=j/(4 if low else 6)
            q=p+D(a)*r*(.63-.39*u)+Y*h*(.27+.33*u)
            pipe(m,[p+Y*h*.23,q+Y*h*.16],[.12*s,.041*s],0,4)
            crown(q,r*.61,h*.412,6,5 if low else 7,False)
    if not cone:
        center=p+Y*h*.645
        tips=f.p[first:].copy()
        # Small closed sprays on the crown shell, with tree-wide normals.
        for k in range(80):
            angle=k*2.4
            n=unit(D(angle)+Y*(sin(k*1.71)*1.35))
            anchor=sorted(tips,key=lambda v:(v-center)@n-.23*np.linalg.norm(v-center))[-1-(7*k)%23]
            base=anchor+n*.074*s
            side=D(angle+pi/2)*s*.223
            top=np.cross(n,side)
            point=anchor-n*.21*s
            ring=[base+top+n*.046*s,base+side,base-side-top*.43]
            for j in range(3):
                f.face([point,ring[j-1],ring[j]],[uv(7)]*3,.95,[1,.5,.5])
            f.face(ring[::-1],[uv(7)]*3)
        for idx in range(first,len(f.p)):
            v=f.p[idx]-center
            normal=unit(v+Y*h*.13)
            f.n[idx]=normal
            f.uv[idx]=uv(7)
            f.ao[idx]=[.77+.21*normal[1]]*3
for i,name in enumerate(['conifer-a','conifer-b','conifer-c','broadleaf-far-a','broadleaf-far-b','clump-a']):
    rng=random.Random(942+i)
    m,f=Mesh(),Mesh()
    if i<5:tree(V(0,0,0),i,1,False)
    else:
        for j in range(12):
            tree(V((j%4-1.5)*3+rng.random(),0,(j//4-1)*2.58+rng.random()),j%5,rng.uniform(.64,1.1),True)
    if i<5:
        points=np.array(m.p+f.p)
        dims=np.ptp(points,axis=0)
        size=np.array([[4.09,9.02,3.378],[4.31,8.27,3.66],[3.68,10.34,3.45],[5.194,6.993,4.161],[5.027,7.382,4.579]][i])
        for mesh in [m,f]:
            mesh.p=[p*size/dims for p in mesh.p]
            mesh.n=[unit(v*dims/size) for v in mesh.n]
    plant(name,m,f)
save(out/'hill-trees.glb',items,[material('trunk'),material('canopy')],[atlas])
