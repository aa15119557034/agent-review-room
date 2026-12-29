from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'florist/source'))
from shop import *
out=Path(__file__).resolve().parents[1]
items={}

def new(name):
    global m
    m=Mesh()
    items[name]={('body',0):m}
for name,c in [('teal',20),('cherry',8)]:
    new('cycle-'+name)
    for x in [-.56,.56]:
        p=V(x,.34,0)
        arc(m,p,.318,.022,4,count=48,k=10)
        arc(m,p,.292,.011,6,count=40)
        pipe(m,[p-V(0,0,.068),p+V(0,0,.068)],.023,5)
        for i in range(28):
            a=tau*i/28
            pipe(m,[p+V(0,0,.022*(-1)**i),p+.292*V(cos(a),sin(a),0)],.0017,6,4)
        arc(m,p,.356,.012,c,start=.45,end=2.74,count=20)
        for a in [.6,2.74]:
            pipe(m,[p+V(0,0,.045),p+.356*V(cos(a),sin(a),0)],.004,5)
    crank=V(-.06,.31,0)
    seat=V(-.21,.825,0)
    neck=V(.38,.81,0)
    pipe(m,[seat,crank,V(.18,.42,0),neck],.026,c)
    pipe(m,[V(-.15,.61,0),V(.15,.53,0),neck],.016,c)
    for s in [-1,1]:
        pipe(m,[seat-Y*.1,V(-.56,.34,.052*s),crank],.013,c)
        pipe(m,[neck,V(.47,.61,.048*s),V(.56,.34,.052*s)],.016,c)
        pipe(m,[crank,V(-.06,.31,.11*s),V(-.06+.13*s,.31,.11*s)],.012,5)
        beam(m,(-.06+.13*s,.31,.136*s),(.065,.025,.09),4)
        pipe(m,[neck,V(.365,1,0),V(.36,1.02,.18*s),V(.235,1,.255*s)],.012,6)
        pipe(m,[V(.32,1.014,.205*s),V(.235,1,.255*s)],.019,0)
        pipe(m,[V(.32,1.014,.205*s),V(.44,.91,.22*s),V(.51,.74,.14*s),V(.47,.61,.048*s)],.004,4)
    beam(m,seat,(.26,.06,.14),0,.05)
    beam(m,(-.31,.34,.073),(.55,.105,.027),c,.012,-.055)
    pipe(m,[crank,crank+V(0,0,.095)],.095,c,20)
    beam(m,(-.56,.735,0),(.41,.024,.16),5)
    for s in [-1,1]:
        pipe(m,[V(-.56,.34,.06*s),V(-.7,.735,.06*s)],.009,5)
        pipe(m,[V(.56,.34,.05*s),V(.664,.72,.09*s)],.009,5)
    beam(m,(.655,.72,0),(.29,.022,.32),2)
    for y in [.74,.83,.94]:
        for s in [-1,1]:
            pipe(m,[V(.51,y,s*.16),V(.8,y,s*.16)],.007,1)
            pipe(m,[V(.51 if s<0 else .8,y,-.16),V(.51 if s<0 else .8,y,.16)],.007,1)
    for s in [-1,1]:
        for i in range(9):
            for x,z in [(.51+i*.03625,.16*s),(.655+s*.145,-.16+i*.04)]:
                pipe(m,[V(x,.72,z),V(x,.94,z)],.004,2,5)
for j,c in enumerate([20,8,21]):
    new('board-'+str(j))
    for s in [-1,1]:
        for x in [-.273,.273]:
            pipe(m,[V(x,.007,s*.24),V(x,.97,s*.018)],.027,2,8)
        beam(m,(0,.95,s*.02),(.6,.07,.044),1)
        beam(m,(0,.16,s*.205),(.59,.055,.043),1)
    pipe(m,[V(-.3,.97,0),V(.3,.97,0)],.03,5)
    for x in [-.265,.265]:
        pipe(m,[V(x,.31,-.17),V(x,.31,.17)],.009,6)
    face=items['board-'+str(j)]['sign',1]=Mesh()
    x,y=j*160,224
    draw.rectangle((x,y,x+159,y+159),'#'+colors[c])
    draw.rounded_rectangle((x+6,y+6,x+152,y+152),9,outline='#fff1cd',width=3)
    draw.text((x+24,y+48),['MORI','HANA','SORA'][j],fill='white',font_size=36)
    draw.text((x+48,y+96),'OPEN',fill='#ffe0a9',font_size=22)
    face.face([V(-.26,.16,.218),V(.26,.16,.218),V(.26,.95,.034),V(-.26,.95,.034)],
              [((x+a)/512,(y+b)/512) for a,b in [(1,159),(159,159),(159,1),(1,1)]])
new('recycling')
for i,c in enumerate([20,8,10]):
    x=(i-1)*.48
    beam(m,(x,.41,0),(.45,.82,.43),7,.045)
    beam(m,(x,.82,0),(.47,.087,.45),c,.03)
    beam(m,(x,.665,.219),(.32,.135,.017),4,.008)
    beam(m,(x,.42,.222),(.21,.18,.02),c)
    pipe(m,[V(x-.11,.82,-.23),V(x+.11,.82,-.23)],.027,5)
for typ,w,h in [('chair',.44,.46),('table',.91,.71)]:
    new('folding-'+typ)
    for j in range(6):beam(m,(0,h,(j-2.5)*w/6),(w,.032,w/6-.006),2)
    for sign in [-1,1]:
        x=sign*w*.39
        beam(m,(x,h-.026,0),(.034,.032,w*.97),5)
        for s in [-1,1]:
            pipe(m,[V(x,.01,s*w*.38),V(x,h,-s*w*.38)],.016,5)
        pipe(m,[V(x-.026,h/2,0),V(x+.026,h/2,0)],.029,6)
        if typ=='chair':pipe(m,[V(x,h,-.16),V(x,.91,-.24)],.015,5)
    if typ=='chair':
        for y in [.735,.84]:beam(m,(0,y,-.216),(w,.084,.044),2)
for j,c in enumerate([20,2,13]):
    new(['milk-crate','carton','beer-crate'][j])
    beam(m,(0,.018,0),(.52,.036,.37),c)
    if j==1:
        beam(m,(0,.19,0),(.515,.33,.36),2)
        beam(m,(0,.354,0),(.07,.007,.36),3)
        beam(m,(0,.18,.181),(.16,.105,.006),11)
        continue
    for s in [-1,1]:
        for i in range(8):
            beam(m,((i-3.5)*.07,.148,s*.17),(.023,.28,.023),c)
            beam(m,(s*.245,.148,(i-3.5)*.048),(.023,.28,.023),c)
        for h in [.08,.17,.28]:
            beam(m,(0,h,s*.17),(.52,.035,.027),c)
            beam(m,(s*.245,h,0),(.027,.035,.37),c)
    if j==2:
        for x in [-.18,-.06,.06,.18]:
            for z in [-.106,0,.106]:
                p=V(x,.036,z)
                pipe(m,[p,p+Y*.18,p+Y*.22,p+Y*.3],[.045,.045,.021,.021],12)
                pipe(m,[p+Y*.3,p+Y*.315],.023,10)
new('barrel')
pipe(m,[Y*h for h in [0,.16,.34,.52,.68]],[.245,.282,.296,.282,.245],1,24)
for y,r in [(.07,.263),(.54,.28),(.65,.254)]:arc(m,Y*y,r,.014,5,'xz')
for a in np.arange(20)*tau/20:
    p=V(sin(a),0,cos(a))
    pipe(m,[Y*h+p*r for h,r in [(0,.245),(.16,.282),(.34,.296),(.52,.282),(.68,.245)]],.005,0,4)
save(out/'street-props.glb',items,[material('shop-hardware'),material('sign-face',doubleSided=True)],[atlas])
