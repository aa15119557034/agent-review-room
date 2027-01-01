from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
swatches(0,'a19e93 b5b3aa 868985 697976 424c50 e6e4d7 b1c4c5 426978 d88739 f4bc55 905740 c78452 3f827b 245565 384547 9d3f32 9fb5be 557078')
def box(x,y,z,w,h,d,c,b=.004):
    beam(m,V(x,y,z),(w,h,d),c,b)
m=Mesh()
box(0,-.98,0,2,1.84,.52,0,0)
box(0,-.079,0,2,.158,.604,1,0)
box(0,-1.53,.261,2,.733,.012,3,0)
for i in range(4):
    y=-.166-i*.43
    box(0,y,.264,2,.013,.011,2,0)
    for x in [-.784,-.34,.34,.784]:
        pipe(m,[V(x,y-.133,.258),V(x,y-.133,.27)],.023,2,12)
for x in [-.69,.69]:
    rounded(m,V(x,-.672,.302),(.185,1.03,.118),.042,4)
    for y in [-.327,-1.02]:
        pipe(m,[V(x,y,.345),V(x,y,.374)],.032,2,12)
pack('seawall',m)
def post():
    lathe(m,0,0,[(.234,.085),(.248,.085),(.257,.045),(1.1,.045),(1.115,.052),(1.144,.046),(1.16,.022)],5,24)
    for x in [-.047,.047]:
        for z in [-.047,.047]:lathe(m,x,z,[(.246,.011),(.265,.011)],4,8)
    for y,r in [(1.04,.036),(.78,.024),(.54,.024)]:
        pipe(m,[V(-.064,y,0),V(.064,y,0)],r+.012,6,20)
m=Mesh()
post()
box(0,-.055,0,2,.59,.32,0,0)
for y,r in [(1.04,.036),(.78,.024),(.54,.024)]:
    pipe(m,[V(-1,y,0),V(1,y,0)],r,5,24)
pack('sea-rail',m)
m=Mesh()
post()
pack('sea-rail-end',m)
m=Mesh()
for v in [Y]+[V(cos(a)*sqrt(8)/3,-1/3,sin(a)*sqrt(8)/3) for a in np.arange(3)*tau/3]:
    pipe(m,[v*u for u in [0,.31,1.06,1.11]],[.321,.313,.204,.168],2,15)
low=min(v[1] for v in m.p)
m.p=[v-Y*low for v in m.p]
pack('tetrapod',m)
m=Mesh()
box(0,.031,0,.474,.062,.377,4,.038)
lathe(m,0,0,[(.057,.151),(.083,.151),(.116,.116),(.304,.109),(.358,.136),(.392,.125)],4,36)
pipe(m,[V(-.215,.32,0),V(-.17,.32,0),V(.17,.32,0),V(.215,.32,0)],[.068,.062,.062,.068],4,24)
for x in [-.18,.18]:
    for z in [-.134,.134]:
        lathe(m,x,z,[(.062,.028),(.073,.028),(.074,.021),(.096,.021)],2,8)
arc(m,Y*.111,.137,.018,11,'xz',count=36)
pack('bollard-mooring',m)
m=Mesh()
for j in range(8):
    y,z=-.175*j,.29*(j+.5)
    box(0,(y-1.45)/2,z,1.35,1.45+y,.289,0 if j<6 else 3)
    box(0,y-.007,z+.121,1.35,.021,.049,1)
for x in [-.618,.618]:
    for j in [0,3,7]:
        y,z=-.175*j,.29*(j+.5)
        lathe(m,x,z,[(y,.069),(y+.029,.069),(y+.032,.025),(y+.91,.025)],6,20)
    pipe(m,[V(x,.895-.175*j,.29*(j+.5)) for j in [0,7]],.031,6,24)
pack('steps',m)
m=Mesh()
for j in range(5):
    arc(m,V(0,.019+j*.033,0),.193-.011*j,.019,13,'xz',count=19,k=5)
for i in range(8):
    a=i*pi/4
    x,z=.206*cos(a),.206*sin(a)
    pipe(m,[V(x,.023,z),V(x*.61,.178,z*.61)],.006,12,5)
    lathe(m,x,z,[(.039,.018),(.05,.047),(.101,.043),(.113,.022)],8 if i%2 else 5,10)
for i in range(12):
    for sign in [-1,1]:
        pts=[]
        for j in range(5):
            a=i*tau/12+sign*j*.26
            r=.124-.029*j
            pts.append(V(r*cos(a),.177-.015*j,r*sin(a)))
        pipe(m,pts,.003,12,4)
pack('float-net',m)
m,g=Mesh(),Mesh()
# Waterline origin, bow forward. Continuous shell turns over the gunwale.
sections=[]
for t in np.linspace(0,1,29):
    z=-2.23+4.46*t
    w=.865*(1-.22*(1-t)**5-.963*t**5)
    top=.62+.096*(1-t)**4+.29*t**4
    shape=[(.46,-.272),(.73,-.17),(.87,-.034),(.919,.068),(.978,top-.112),(1,top-.081),(1.01,top),(.908,top),(.875,top-.123),(.77,.172)]
    row=[V(w*x,y,z) for x,y in shape]+[V(-w*x,y,z) for x,y in shape[::-1]]
    sections.append(row)
palette=[15,15,7,5,12,13,6,12,6,16,6,12,6,13,12,5,7,15,15,15]
for j,c in enumerate(palette):
    for i,row in enumerate(sections):
        for b in [j,(j+1)%20]:
            along=sections[min(i+1,28)][b]-sections[max(i-1,0)][b]
            across=row[(j+1)%20]-row[j]
            m.point(row[b],unit(np.cross(across,along)),uv(c))
        if i:
            k=len(m.p)-4
            m.quad(k,k+1,k+3,k+2)
for end,row in [(-1,sections[0]),(1,sections[-1])]:
    for j in range(6):
        q=[row[j],row[j+1],row[-j-2],row[-j-1]]
        m.face(q if end>0 else q[::-1],[uv(5 if j>=2 else 15)]*4)
for side in [-1,1]:
    pipe(m,[r[6 if side>0 else 13] for r in sections],.025,4,8)
    for z in [-1.56,-.7,.27,1.03]:
        x=side*(.516 if z>1 else .622)
        pipe(m,[V(x*.88,.17,z),V(x,.39,z),V(x*1.10,.59,z)],.026,5,7)
    for z in [-1.14,.62]:
        x=.89*side
        pipe(m,[V(.794*side,.597,z),V(x,.52,z),V(x,.414,z)],.011,11,6)
        lathe(m,x,z,[(.143,.034),(.173,.068),(.373,.068),(.417,.034)],5,12)
for j in range(5):box((j-2)*.197,.185,-.369,.188,.025,3.66,11)
for z in [-1.51,-.61,1.08]:
    box(0,.437,z,1.344 if z<0 else 1.086,.058,.26,10,.018)
    for s in [-1,1]:box(.47*s,.31,z,.056,.239,.202,6)
box(0,.416,.32,1.01,.47,.827,5,.041)
box(0,1.456,.315,1.22,.081,1.074,12,.034)
for i in [-1,1]:
    for j in [-1,1]:
        box(i*.477,1.03,.32+j*.38,.056,.784,.056,5)
    beam(g,V(i*.477,1.03,.32),(.012,.762,.717),16)
    beam(g,V(0,1.03,.32+i*.38),(.933,.762,.012),16)
    box(0,1.03,.32+i*.38,.041,.782,.03,5)
    pipe(m,[V(.49*i,.61,.92),V(.49*i,.85,.92),V(.26*i,.96,1.82),V(0,.98,2.08)],.023,6,12)
pipe(m,[V(0,1.487,.23),V(0,2.04,.23),V(0,2.48,.23)],[.032,.018,.008],6,12)
lathe(m,0,.23,[(1.905,.062),(2.003,.062),(2.029,.04)],9,16)
box(0,.516,-2.263,.422,.514,.34,4,.049)
box(0,.682,-2.287,.44,.137,.355,7,.045)
box(0,.061,-2.307,.138,.54,.135,4)
for i in range(4):arc(m,V(0,.493+i*.023,-1.51),.099,.012,11,'xz',count=20,k=5)
box(0,.806,.581,.898,.29,.203,13,.019)
arc(m,V(-.19,.997,.46),.139,.014,4,count=32,k=6)
for a in np.arange(3)*tau/3:
    pipe(m,[V(-.19,.997,.46),V(-.19+.139*cos(a),.997+.139*sin(a),.46)],.012,6,8)
pipe(m,[V(-.19,.997,.46),V(-.19,.892,.59)],.023,4,10)
for i in [-1,1]:
    for j in range(3):
        box(i*.204,.968+j*.115,-.067,.335,.036,.04,5)
    pipe(m,[V(.473*i,1.5,.11),V(.473*i,1.572,.11)],.069,15 if i>0 else 12,18)
    for z in [-1.87,1.27]:
        x=i*(.678 if z<0 else .61)
        pipe(m,[V(x,.626,z),V(x,.722,z)],.037,6,12)
        pipe(m,[V(x,.705,z-.113),V(x,.705,z+.113)],.021,6,12)
    pipe(m,[V(i*.51,1.425,-.13),V(i*.736,.64,-.451)],.021,6,9)
    pipe(m,[V(i*.392,1.5,.22),V(0,1.912,.231)],.007,4,6)
box(.266,.991,.62,.29,.092,.092,4)
box(0,.29,-.994,.637,.21,.331,7,.018)
box(0,.398,-.994,.664,.039,.35,5,.019)
for i in range(5):
    arc(m,V(.397,.474+i*.024,1.08),.107,.014,12,'xz',count=20,k=6)
for i in [-1,1]:
    for z in [-2.37,-2.28,-2.19]:
        box(i*.218,.638,z,.018,.044,.055,6)
    pipe(m,[V(i*.39,1.378,.729),V(i*.05,.718,.729)],.009,4,6)
    pipe(m,[V(i*.218,1.211,.735),V(i*.048,.856,.735)],.014,4,6)
    lathe(m,i*.402,-1.51,[(.463,.061),(.615,.089),(.625,.089),(.625,.079),(.49,.059)],7,18)
pipe(m,[V(0,-.128,-2.313),V(0,-.128,-2.485)],.047,4,16)
for i in range(3):
    a=i*tau/3
    beam(m,V(.086*cos(a),-.128+.086*sin(a),-2.465),(.143,.061,.024),6,.01,a)
pack('small-boat-a',m,g)
save(out/'seaside.glb',items,[material('harbour'),transparent('wheelhouse-glass',.38)],[atlas])
