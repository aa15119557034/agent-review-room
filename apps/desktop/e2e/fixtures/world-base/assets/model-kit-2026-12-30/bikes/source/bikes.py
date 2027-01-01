from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
links=[]
swatches(0,"263946 577b88 b57d52 90847a 2d3035 696770 bfc1bd b1aaa4 af4743")
out=Path(__file__).resolve().parents[1]
items={}

def new(name):
    global m
    m=Mesh()
    items[name]={('body',0):m}
for name,c in [('teal',16),('cherry',8)]:
    tag='city-bike-'+('a' if name=='teal' else 'b')
    new(tag)
    for x in [-.56,.56]:
        p=V(x,.34,0)
        frame_mesh=m
        m=Mesh()
        arc(m,p,.318,.022,4,count=48,k=10)
        arc(m,p,.292,.011,6,count=40)
        pipe(m,[p-V(0,0,.068),p+V(0,0,.068)],.023,5)
        for i in range(28):
            a=tau*i/28
            pipe(m,[p+V(0,0,.022*(-1)**i),p+.292*V(cos(a),sin(a),0)],.003,6,5)
        key='wheel-'+('front' if x>0 else 'rear')
        items[tag][key,0]=m
        m.p=[v-p for v in m.p]
        links.append((tag,tag+'-'+key,tag+'-'+key,[0,.33,x*.54/.56]))
        m=frame_mesh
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
        pipe(m,[neck,V(.365,1,0),V(.36,1.02,.18*s),V(.519,1.03,.28*s)],.012,6)
        pipe(m,[V(.32,1.014,.205*s),V(.519,1.03,.28*s)],.019,0)
        pipe(m,[V(.32,1.014,.205*s),V(.44,.91,.22*s),V(.51,.74,.14*s),V(.47,.61,.048*s)],.004,4)
    # Broad rear saddle with a raised, narrowing nose.
    first=len(m.p)
    pipe(m,[seat+V(x,0,0) for x in [-.13,-.112,-.073,-.016,.062,.123,.14]],
         [.032,.081,.105,.086,.043,.033,.012],0,24)
    for i in range(first,len(m.p)):
        m.p[i][1]=seat[1]+.39*(m.p[i][1]-seat[1])+.31*(m.p[i][0]-seat[0])**2
        m.n[i]=unit(m.n[i]*V(1,1/.39,1))
    for z in [-.055,.055]:
        arc(m,seat+V(-.072,-.046,z),.031,.005,5,count=14)
        pipe(m,[seat+V(-.072,-.077,z),seat-Y*.066],.006,5)
    beam(m,(-.31,.34,.073),(.55,.105,.027),c,.012,-.055)
    pipe(m,[crank,crank+V(0,0,.095)],.095,c,20)
    for z in [-.076,-.025,.025,.076]:
        pipe(m,[V(-.76,.735,z),V(-.39,.735,z),V(-.35,.774,z)],.007,5)
    for x in [-.76,-.7,-.54,-.39]:
        pipe(m,[V(x,.735,-.076),V(x,.735,.076)],.007,5)
    for s in [-1,1]:
        pipe(m,[V(-.56,.34,.06*s),V(-.7,.735,.06*s)],.009,5)
        pipe(m,[V(.56,.34,.05*s),V(.664,.72,.09*s)],.009,5)
    basket=len(m.p)
    beam(m,(.655,.72,0),(.29,.022,.32),2)
    for y in [.74,.83,.94]:
        for s in [-1,1]:
            pipe(m,[V(.51,y,s*.16),V(.8,y,s*.16)],.007,1)
            pipe(m,[V(.51 if s<0 else .8,y,-.16),V(.51 if s<0 else .8,y,.16)],.007,1)
    for s in [-1,1]:
        for i in range(9):
            for x,z in [(.51+i*.03625,.16*s),(.655+s*.145,-.16+i*.04)]:
                pipe(m,[V(x,.72,z),V(x,.94,z)],.004,2,5)

    m.p[basket:]=[v+V(.092,.117,0) for v in m.p[basket:]]
    for side in [-1,1]:
        pipe(m,[V(.664,.72,.09*side),V(.749,.836,.09*side)],.009,5)
    if name=='cherry':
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
    pipe(m,[V(.36,.96,0),V(.602,.931,0)],.014,5)
    pipe(m,[V(.751,.815,0),V(.893,.815,0)],.041,6,24)
    pipe(m,[V(.893,.815,0),V(.906,.815,0)],.036,15,24)
    for i in [-1,1]:
        pipe(m,[V(.422,1.023,i*.219),V(.465,.976,i*.248)],.008,6)
        pipe(m,[V(.459,.974,i*.244),V(.523,.974,i*.254)],.008,5)
    lathe(m,.436,.226,[(1.014,.028),(1.039,.029),(1.051,.022),(1.055,.009)],6,24)
    beam(m,V(-.761,.728,0),(.019,.04,.095),8)
    pipe(m,[V(-.52,.326,.064),V(-.652,.021,.145)],.011,5,12)
    beam(m,V(-.65,.016,.145),(.054,.032,.038),4)
    for mesh in items[tag].values():
        mesh.p=[V(-v[2],v[1]*.33/.34 if v[1]<=.34 or mesh!=m else v[1]-.01,v[0]*(.54/.56 if mesh==m else .33/.34)) for v in mesh.p]
        mesh.n=[unit(V(-v[2],v[1],v[0]*.56/.54)) for v in mesh.n]
file=out/'bikes.glb'
save(file,items,[material('city-enamel')],[atlas])
pivot(file,links)
