from pathlib import Path
import sys,json,struct
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
# Same two reserved rectangles as shrine.glb.
plaque(Mesh(),0,0,0,1,1,0,6)
plaque(Mesh(),0,0,0,1,1,1,12)
links=[]

def blank(m,x,y,z,w,h,c):
    u,v=(c%8)/8,(c//8)/8
    m.face([V(x+w*i/2,y+h*j/2,z) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],
        [(u+a/2048,v+b/2048) for a,b in [(8,104),(104,104),(104,8),(8,8)]])

def roof(m,w,d,peak,rise,c):
    for i in [-1,1]:
        rings=[]
        for a in np.linspace(0,1,7):
            y=peak-.034-rise*(1.24*a-.24*a*a)
            ring=[V(x,y-v,d*i*a) for x,v in [(-w,.044),(w,.044),(w,0),(-w,0)]][::i]
            if rings:join(m,rings[-1],ring,c)
            rings.append(ring)
        m.face(rings[-1],[uv(c)]*4)
        for x in np.linspace(-w+.033,w-.033,13):
            pipe(m,[V(x,max(p[1] for p in r),r[0][2]*.984) for r in rings],.011,18,6)
    beam(m,V(0,peak-.03,0),(2*w,.06,.086),18,.013)

def head(m,p,r,c,n=20):
    rings=[]
    for a in np.linspace(-1.49,1.49,11):
        row=[]
        for t in np.arange(n)*tau/n:
            d=V(cos(t)*cos(a),sin(a),sin(t)*cos(a))
            row.append(m.point(p+r*d,d,uv(c)))
        if rings:
            for j in range(n):m.quad(rings[-1][j-1],row[j-1],row[j],rings[-1][j])
        rings.append(row)
    for row in [rings[0],rings[-1][::-1]]:
        for j in range(2,n):m.f.append((row[0],row[j-1],row[j]))

s,m=Mesh(),Mesh()
beam(s,V(0,.1,0),(1.7,.2,.86),0,.028)
for i in [-1,1]:
    for j in [-1,1]:
        beam(m,V(i*.76,.925,j*.36),(.07,1.45,.07),10,.007)
        beam(m,V(i*.76,.255,j*.36),(.09,.11,.09),18)
    beam(m,V(0,1.62,.36*i),(1.64,.09,.08),10)
    beam(m,V(i*.76,1.62,0),(.06,.06,.8),10)
    for j in range(5):beam(m,V(i*.765,.6,(j-2)*.139),(.03,.8,.136),11)
    beam(m,V(.618*i,1.47,.36),(.39,.053,.061),11,.006,-i*.69)
beam(m,V(0,.9,-.386),(1.515,1.41,.012),10)
for j in range(16):
    beam(m,V((j-7.5)*.095,.9,-.365),(.094,1.4,.032),11 if j%3 else 12)
roof(m,.99,.43,2.06,.366,18)
beam(m,V(0,1.39,.395),(.14,.372,.02),10)
blank(m,0,1.39,.407,.113,.34,13)
for j,(x,k) in enumerate([(-.5,.86),(0,1),(.5,.78)]):
    a,b=Mesh(),Mesh()
    lathe(a,0,0,[(0,.13),(.043,.15),(.07,.149),(.075,.135),(.25,.12),(.364,.098),(.405,.091),(.437,.063)],0,18)
    head(a,V(0,.535,.005),.112,2)
    lathe(b,0,.005,[(.562,.116),(.581,.122),(.594,.114),(.623,.102),(.656,.069),(.666,.012)],21,20)
    lathe(b,0,0,[(.303,.138),(.316,.141),(.437,.105),(.448,.112),(.468,.109)],[9,21,9,21],20)
    head(a,V(0,.519,.114),.009,2,8)
    for i in [-1,1]:
        head(a,V(.111*i,.356,.06),.044,0,8)
        pipe(a,[V(.116*i,.361,.056),V(.109*i,.326,.079),V(.092*i,.305,.1),V(.075*i,.306,.115),V(.023*i,.353,.138)],[.043,.045,.041,.036,.024],0,10)
        pipe(a,[V(.02*i,.347,.141),V(.014*i,.401,.143)],[.024,.014],2,10)
        pipe(a,[V(.104*i,.503,.012),V(.112*i,.529,.008)],[.019,.021],2)
        pipe(a,[V(.034*i+u,.536+[1,-1,0][j]*(.006-u*u*18),.005+sqrt(.112**2-(.034*i+u)**2)) for u in np.linspace(-.018,.018,7)],.0038,5,6)
    pipe(a,[V(u,.502+(j+1)*u*u*7,.112) for u in np.linspace(-.019,.019,7)],.003,5,6)
    for target,part in [(s,a),(m,b)]:
        offset=len(target.p)
        target.p.extend(np.array(part.p)*k+V(x,.2,-.04))
        for field in ['n','uv','ao','wind']:getattr(target,field).extend(getattr(part,field))
        target.f.extend(np.array(part.f)+offset)
for x in [-.25,.27]:
    lathe(m,x,.28,[(.2,.035),(.245,.043),(.29,.026),(.309,.035)],16)
    for j in [-1,0,1]:
        p=V(x+.042*j,.368-.023*abs(j),.283)
        pipe(m,[V(x,.295,.28),p],.004,4,5)
        for a in np.arange(5)*tau/5:
            pipe(m,[p,p+V(.023*cos(a),.023*sin(a),.009)],[.007,.012],[21,15,14][j+1],5)
lathe(s,0,.3,[(.2,.053),(.224,.077),(.252,.083),(.256,.066),(.235,.059)],3,18)
for i in [-1,1]:pipe(m,[V(.019*i,.24,.31),V(.03*i,.324,.31)],.002,10,5)
for j,x in enumerate([-.7,.7,.342]):
    z=.3 if j<2 else .392
    lathe(m,x,z,[(.2,.02),(.36,.02),(.361,.004),(.66,.004)],19,8)
    links.append(('jizo-shelter',None,'pinwheel-'+str(j+1),[x,.66,z+.012]))
pack('jizo-shelter',s,m)

s,m=Mesh(),Mesh()
for i in [-1,1]:
    beam(s,V(.74*i,.05,0),(.2,.1,.2),1,.019)
    beam(m,V(.74*i,1.01,0),(.08,1.82,.08),10)
roof(m,.92,.32,2.1,.126,11)
beam(m,V(0,1.9,0),(1.56,.08,.06),10)
beam(m,V(0,1.76,.03),(.54,.14,.02),11)
for i in [-1,1]:
    beam(m,V(.198*i,1.845,.012),(.022,.103,.025),10)
    beam(m,V(.627*i,1.814,0),(.266,.047,.044),10,.004,i*.63)
blank(m,0,1.76,.041,.5,.125,22)
for j,y in enumerate([.95,1.24,1.53]):
    beam(m,V(0,y,0),(1.44,.035,.035),11)
    for i in range(8):
        x=(i-3.5)*.172
        p=V(x,y-.11-.007*sin(i*4+j),.031)
        ring=[p+V(u,v,0) for u,v in [(-.082,-.057),(.082,-.057),(.082,.028),(0,.057),(-.082,.028)]]
        back=[v-V(0,0,.013) for v in ring]
        join(m,back,ring,12)
        m.face(ring,[uv(12)]*5)
        m.face(back[::-1],[uv(12)]*5)
        blank(m,x,p[1]-.013,.032,.148,.078,12)
        for sign in [-1,1]:
            pipe(m,[p+V(0,.043,.005),V(x+sign*.019,y+.009,.018),V(x,y+.02,0)],.003,21,5)
pack('ema-rack',s,m)

m=Mesh()
for i in [-1,1]:
    beam(m,V(i*.665,.958,-.02),(.07,1.916,.07),10)
    beam(m,V(0,1.25+.45*i,.01),(1.4,.05,.06),10)
beam(m,V(0,1.25,0),(1.34,.86,.035),11)
blank(m,0,1.25,.019,1.26,.78,25)
beam(m,V(0,1.8,0),(.96,.13,.03),10)
blank(m,0,1.8,.016,.9,.1125,15)
beam(m,V(0,1.93,.03),(1.4,.04,.36),16)
for i in [-1,1]:
    beam(m,V(i*.64,1.25,.028),(.024,.854,.025),10)
    for y in [.8,1.7]:
        pipe(m,[V(.66*i,y,.032),V(.66*i,y,.055)],.012,14)
    beam(m,V(.574*i,1.822,-.023),(.246,.036,.035),11,.004,-i*.624)
pack('notice-board',Mesh(),m)
s=Mesh()
beam(s,V(0,.3,0),(.11,.6,.11),0,.008)
lathe(s,0,0,[(.6,.0778),(.67,.004)],0,4,pi/4)
pack('fence-post',s)
s=Mesh()
for y in [.17,.47]:beam(s,V(0,y,0),(.055,.06,1),0,.005)
pack('fence-rail',s)
s=Mesh()
beam(s,V(0,.06,0),(.44,.12,.44),1,.016)
beam(s,V(0,.79,0),(.27,1.34,.27),0,.009)
lathe(s,0,0,[(1.46,.19),(1.54,.01)],0,4,pi/4)
blank(s,0,.81,.1375,.19,1.14,0)
for i in [-1,1]:
    beam(s,V(i*.108,.81,.136),(.008,1.195,.006),1)
    beam(s,V(0,.81+.6*i,.136),(.22,.007,.006),1)
pack('name-pillar',s)
file=out/'shrine-wood.glb'
save(file,items,[material('stone'),material('wood-lacquer')],[atlas])
pivot(file,links)
