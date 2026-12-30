from pathlib import Path
import sys,json,struct
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'crossing/source'))
from rails import *
out=Path(__file__).resolve().parents[1]

swatches(0,'b9c6c9 7f9692 4c6463 6d8985 c6d3d6 b3b6ab 666e6b a8aeaa c9cfca 253b40 327578 d09754 d5dfdc 91aeb4 ffe7ba 923f30')
def box(x,y,z,w,h,d,c,b=.004):
    beam(m,V(x,y,z),(w,h,d),c,b)
def rail(span,y,z,step):
    n=int(np.ceil(span/step))
    for i in range(n+1):
        x=(i/n-.5)*span
        w=.046 if i%5==0 or i==n else .026
        box(x,y+.51,z,w,1.02,w,3)
    box(0,y+1.02,z,span+.05,.052,.055,2)
    box(0,y+.09,z,span+.04,.032,.032,3)
m=Mesh()
box(0,.08,.73,3.88,.16,1.52,0)
box(0,.167,.73,3.79,.014,1.39,5)
box(0,.075,1.485,3.88,.055,.035,1)
rail(3.77,.16,1.42,.20)
for side in [-1,1]:
    x=side*1.895
    box(x,1.26,.73,.13,2.2,1.46,0)
    box(x,2.38,.73,.17,.035,1.49,1)
    for t in [-1,1]:
        box(x,1.26,.73+t*.655,.14,2.2,.057,1)
    for y in [.24,2.26]:
        box(x,y,.73,.138,.047,1.32,7)
box(1.77,.181,1.27,.11,.018,.11,6)
for i in range(5):box(1.77+(i-2)*.018,.192,1.27,.01,.005,.083,9,0)
for i in range(9):box((i-4)*.4,.174,.73,.007,.002,1.39,7,0)
for x in [-1.69,1.69]:
    for y in [.21,2.08]:box(x,y,.037,.27,.036,.078,2)
    box(x,1.145,.11,.054,1.94,.08,1)
    for y in [.21,2.08]:box(x,y,.11,.28,.04,.088,1)
    for sign in [-1,1]:box(x+sign*.064,1.14,.11,.036,1.84,.046,3)
pack('balcony',m)
m=Mesh()
box(0,.07,.525,3.34,.14,1.05,0)
rail(3.26,.14,1.01,.18)
box(0,.057,1.045,3.34,.046,.014,1,0)
for x in [-1.63,1.63]:box(x,.166,1.01,.072,.052,.076,2)
pack('corridor',m)
m=Mesh()
box(0,.07,.525,5.32,.14,1.05,0,0)
for i in range(10):box((i-4.5)*.532,.141,.525,.007,.003,1.05,7,0)
box(0,.057,1.045,5.32,.046,.014,1,0)
pack('landing',m)
for tag,w,h in [('sliding-window',2.18,2.08),('stair-window',1.24,1.36)]:
    m,g=Mesh(),Mesh()
    box(0,-.027,-.035,w+.18,.045,.40,7)
    box(0,-.056,.155,w+.18,.035,.025,1)
    box(0,h+.025,-.035,w+.22,.035,.27,7)
    for s in [-1,1]:
        box(s*(w/2-.029),h/2,-.195,.058,h,.1,2)
        box(0,h/2+s*(h/2-.032),-.195,w-.11,.064,.10,2)
        z=-.195+s*.023
        x=s*(w/4-.028)
        a=w/2-.019
        for t in [-1,1]:
            box(x+t*(a/2-.024),h/2,z,.048,h-.12,.041,1)
            box(x,h/2+t*(h/2-.092),z,a-.096,.06,.041,1)
        beam(g,V(x,h/2,z),(a-.086,h-.23,.012),13,0)
        box(x,h*.39,z,a-.09,.052,.046,2)
        box(s*.12,h*.49,z+.032,.025,.158,.029,2)
        for dy in [-.07,.07]:box(s*.12,h*.49+dy,z+.021,.032,.02,.041,1)
    for t in [-1,1]:box(0,.008,-.195+t*.023,w-.12,.019,.015,7)
    pack(tag,m,g)
m=Mesh()
for s in [-1,1]:
    x=.31*s
    box(x,.05,.16,.10,.10,.30,6)
    box(x,-.108,.02,.08,.416,.04,1)
    pipe(m,[V(x,-.26,.04),V(x,.014,.288)],.024,1,16)
box(0,.018,.16,.72,.036,.3,1)
box(.52,.27,.05,.06,.58,.07,1)
for x in [-.31,.31]:
    for y in [-.28,.054]:pipe(m,[V(x,y,.038),V(x,y,.055)],.018,6,12)
    for z in [.059,.26]:box(x,.105,z,.11,.014,.065,9)
pack('ac-shelf',m)
m=Mesh()
pipe(m,[Y*.14,Y*11.64],.038,1,32)
for i in range(4):
    y=i*2.85+.57
    lathe(m,0,0,[(y,.039),(y+.008,.048),(y+.089,.048),(y+.101,.039)],2,24)
    box(0,y+.045,-.065,.046,.049,.066,1)
    box(0,y+.03,-.02,.12,.04,.12,6)
    pipe(m,[V(0,y-.36,0),V(0,y-.43,.915)],.025,1,16)
pack('downpipe',m)
m=Mesh()
for i in [-1,1]:
    for j in [-1,1]:box(i*.55,.42,j*.55,.08,.50,.08,1)
    box(i*.55,.631,0,.119,.078,1.26,2)
start=len(m.p)
lathe(m,0,0,[(.67,.82),(.69,.85),(2.07,.85),(2.15,.75)],8,80)
for y in [.72,2.04]:lathe(m,0,0,[(y-.0275,.875),(y+.0275,.875)],1,80)
lathe(m,0,0,[(2.12,.11),(2.36,.11)],1,32)
# Smooth around each ring, retaining sharp profile changes and planar caps.
for idx in range(start,len(m.p)):
    p,n=m.p[idx],m.n[idx]
    if abs(n[1])<.9999:
        radial=V(p[0],0,p[2])
        m.n[idx]=radial*(np.sqrt(1-n[1]**2)/np.linalg.norm(radial))+Y*n[1]
pipe(m,[V(.90,.18,0),V(.90,1.94,0),V(.90,1.98,0),V(.885,2.0,0),V(.82,2.0,0)],.045,1,24)
for y in [1.22,1.76]:arc(m,Y*y,.85,.013,7,'xz',count=64,k=6)
for s in [-1,1]:
    beam(m,V(0,.42,.55*s),(1.15,.049,.035),1,.004,s*.356)
pack('roof-tank',m)
m=Mesh()
box(0,.4,0,4,.46,.15,0,0)
box(0,.65,0,4,.045,.21,1,0)
for x in [-1.5,-.5,.5,1.5]:box(x,.93,0,.046,.56,.046,2)
box(0,1.21,0,4,.055,.055,2,0)
for i in range(20):
    if i%5!=2:box((i-9.5)*.2,.924,0,.027,.545,.027,3)
box(0,.752,0,4,.036,.036,2,0)
pack('roof-rail',m)
m,e=Mesh(),Mesh()
box(0,2.60,.525,6.25,.11,1.05,2)
box(0,2.55,1.015,6.25,.46,.07,10)
box(0,2.315,1.015,6.25,.035,.085,11)
box(0,2.802,1.015,6.25,.046,.095,2)
for x in [-2.88,2.88]:
    pipe(m,[V(x,2.12,.04),V(x,2.52,.88)],.029,1,16)
for i in range(12):panel(m,V(.4+(i-5.5)*.44,2.55,1.064),V(.44,0,0),Y*.44,i)
for x in [-1.8,0,1.8]:
    box(x,2.531,.56,.86,.036,.16,1)
    beam(e,V(x,2.502,.56),(.81,.024,.12),14)
pack('entrance-canopy',m,Mesh(),e)
m=Mesh()
for i in range(3):
    x=(i-1)*.42
    box(x,.15,0,.38,.3,.18,2)
    rounded(m,V(x,.146,.093),(.368,.278,.02),.014,7)
    box(x,.22,.107,.297,.032,.014,9)
    box(x,.242,.116,.312,.017,.029,1)
    panel(m,V(x-.097,.113,.105),V(.084,0,0),Y*.084,12+i)
    pipe(m,[V(x+.123,.106,.10),V(x+.123,.106,.123)],.021,2,20)
box(0,-.475,-.05,1.38,.95,.20,0,0)
box(0,-.91,-.05,1.38,.08,.22,1)
for i in range(6):box((i-2.5)*.21,-.451,.051,.009,.876,.004,7,0)
pack('mailboxes',m)
save(out/'flats.glb',items,[material('facade'),transparent('window-glass',.38),material('lamp',emissiveFactor=[1,.74,.46])],[atlas])
