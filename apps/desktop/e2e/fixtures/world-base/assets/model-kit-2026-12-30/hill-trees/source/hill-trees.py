from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'pots/source'))
from flora import *
out=Path(__file__).resolve().parents[1]
import random
swatches(6,'243e33 314f3c 43604a 596f4a 2e4b43 3b5a4e 4b6958 637955')
def crown(p,r,h,c,n):
    rings=[]
    for y,w in [(0,.28),(.16,1),(.54,.59),(1,.09)]:
        row=[]
        for j in range(n):
            a=j*tau/n
            offset=D(a)*w*r*rng.uniform(.65,1.31)
            q=p+offset+Y*h*(y+rng.uniform(-.14,.14)*w)+V(.13*y*r,0,0)
            if y==.16:q[1]-=h*(.044 if j%2 else -.026)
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
    h=[9.02,8.27,10.34][t]*s
    r=[2,2.19,1.7][t]*s
    pipe(m,[p,p+Y*h*.83],[.18*s,.065*s],0,6)
    for j in range(6 if low else 8):
        u=j/(5 if low else 7)
        crown(p+D(j*2.4+t)*r*.113*(1-u*.81)+Y*h*(.11+.64*u),r*(1-.74*u),h*(.37-.12*u),10 if t!=1 else 6,6 if low else 9)
for i,name in enumerate(['conifer-a','conifer-b','conifer-c','clump-a']):
    rng=random.Random(942+i)
    m,f=Mesh(),Mesh()
    if name!='clump-a':tree(V(0,0,0),i,1,False)
    else:
        for j in range(12):
            tree(V((j%4-1.5)*3+rng.random(),0,(j//4-1)*2.58+rng.random()),[0,2,1,0,1,0,2,1,2,0,1,2][j],rng.uniform(.55,1.10),True)
    if name!='clump-a':
        points=np.array(m.p+f.p)
        dims=np.ptp(points,axis=0)
        size=np.array([[4.09,9.02,3.378],[4.31,8.27,3.66],[3.68,10.34,3.45]][i])
        for mesh in [m,f]:
            mesh.p=[p*size/dims for p in mesh.p]
            mesh.n=[unit(v*dims/size) for v in mesh.n]
    plant(name,m,f)
save(out/'hill-trees.glb',items,[material('trunk'),material('canopy')],[atlas])
