from pathlib import Path
import sys,json,struct
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'crossing/source'))
from rails import *
out=Path(__file__).resolve().parents[1]
swatches(0,'344659 466c88 6faaa0 e0e3dd a9afb1 727f86 a86a48 d09662 e7b34e e29299 dce8f1 559367 92b855 3c7854 ca5762 b3d5de')
m=Mesh()
lathe(m,0,0,[(0,.228),(.051,.246),(.652,.278),(.682,.27),(.69,.283),(.734,.286),(.758,.236)],[0,2,0,1,1,2],40)
for y in [.117,.59,.711]:arc(m,Y*y,.246+.047*y,.014,1,'xz',count=40)
pipe(m,[V(-.066,.75,0),V(-.066,.814,0),V(.066,.814,0),V(.066,.75,0)],.014,0,12)
pack('water-tub',m)
m=Mesh()
lathe(m,0,0,[(0,.114),(.03,.12),(.45,.12),(.45,.109),(.035,.109)],5,32)
for j,c in enumerate([1,14,10]):
    x=(j-1)*.221
    pipe(m,[V(x*u,.102+.752*u,.18*x) for u in [0,.42,.65,.72,1]],[.011,.027,.036,.035,.052],c,16)
    pipe(m,[V(x,.85,.18*x),V(x,.938,.18*x)],.008,4,12)
    arc(m,V(x,.938,.18*x+.036),.036,.011,6,'yz',-pi/2,pi/2,18)
pack('umbrella-pot',m)
m=Mesh()
beam(m,V(-.592,.762,0),(.346,.046,.252),0,.022)
beam(m,V(-.59,.826,0),(.352,.093,.326),1,.045)
beam(m,V(-.764,1.044,0),(.072,.49,.331),0,.027)
beam(m,V(-.723,1.034,0),(.044,.353,.28),2,.02)
for i in [-1,1]:
    z=.158*i
    pipe(m,[V(-.757,1.23,z),V(-.679,1.037,z),V(-.443,.939,z),V(-.424,.845,z)],.031,0,14)
    pipe(m,[V(-.454,.822,z),V(-.418,.649,z*1.18),V(-.423,.539,z*1.18)],.028,1,12)
    beam(m,V(-.41,.541,.185*i),(.164,.038,.095),0,.014)
    pipe(m,[V(-.702,1.155,.084*i),V(-.609,.919,.061*i),V(-.481,.869,0)],.015,8)
for i in [-1,1]:
    beam(m,V(-.594,.757,.076*i),(.267,.055,.027),5)
    for x in [-.682,-.474]:lathe(m,x,.076*i,[(.713,.009),(.779,.009)],4,10)
rounded(m,V(-.602,.917,0),(.066,.044,.098),.014,0)
pack('child-seat',m)
m,g=Mesh(),Mesh()
for i in [-1,1]:
    pts=[V(x,y,.186*i) for x,y in [(-.806,.806),(-.814,1.343),(-.764,1.421),(-.605,1.465),(-.436,1.417),(-.366,1.303),(-.376,.813)]]
    pipe(m,pts,.014,1,14)
    g.face(pts[::(-i)],[uv(15)]*len(pts))
    if i<0:left=pts
    else:
        for j in range(6):
            dst=g if j>=4 else m
            dst.face([left[j],pts[j],pts[j+1],left[j+1]],[uv(15 if dst==g else 1)]*4)
    beam(m,V(-.577,.821,i*.186),(.491,.098,.028),1,.012)
pack('rain-cover',m,g)

m=Mesh()
beam(m,V(0,.01,.24),(.9,.06,.48),24,.009)
for x in [-.21,.21]:
    lathe(m,x,.22,[(.04,.144),(.084,.144),(.098,.158),(.14,.17),(1.12,.17),(1.162,.154),(1.201,.113),(1.217,.042)],3,36)
    lathe(m,x,.22,[(1.206,.09),(1.31,.09),(1.31,.079),(1.209,.079)],5,32)
    lathe(m,x,.22,[(1.213,.026),(1.317,.026)],8,14)
    pipe(m,[V(x,1.315,.22),V(x,1.382,.19),V(x*.57,1.373,.108),V(0,1.344,.06)],.014,0,12)
    for y in [.159,1.092]:arc(m,V(x,y,.22),.17,.006,4,'xz',count=32)
beam(m,V(0,.9,.4),(.9,.023,.02),5)
beam(m,V(0,1.35,.05),(.2,.14,.08),5,.017)
for x in [-.21,.21]:
    arc(m,V(x,1.321,.22),.047,.008,14,'xz',count=24,k=4)
    for a in range(3):
        v=V(.047*cos(a*tau/3),0,.047*sin(a*tau/3))
        pipe(m,[V(x,1.321,.22),V(x,1.321,.22)+v],.005,14,8)
    arc(m,V(x,.9,.22),.173,.009,5,'xz',count=32,k=4)
pack('propane',m)
m=Mesh()
rounded(m,V(0,0,.11),(.46,.6,.22),.023,3)
for j in range(5):beam(m,V(0,.097+j*.022,.224),(.304,.012,.027),5)
for j in range(3):
    x=.12*(j-1)
    pipe(m,[V(x,-.8,.08),V(x,-.3,.08)],.017,8 if not j else 4,18)
    lathe(m,x,.08,[(-.422,.027),(-.378,.027)],5,6)
panel(m,V(.065,-.138,.221),V(.216,0,0),Y*.128,0)
pack('heater',m)
m=Mesh()
lathe(m,0,0,[(-.055,.028),(-.052,.102),(-.022,.193),(.006,.23),(.024,.23),(.022,.205),(-.006,.17),(-.029,.059)],3,40)
rotated(m,0,0,.671)
m.p=list(np.array(m.p)+V(0,.12,.08))
beam(m,V(0,-.05,0),(.04,.3,.04),5)
pipe(m,[V(0,.024,0),V(0,-.058,.36)],.019,4,12)
rounded(m,V(0,-.05,.36),(.06,.06,.08),.013,3)
pack('dish',m)

def cloth(m,x,w,h,c,phase,shirt):
    # Closed perimeter at each vertical sample, with a stitched hem.
    for j in range(11):
        t=j/10
        row=[]
        wind=[]
        for side in [1,-1]:
            for u in np.linspace(-1,1,16)[::side]:
                span=1 if not shirt else (.69+.31*max(0,1-abs(t-.18)*6))
                y=-t*h+.012*t*t*sin(5*u+phase)
                if shirt:y-=.072+.041*max(0,1-t*8)*abs(u)
                row.append(V(x+u*w*.5*span+.025*t*t,y,side*.009+.028*t*sin(10*u+phase)+.103*t*t))
                wind.append(t**1.3)
        if j:
            for k in range(len(row)):
                m.face([old[k-1],row[k-1],row[k],old[k]],[uv(c if j!=10 else 10)]*4,1,[last[k-1],wind[k-1],wind[k],last[k]])
        old,last=row,wind
        if j in (0,10):
            for k in range(15):
                face=[row[k],row[k+1],row[30-k],row[31-k]]
                m.face(face if not j else face[::-1],[uv(c)]*4,1,[t]*4)
for j,mix in enumerate([[(.52,.72,3),(.5,.52,9),(.36,.62,10)],[(.36,.62,2),(.5,.52,10),(.42,.56,1),(.36,.62,9)],[(1.25,1.2,10),(.36,.62,8)]]):
    m,f=Mesh(),Mesh()
    pipe(m,[V(-1.1,0,0),V(1.1,0,0)],.018,4,24)
    start=-(sum(w for w,h,c in mix)+.071*(len(mix)-1))/2
    for k,(w,h,c) in enumerate(mix):
        x=start+w/2
        shirt=w in (.52,.5)
        if shirt:
            first=len(f.p)
            for side in [-1,1]:
                beam(f,V(x+side*w*.409,-.197,.003),(.103,.168,.034),c,.009,side*.55)
                beam(f,V(x+side*.029,-.096,.012),(.033,.067,.021),10,.006,-side*.67)
            for idx in range(first,len(f.p)):
                f.wind[idx]=((max(0,-f.p[idx][1]-.072)/h)**1.3,0)
            pipe(m,[V(x-.179,-.104,0),V(x,0,0),V(x+.179,-.104,0)],.007,5,10)
        else:
            for i in [-1,1]:beam(m,V(x+w*.381*i,0,0),(.026,.082,.052),1)
        cloth(f,x,w,h,c,j+k,shirt)
        start+=w+.071
    pack('laundry-'+'abc'[j],m,Mesh(),f)
m,f=Mesh(),Mesh()
for z,y,h in [(.08,-.335,.75),(-.08,-.18,.4)]:
    rounded(f,V(0,y,z),(1,h,.09),.042,9)
pipe(f,[V(-.5,.04,0),V(.5,.04,0)],.075,10,32)
for x in [-.3,.3]:
    arc(m,V(x,.031,0),.135,.022,1,'yz',-pi/2,pi/2)
    for i in [-1,1]:beam(m,V(x,-.031,.132*i),(.05,.139,.024),1)
f.wind=[(max(0,-p[1]/.71),0) for p in f.p]
pack('futon',m,Mesh(),f)
m=Mesh()
for x in [-.55,.55]:beam(m,V(x,.4,0),(.06,.8,.4),6)
for y in [.42,.8]:beam(m,V(0,y,0),(1.2,.04,.42),7)
for j in range(4):
    x=-.42+.28*j
    y=.82 if j%2 else .44
    beam(m,V(x,y+.03,0),(.2,.06,.14),1 if j%2 else 6,.015)
    pipe(m,[V(x,y+.05,0),V(x+.038,y+.142,0),V(x-.02,y+.231,0)],[.021,.014,.007],6)
    for k in range(5):
        a=k*2.411
        p=V(x+.061*cos(a),y+.151+.019*k,.057*sin(a))
        pipe(m,[V(x+.017,y+.144,0),p],.007,6)
        oval(m,p,V(.067,.031,.063),11+k%2,9,5)
pack('plant-shelf',m)
m=Mesh()
for i in [-1,1]:
    for z in [-.164,.164]:beam(m,V(.588*i,.207,z),(.079,.414,.079),6)
    beam(m,V(.588*i,.401,0),(.093,.06,.46),6)
for j in range(4):
    beam(m,V(0,.45,(j-1.5)*.121),(1.44,.041,.114),7,.012)
    for i in [-1,1]:lathe(m,.588*i,(j-1.5)*.121,[(.468,.008),(.474,.008)],5)
pack('bench',m)
m=Mesh()
lathe(m,0,0,[(0,.088),(.012,.1),(.186,.1),(.2,.091),(.2,.071),(.035,.074)],2,36)
pipe(m,[V(.08,.08,0),V(.266,.231,0),V(.291,.25,0)],[.021,.014,.033],2,20)
arc(m,V(0,.18,0),.113,.014,2,start=0,end=pi)
arc(m,V(-.088,.117,0),.072,.012,2,start=pi/2,end=1.5*pi)
pack('watering-can',m)
m=Mesh()
beam(m,V(0,.4,0),(.14,.8,.14),24,.015)
pipe(m,[V(0,.7,.061),V(0,.7,.144),V(0,.69,.17),V(0,.654,.17)],.018,4,20)
lathe(m,0,.113,[(.71,.013),(.762,.013)],5,16)
beam(m,V(0,.761,.113),(.102,.016,.02),4)
beam(m,V(0,.02,.2),(.3,.05,.3),5)
for i in range(6):beam(m,V(.036*(i-2.5),.047,.21),(.019,.006,.213),4)
pack('faucet',m)
m=Mesh()
for i in [-1,1]:
    x=i*.125
    pipe(m,[V(x,.128,0),V(x,.948,0)],.018,7,14)
    if i<0:
        beam(m,V(x,.135,0),(.216,.034,.041),5)
        for j in range(6):pipe(m,[V(x+(j-2.5)*.035,.13,0),V(x+(j-2.5)*.035,0,.024)],.007,5)
    else:
        rounded(m,V(x,.105,0),(.174,.211,.029),.064,4)
        pipe(m,[V(x-.058,.99,0),V(x,.91,0),V(x+.058,.99,0),V(x-.058,.99,0)],.014,5)
pack('garden-tools',m)
save(out/'yard-bits.glb',items,[material('yard'),transparent('clear-hood',.31),material('cloth')],[atlas])
