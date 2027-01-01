from pathlib import Path
import sys,struct,json
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
import random
rng=random.Random(85)
swatches(0,'dddcd2 f9f6ee 87939a 343941 54743c 424244 22232a fff1cf d44827 98291d 592e24 875033 b47d4e e3b878 c19749 f6ebd3 48867a 609989 335650 99934b dcc882 bd3029 e8dcc2 664b40 b7b7ae faf1de 395450 88958d 686760 474343 c7dce0 fffbe6')
palette='e46444 f0bb51 528575 50668c d47e99 a3b34e f0e2c9 996b4a'.split()
for i in range(32):
    x=i%8*256
    y=1024+i//8*256
    draw.rectangle((x,y,x+255,y+255),'#'+palette[i%8])
    draw.polygon([(x+5,y+161),(x+251,y+80+i*2),(x+251,y+207),(x+5,y+222)],'#'+palette[(i+2)%8])
    draw.rectangle((x+8,y+16,x+248,y+29),'#f9efd9')
    if i%2:draw.ellipse((x+62,y+51,x+194,y+183),'#fff6d8')
    else:draw.polygon([(x+28,y+148),(x+112,y+46),(x+218,y+158)],'#f7eacb')
    for k in range(3):draw.ellipse((x+68+k*42,y+112,x+95+k*42,y+144),'#'+palette[(i+1)%8])
def b(x,y,z,w,h,d,c=0,r=0,obj=None):
    beam(m if obj is None else obj,V(x,y,z),(w,h,d),c,r)
def label(x,y,z,w,h,i,side=1):
    u,v=i%8,4+i//8
    m.face([V(x+a*w*side,y+j*h,z) for a,j in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]],
           [((u+a)/8,(v+j)/8) for a,j in [(.02,.98),(.98,.98),(.98,.02),(.02,.02)]])
def merchandise(w,levels,sides,depth,count):
    for s in sides:
        for j,y in enumerate(levels):
            b(0,y,s*depth/2,w,.027,depth,1,.003)
            b(0,y-.008,s*depth,w,.044,.017,2)
            for i in range(count):
                step=w/count
                x=(i-(count-1)/2)*step
                c=(i//3+j*5+count+s)%32
                h=.159+.076*(c%5)/4+rng.uniform(-.013,.012)
                b(x,y+.015+h/2,s*(depth-.128),step*.91,h,.193,15 if c%2 else 0)
                label(x,y+.015+h/2,s*(depth-.0307),step*.9,h*.98,c,s)
                b(x,y-.01,s*(depth+.011),step*.76,.03,.006,7 if i%4 else 14)
                b(x,y+.028,s*(depth-.013),step,.011,.009,24)
def start():
    global m,g,e
    m,g,e=Mesh(),Mesh(),Mesh()
def weighted(mesh):
    # Share area vectors across bevels while preserving sharp boundaries.
    if not mesh.f:return
    pts=np.asarray(mesh.p)
    tri=np.asarray(mesh.f)
    a,b,c=pts[tri].transpose(1,0,2)
    sums=np.zeros_like(pts)
    np.add.at(sums,tri,np.cross(b-a,c-a)[:,None,:])
    groups={}
    for i,p in enumerate(pts):groups.setdefault(tuple(p.round(7)),[]).append(i)
    normals=np.asarray(mesh.n)
    for group in groups.values():
        for i in group:
            ids=[j for j in group if normals[i]@normals[j]>.4]
            mesh.n[i]=unit(sums[ids].sum(0))
def finish(name):
    for mesh in (m,g,e):weighted(mesh)
    assert len(m.f)+len(g.f)+len(e.f)<=(9000 if name=='flower-shelf' else 6000),name
    pack(name,m,g,e)
for end in [False,True]:
    start()
    w=.92 if end else 1.30
    d=.33 if end else .46
    b(0,.72,0,w,1.4,.04)
    b(0,.055,d*.5 if end else 0,w,.11,d if end else d*1.91,2)
    for x in [-w/2+.018,w/2-.018]:
        b(x,.73,0,.036,1.46,.083,2,.004)
        for j in range(22):b(x,.16+.055*j,.043,.012,.024,.005,3)
    b(0,1.432,0,w,.032,.115,1,.003)
    merchandise(w,[.13,.46,.79,1.12],[1] if end else [1,-1],d,8 if end else 11)
    finish('gondola-end' if end else 'gondola')
start()
b(0,1.31,-.36,.75,2.62,.06,0)
for x in [-.36,.36]:
    b(x,1.31,0,.03,2.62,.78,2)
    b(x*.93,1.20,.32,.019,1.96,.021,31,0,e)
b(0,2.42,0,.7,.4,.78,1)
b(0,.10,0,.7,.20,.78,2)
for j in range(8):b(0,.03+j*.019,.394,.62,.007,.012,3)
for j in range(6):
    y=.216+j*.326
    b(0,y,0,.69,.024,.63,24)
    b(0,y,.32,.67,.034,.028,0)
    for i in range(7):
        x=(i-3)*.094
        c=[16,13,30,17,8,1,14][(i//3+j)%7]
        lathe(m,x,.193,[(y+.013,.036),(y+.187,.036),(y+.224,.017),(y+.247,.017),(y+.26,.019)],[c,c,1,3],9)
        label(x,y+.105,.230,.057,.106,(i//3+j*3)%32)
b(0,1.21,.361,.685,1.99,.009,30,0,g)
for y in [.21,2.22]:b(0,y,.37,.69,.03,.045,3)
b(-.295,1.24,.413,.023,.61,.03,3,.005)
for y in [.95,1.53]:b(-.295,y,.39,.029,.028,.065,3)
b(0,2.535,.394,.63,.116,.01,1)
b(0,2.37,.394,.64,.085,.012,31,0,e)
finish('chiller-wall')
start()
b(0,-.028,0,1.62,.055,.3,0,.007)
for z in [-.084,.084]:
    pipe(e,[V(-.752,-.061,z),V(.752,-.061,z)],.021,31,16)
    for x in [-.765,.765]:b(x,-.056,z,.042,.07,.07,2,.004)
finish('ceiling-light')
start()
b(0,.48,0,4.4,.96,.7,0,.012)
b(0,.962,0,4.4,.045,.75,1,.008)
b(0,.802,.353,4.39,.105,.012,16)
b(0,.059,.354,4.39,.095,.012,3)
for j in range(8):
    x=(j-3.5)*.54
    b(x,.44,.355,.528,.67,.016,0,.004)
    b(x,.44,-.355,.528,.67,.016,1,.005)
    b(x,.67,-.37,.16,.018,.018,2)
for x in (.96,-.42):
    b(x,1.02,0,.48,.075,.46,2,.01)
    b(x,1.15,0,.08,.24,.08,3,.008)
    rounded(m,V(x,1.29,0),(.395,.254,.055),.025,3)
    for s in (-1,1):b(x,1.29,s*.031,.358,.209,.008,18)
    b(x+.32,1.06,.19,.124,.155,.20,3,.012)
    for i in range(3):
        for j in range(4):b(x+.29+.03*i,1.139,.14+.036*j,.024,.009,.026,1 if j<3 else 17)
    b(x-.37,1.062,-.046,.194,.16,.217,1,.015)
    b(x-.37,1.141,-.04,.137,.013,.02,3)
x=-1.38
for y in (1.008,1.46):b(x,y,.02,.46,.046,.64,3,.007)
for s in (-1,1):
    for z in (-.28,.32):b(x+s*.21,1.23,z,.027,.434,.027,14)
    b(x+s*.217,1.23,.02,.007,.412,.572,30,0,g)
    b(x,1.23,.02+s*.304,.398,.41,.008,30,0,g)
b(x,1.428,.28,.39,.012,.016,31,0,e)
for j in range(3):
    y=1.045+j*.128
    b(x,y,.02,.402,.013,.54,2)
    for i in range(3):
        for k in range(4):
            lathe(m,x+(i-1)*.127,.02+(k-1.5)*.125,[(y+.008,.044),(y+.041,.056),(y+.071,.032)],12+(i+j+k)%2,10)
finish('register-counter')
start()
b(0,.525,-.19,2.8,1.05,.03,0)
b(0,.06,0,2.8,.12,.44,2)
for j in range(3):
    z=.155-.132*j
    y=.127+.285*j
    b(0,y,z,2.8,.021,.125)
    for i in range(13):
        x=(i-6)*.212
        h=rng.uniform(.256,.335)
        b(x,y+h/2,z,.204,h,.048,1)
        label(x,y+h/2,z+.025,.2,h*.97,(j*13+i)%32)
    pipe(m,[V(-1.39,y+.09,z+.051),V(1.39,y+.09,z+.051)],.007,2,10)
for x in [-1.39,1.39]:b(x,.52,0,.024,1.04,.434,1,.003)
finish('magazine-rack')
foliage=Mesh()
start()
for j in range(3):
    y=.30+.26*j
    z=.28-.28*j
    b(0,y,z,2.75,.035,.30,12,.004)
    for x in [-1.33,0,1.33]:b(x,y*.5,z,.04,y,.04,11)
    for i in range(6):
        x=(i-2.5)*.44+.064*sin(i*4+j*2)
        lathe(m,x,z,[(y+.018,.085),(y+.229,.118),(y+.245,.122),(y+.245,.103),(y+.21,.099)],[17 if i%2 else 24,2,24,3],10)
        for leaf in range(36):
            angle=leaf*2.4+j+i
            d=V(cos(angle),0,sin(angle))
            w=V(-sin(angle),0,cos(angle))*(.028+.012*cos(leaf))
            root=V(x,y+.235,z)+d*.012
            tip=root+d*(.125+.049*sin(leaf)) + Y*(.074+.074*cos(leaf*4))
            q=(root+tip)*.5+Y*.047
            pts=[root,q+w,tip,q-w]
            foliage.face(pts,[uv([4,16,18][leaf%3])]*4)
            foliage.n[-4:]=[unit(Y+d*.7)]*4
        for k in range(7):
            a=k*2.4+i
            p=V(x,y+.21,z)
            q=p+V(.131*cos(a),rng.uniform(.17,.36)+.045*cos(i*2+j),.13*sin(a))
            pipe(m,[p,q],.004,4,4)
            for s in [-1,1]:
                u=p*.7+q*.3
                v=u+V(.082*s,.108,.056*sin(a))
                w=V(0,0,.034)
                m.face([u,(u+v)/2+w,v,(u+v)/2-w],[uv(4 if s==-1 else 16)]*4)
            if k>=5:
                lathe(m,q[0],q[2],[(q[1],.008),(q[1]+.021,.022),(q[1]+.053,.006)],[4,[7,8,21,15,14][(j+i)%5]],6)
                continue
            for f in range(5):
                ang=tau*f/5+a
                u=V(.049*cos(ang),.046*sin(ang),.014+.016*cos(a)*cos(ang))
                w=V(-.024*sin(ang),.024*cos(ang),0)
                m.face([q,q+u*.68-w,q+u,q+u*.68+w],[uv([7,8,21,15,14][(j+i)%5])]*4)
            m.face([q+V(.014*cos(t),.014*sin(t),.009) for t in np.arange(6)*tau/6],[uv(13)]*6)
finish('flower-shelf')
assert len(m.f)+len(foliage.f)<=9000
items['flower-shelf']['leaves',3]=foliage
start()
b(0,.88,0,2.2,.05,.8,12,.009)
for x in (-1.01,1.01):
    for z in (-.335,.335):b(x,.43,z,.08,.86,.08,11,.005)
b(0,.18,0,2.02,.048,.65,12)
for x in (-.73,0,.73):
    b(x,.756,0,.696,.208,.715,11,.006)
    b(x,.756,.359,.649,.158,.022,12,.004)
    b(x,.76,.38,.19,.018,.019,14,.003)
for j in range(5):
    p=V(-.96+.125*j,.906,-.23)
    pipe(m,[p,p+Y*(.33+j*.043)],.061,[15,17,22,13,1][j],20)
    pipe(m,[p+Y*(.33+j*.043),p+Y*(.332+j*.043)],.034,23,16)
for x in [.59,1.02]:b(x,1.07,-.22,.022,.33,.022,2)
pipe(m,[V(.56,1.219,-.22),V(1.05,1.219,-.22)],.012,2,12)
for i in range(6):
    x=.63+i*.067
    pipe(m,[V(x,1.219,-.22),V(x+.047,1.219,-.22)],.069,[8,14,7,16,21,22][i],16)
    b(x+.023,1.09,-.15,.04,.24,.004,[8,14,7,16,21,22][i])
for i in range(5):b(.05+.016*i,.909+.006*i,.076,.84,.005,.48,15 if i%2 else 13)
finish('work-table')
start()
for j in range(2):
    y=2.05+j*.45
    b(0,y,0,2.8,.035,.28,13,.006)
    for x in [-1.2,0,1.2]:b(x,y-.08,-.04,.03,.12,.2,2)
    for i in range(5):
        x=(i-2)*.54+.13*j
        h=.18+.039*((i+j)%4)
        lathe(m,x,0,[(y+.018,.055),(y+.076,.091),(y+h*.62,.075),(y+h,.038),(y+h+.012,.049),(y+h+.012,.034),(y+h-.04,.029)],[1,17,22,15,16][(i+j)%5],16)
pipe(m,[V(-1.35,1.55,0),V(1.35,1.55,0)],.012,2,12)
for x in [-1.3,1.3]:b(x,1.55,-.067,.03,.08,.146,2)
for j in range(11):
    x=-1.2+j*.24
    c=[16,8,21,13,15][j%5]
    pipe(m,[V(x-.019,1.55,0),V(x+.019,1.55,0)],.055,c,16)
    b(x,1.39,.056,.027,.32,.004,c)
finish('wall-shelf')
save(out/'shop-interior.glb',items,[material('interior'),transparent('display-glass',.16),material('lamp-shop',emissiveFactor=[1,.92,.8]),material('leaf-crown',doubleSided=True)],[atlas])
