from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
swatches(0,'525759 919898 d4d1c8 737d80 bdc6c4 383e41 655345 b8b6ae e9e6db 577573 987755 a1bcbe')
def box(x,y,z,w,h,d,c,b=.002):
    beam(m,V(x,y,z),(w,h,d),c,b)
def tube(path,r,c,n=24):
    last=[]
    for j,(p,d) in enumerate(path):
        u=V(1,0,0) if abs(d[0])<.001 and not path[-1][1][0] else V(0,0,1)
        v=np.cross(d,u)
        row=[]
        for a in np.arange(n)*tau/n:
            normal=cos(a)*u+sin(a)*v
            row.append(m.point(p+r*normal,normal,uv(c)))
        if last:
            for i in range(n):m.quad(last[i-1],last[i],row[i],row[i-1])
        last=row
for tag,r,z,c in [('downpipe',.032,.06,1),('conduit',.0175,.03,2)]:
    m=Mesh()
    tube([(V(0,y,z),Y) for y in [0,1]],r,c)
    for y in [.23,.91]:
        lathe(m,0,z,[(y-.018,r+.001),(y-.015,r+.006),(y+.015,r+.006),(y+.018,r+.001)],3,24)
        box(0,y,z*.31,2*r+.04,.032,z*.62,1)
        for s in [-1,1]:pipe(m,[V(s*(r+.011),y,z*.54),V(s*(r+.011),y,z*.76)],.006,0,10)
    pack(tag,m)
    m=Mesh()
    if tag=='conduit':
        tube([(V(.085*(1-cos(a)),.085*sin(a),z),V(sin(a),cos(a),0)) for a in np.linspace(0,pi/2,17)],r,c)
        pack('conduit-corner',m)
    else:
        path=[]
        for a in np.linspace(0,pi/4,9):path.append((V(0,.13*sin(a),z+.13*(1-cos(a))),V(0,cos(a),sin(a))))
        for a in np.linspace(pi/4,0,9):path.append((V(0,.4-.13*sin(a),z+.4-.13*(1-cos(a))-.26*(sqrt(2)-1)),V(0,cos(a),sin(a))))
        tube(path,r,c)
        pack('downpipe-elbow',m)
m=Mesh()
box(0,.03,.11,.30,.06,.30,7,.016)
box(0,.061,.14,.237,.008,.187,5)
for j in range(11):box((j-5)*.021,.067,.14,.009,.009,.184,1)
tube([(V(0,.20-.102*sin(a),.06+.102*(1-cos(a))),V(0,-cos(a),sin(a))) for a in np.linspace(0,pi/2,17)],.032,1)
arc(m,V(0,.098,.162),.032,.003,3,count=24)
lathe(m,0,.06,[(.164,.034),(.168,.038),(.188,.038),(.19,.034)],3,24)
pack('downpipe-outlet',m)
m=Mesh()
profile=[(.045,-.055)]+[(-.055*sin(a)+.01,-.055*cos(a)) for a in np.linspace(0,pi,21)]+[(.045,.055)]
profile+=[(y+.005 if y<.04 else y,z*.91) for y,z in profile[::-1]]
for i in range(len(profile)):
    pts=[V(x,*profile[j]) for x,j in [(-.5,i-1),(.5,i-1),(.5,i),(-.5,i)]]
    m.face(pts,[uv(1 if i<23 else 3)]*4)
for s in [-1,1]:pipe(m,[V(-.5,.045,s*.054),V(.5,.045,s*.054)],.006,0,16)
for x in [-.325,.325]:
    pipe(m,[V(x,.069,-.083),V(x,-.035,-.069),V(x,-.053,0),V(x,-.034,.055),V(x,.049,.058)],.006,0,12)
    box(x,.061,-.084,.035,.051,.014,0)
pack('gutter',m)
m=Mesh()
box(.006,.013,0,.012,.068,.12,1)
pipe(m,[V(0,.009,0),V(.012,.009,0)],.059,1,32)
pack('gutter-end',m)
for i in range(2):
    m=Mesh()
    rounded(m,V(0,0,.011),(.18,.18,.022),.013,2)
    if i:pipe(m,[V(0,0,.02),V(0,0,.097)],.082,1,36)
    else:box(0,0,.056,.176,.17,.083,2)
    for j in range(7):
        y=.019*(j-3)
        w=2*sqrt(.076**2-y*y) if i else .154
        box(0,y,.099,w,.016,.007,5)
        first=len(m.p)
        box(0,y+.006,.111,w,.007,.026,4)
        for k in range(first,len(m.p)):
            p=m.p[k]
            m.p[k]=p-Y*(p[2]-.111)*.43
            n=m.n[k]
            m.n[k]=unit(n+V(0,0,n[1]*.43))
    if i:arc(m,V(0,0,.11),.081,.006,1,count=36)
    else:
        box(0,.099,.075,.2,.022,.15,2)
        box(0,.085,.146,.2,.024,.009,1)
    for x in [-.078,.078]:
        for y in [-.078,.078]:pipe(m,[V(x,y,.021),V(x,y,.026)],.0045,3,8)
    pack('vent-hood-'+'ab'[i],m)
m,g=Mesh(),Mesh()
rounded(m,V(0,0,.045),(.24,.36,.09),.013,3)
rounded(m,V(0,.01,.103),(.17,.25,.043),.019,2)
box(0,.051,.125,.127,.064,.009,5)
for i in range(5):box((i-2)*.022,.051,.13,.018,.035,.006,8)
rounded(g,V(0,.051,.135),(.13,.069,.008),.009,11)
pipe(m,[V(0,-.036,.123),V(0,-.036,.133)],.037,1,32)
pipe(m,[V(.1,.165,.03),V(.1,1.5,.03)],.025,3,24)
for y in [.25,.82,1.38]:lathe(m,.1,.03,[(y,.032),(y+.034,.032)],0,20)
for x in [-.102,.102]:
    for y in [-.15,.15]:pipe(m,[V(x,y,.088),V(x,y,.096)],.008,1,12)
box(.1,.191,.03,.048,.059,.048,1)
for i in range(4):box(-.071,-.148+i*.009,.091,.053,.004,.008,5)
pack('meter-box',m,g)
for t,w,h in [('a',.74,.9),('b',.60,.48)]:
    m,g=Mesh(),Mesh()
    for i in [-1,1]:
        box(i*w*.5,h*.5,.033,.051,h,.066,6)
        box(0,(i+1)*h*.5,.033,w+.051,.052,.066,6)
        box(0,(i+1)*h*.5+i*.03,.09,w+.06,.035,.05,0)
        for j in [-1,1]:box(j*w*.5,(i+1)*h*.5,.07,.041,.055,.086,0)
    for x in np.linspace(-w*.5,w*.5,8 if t=='a' else 6):box(x,h*.5,.10,.023,h+.06,.03,0)
    box(0,h*.5,.042,.04,h,.045,6)
    box(0,-.039,.079,w+.145,.051,.16,7)
    beam(g,V(0,h*.5,.032),(w,h,.009),11)
    for s in [-1,1]:
        box(s*.052,h*.51,.061,.017,.118,.028,10)
    box(0,h*.5,.052,w,.032,.017,6)
    box(0,-.067,.15,w+.13,.012,.018,3)
    pack('small-window-'+t,m,g)
m=Mesh()
box(0,0,.022,1,.089,.044,6,0)
box(0,.039,.042,1,.021,.021,10,0)
pack('siding-trim',m)
m=Mesh()
box(-.034,.5,.012,.116,1,.024,6)
box(.012,.5,-.046,.024,1,.092,6)
pack('siding-corner',m)
save(out/'wall-parts.glb',items,[material('wall-hardware'),transparent('window-glass',.42)],[atlas])
