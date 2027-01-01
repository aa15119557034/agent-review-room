from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'pots/source'))
from flora import *
out=Path(__file__).resolve().parents[1]
import random
swatches(10,'244938 366344 578151 922e29 bb392b ec6537')
def spray(p,r,a,c):
    for k in range(29 if lod else (88 if t>=2 else 206)):
        angle=a+2.4*k
        d=D(angle)
        delta=d*rng.uniform(.04,.86)+Y*rng.uniform(-.16,.25)
        normal=unit(delta+.51*Y)
        length=r*(.65 if lod else .54)*rng.uniform(.68,1.35)
        w=D(angle+pi/2)*length*(.49 if lod else (.132 if t<2 else .39))
        root=p+delta*r*.68
        tip=root+d*length*(1.32 if t<2 else 1)+Y*length*rng.uniform(-.14,.28) if t<2 else root+d*length+Y*length*rng.uniform(-.26,.52)
        q=(root+tip)*.5+Y*length*.13
        col=c+min(2,max(0,int(1+delta[1]*4+rng.random())))
        pts=[root,q+w,tip,q-w]
        if maple and not lod:pts=[root,q+w,tip*.68+root*.32+w*.33,tip,tip*.68+root*.32-w*.33,q-w]
        f.face(pts,[uv(col)]*len(pts),.93,[.16]+[1]*(len(pts)-1))
        f.n[-len(pts):]=[normal]*len(pts)
for t,tag in enumerate(['garden-pine-a','garden-pine-b','maple-a','nandina-a']):
 for lod in [0,1]:
    rng=random.Random(732+t)
    maple=t==2
    m,f=Mesh(),Mesh()
    if t==3:
        for j in range(5):
            p=D(2.4*j)*.092
            q=p*2+Y*(.79+.115*j)
            pipe(m,[p,q],[.012,.006],0,6 if lod else 10)
            for i in range(7):
                a=i*2.4+j
                b=p+(q-p)*(.38+.1*i)
                v=b+D(a)*.17+Y*.055
                pipe(m,[b,v],[.006,.002],7,4)
                spray(v,.106,a,13 if i>4 else 6)
            for h in range(3 if lod else 8):
                b=q+D(h*2.4)*.022+Y*h*.004
                pipe(m,[q,b],.002,1,4)
                lathe(m,b[0],b[2],[(b[1]-.015,.007),(b[1],.018),(b[1]+.015,.007)],14,5 if lod else 8)
    else:
        trunk=[V((.102*sin(j*1.52+t)+j*(t-.55)*.027)*min(j,1),j*.147,.061*sin(j*.93)) for j in range(9)]
        radii=np.array([.106,.082,.07,.063,.055,.047,.033,.02,.01])*(.65 if maple else .89)
        curve=[]
        for j in range(8):
            a,b,c,d=trunk[max(j-1,0)],trunk[j],trunk[j+1],trunk[min(8,j+2)]
            for u in [0,.25,.5,.75]:
                curve.append(b+.5*u*(c-a+u*(2*a-5*b+4*c-d+u*(3*b-a-3*c+d))))
        pipe(m,curve+[trunk[-1]],np.interp(np.arange(33)/4,np.arange(9),radii),0,8 if lod else 18)
        for j in range(6):
            a=j*2.4
            pipe(m,[trunk[1],D(a)*.093+Y*.036,D(a)*.191+Y*.005],[.036,.026,.004],0,6)
        for j in range(10):
            a=2.4*j+t
            p=trunk[3+j//2] if j!=9 else trunk[8]
            length=(.51 if maple else .39)*(1-j*.061)
            q=p+D(a)*length+Y*(.136 if j!=9 else .057)
            u=p+D(a+.21)*length*.55+Y*.046
            pipe(m,[p,u,q],[.032,.021,.009],0,6 if lod else 11)
            for k in range(5):
                b=a+k*2.4
                tip=q+D(b)*(.15 if maple else .108)*sin(k*1.18)+Y*(.036+.031*cos(b))
                pipe(m,[q,tip],[.012,.003],0,4 if lod else 7)
                spray(tip,.158 if maple else .138,b,13 if maple else 10)
    scale=[4.6,3.4,3.9,1.26][t]/max(p[1] for p in f.p)
    for mesh in [m,f]:mesh.p=[p*scale for p in mesh.p]
    for mesh in [m,f]:
        for v in mesh.p:v[1]=max(0,v[1])
    plant(tag+('-lod1' if lod else ''),m,f)
save(out/'garden-trees.glb',items,[material('bark'),material('leaf-crown',doubleSided=True)],[atlas])
