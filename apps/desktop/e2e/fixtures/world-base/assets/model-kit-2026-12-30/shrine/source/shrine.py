from fox import *
import json,struct
out=Path(__file__).resolve().parents[1]

def stone(m,y,w,h,d,c=0):
    # Different corner losses on each course
    rng=random.Random(round(y*1000))
    x,z=w/2,d/2
    b=[rng.uniform(.012,.044) for _ in range(4)]
    plan=[(-x+b[0],-z),(x-b[1],-z),(x,-z+b[1]),(x,z-b[2]),(x-b[2],z),(-x+b[3],z),(-x,z-b[3]),(-x,-z+b[0])]
    levels=[[V(u*k,y+t,v*k) for u,v in plan] for t,k in [(0,.96),(.009,1),(h-.012,1),(h,.96)]]
    for l,r in zip(levels,levels[1:]):
        for i in range(8):
            m.face([l[i-1],r[i-1],r[i],l[i]],[uv(c)]*4)
    for ring in [levels[0],levels[-1][::-1]]:m.face(ring,[uv(c)]*8)
    for _ in range(int(w*24)):
        x,t=rng.uniform(-w*.41,w*.41),y+rng.uniform(.016,h-.017)
        beam(m,V(x,t,z-.0009),(.014,.003,.002),1,0,rng.uniform(.4,1.1))

def rope(m,w,y,z,r):
    def point(t):return V(w*t,y+.13*t*t,z)
    for j in range(3):
        pts=[]
        for t in np.linspace(-1,1,91):
            a=15*pi*t+tau*j/3
            pts.append(point(t)+V(0,cos(a),sin(a))*r*.52)
        pipe(m,pts,r*.55,13 if j else 20,6)
    for t in np.linspace(-.76,.76,5):
        p=point(t)
        for j in range(4):
            beam(m,p+V(.024*(j%2),-.025-.046*j,.006*j),(.049,.073,.004),15,0,(-1)**j*.52)

s,m,g=Mesh(),Mesh(),Mesh()
for i in [-1,1]:
    x=i*1.05
    lathe(m,x,0,[(0,.137),(.38,.132),(.41,.145),(.445,.145),(.45,.118),(2.53,.105),(2.55,.155),(2.615,.155)],[6,5,6,5,8,9,6],32)
    beam(m,V(x,2.36,0),(.075,.075,.32),9)
for y,w,h,d,c in [(2.24,2.86,.135,.132,8),(2.65,2.81,.118,.215,8)]:
    beam(m,V(0,y,0),(w,h,d),c,.012)
for y,h,d,c in [(2.748,.104,.24,8),(2.827,.054,.295,6)]:
    rings=[[V(x,y+.096*(x/1.78)**4+v*h/2,w*d/2) for v,w in [(-1,-1),(1,-1),(1,1),(-1,1)]] for x in np.linspace(-1.78,1.78,49)]
    for l,r in zip(rings,rings[1:]):
        for j in range(4):m.face([l[j-1],l[j],r[j],r[j-1]],[uv(c)]*4)
    for a in [rings[0][::-1],rings[-1]]:m.face(a,[uv(c)]*4)
beam(m,V(0,2.46,.125),(.31,.47,.08),14)
plaque(m,0,2.46,.166,.276,.434,0,6)
rope(m,1.06,2.008,.118,.041)
p=np.array(m.p)
p[:,0]*=3.56/np.ptp(p[:,0])
p[:,1]*=2.95/p[:,1].max()
m.p=list(p)
pack('shrine-torii',s,m,g)

s,m,g=Mesh(),Mesh(),Mesh()
lathe(s,0,0,[(0,.31),(.09,.31),(.123,.245),(.175,.219),(.205,.146),(.26,.121),(.74,.108),(.788,.14),(.82,.14),(.89,.276),(.94,.29),(.976,.239)],[1,0,2,0,1,0,1,2,0,1,0],6)
lathe(g,0,0,[(.965,.153),(1.29,.153)],7,6)
for a in np.arange(6)*pi/3:
    x,z=.201*cos(a),.201*sin(a)
    lathe(s,x,z,[(.97,.046),(1.01,.032),(1.244,.032),(1.28,.044)],0,6)
lathe(s,0,0,[(1.26,.24),(1.285,.4),(1.34,.4),(1.378,.286),(1.47,.105),(1.51,.09),(1.53,.055),(1.58,.081),(1.635,.062),(1.70,.005)],[1,0,2,0,1,0,1,0,0],6)
for j in range(20):
    a=j*.044+.13
    lathe(s,.235*cos(a),.235*sin(a),[(1.36,.029),(1.394+.009*sin(j),.013)],4,6)
for y in [.301,.681,.705]:
    lathe(s,0,0,[(y,.119),(y+.012,.131),(y+.02,.12)],1,6)
pack('shrine-lantern',s,m,g)

for i,tag in [(-1,'key'),(1,'jewel')]:
    s,m=Mesh(),Mesh()
    for y,w,h in [(0,.52,.12),(.12,.446,.075),(.195,.372,.429),(.624,.43,.056),(.68,.52,.10)]:stone(s,y,w,h,w)
    statue(s,i)
    for side in [-1,1]:
        pipe(s,[V(side*.036,1.376,.193),V(side*.062,1.389,.174)],[.007,.003],6)
    pipe(s,[V(0,1.342,.236),V(0,1.342,.261)],[.022,.012],5)
    arc(m,V(0,1.258,.06),.099,.013,21,'xz')
    folds=[]
    for t in np.linspace(-1,1,49):
        folds.append([V(.109*t*(1-.09*u),1.261-u*(.188-.126*t*t),.178+.016*u-.071*t*t+.006*u*cos(8*pi*t)) for u in [0,.27,.91,1]])
    for l,r in zip(folds,folds[1:]):
        for j in range(3):
            face=[l[j],l[j+1],r[j+1],r[j]]
            back=[p-V(0,0,.004) for p in face]
            m.face(face,[uv(21 if j<2 else 9)]*4)
            m.face(back[::-1],[uv(9)]*4)
            for k in range(4):
                if (k==0 and l is folds[0]) or (k==2 and r is folds[-1]) or (k==1 and j==2) or (k==3 and not j):
                    h=(k+1)%4
                    m.face([face[h],face[k],back[k],back[h]],[uv(9)]*4)
    for a in [-1,1]:
        for b in [-1,1]:
            pipe(s,[V(a*.057+b*.011,.797,.194),V(a*.057+b*.011,.824,.204)],.0025,3,5)
        pipe(s,[V(a*.066,1.418,.124),V(a*.09,1.502,.071)],[.019,.003],1)
    if i<0:
        arc(m,V(0,1.282,.241),.042,.009,14)
        beam(m,V(0,1.179,.241),(.021,.131,.018),14)
        for y in [1.12,1.15]:beam(m,V(.019,y,.241),(.041,.015,.022),14)
    else:lathe(m,0,.232,[(1.231,.012),(1.25,.046),(1.286,.052),(1.332,.016)],14,16)
    pack('shrine-fox-'+tag,s,m)

s,m=Mesh(),Mesh()
stone(s,0,1,.36,.62)
for i in [-1,1]:
    beam(s,V(0,.425,i*.268),(1,.13,.084),0,.021)
    beam(s,V(i*.455,.425,0),(.09,.13,.465),0,.012)
    pipe(m,[V(i*.368,.514,-.28),V(i*.368,.514,.28)],.019,19)
pipe(m,[V(0,.46,-.257),V(0,.75,-.257)],.04,19,16)
pipe(m,[V(0,.702,-.27),V(0,.674,-.04)],.035,20,16)
pipe(m,[V(0,.674,-.044),V(0,.673,-.038)],.028,10,16)
for j in range(3):
    z=(j-1)*.157
    pipe(m,[V(-.44,.546,z),V(.414,.546,z)],.011,20)
    lathe(m,.33,z,[(.537,.055),(.616,.062),(.616,.054),(.549,.049)],13)
pack('shrine-basin',s,m)

s,m=Mesh(),Mesh()
stone(s,0,1.9,.13,1.5)
stone(s,.13,1.66,.145,1.32,1)
beam(m,V(0,.666,-.115),(1.24,.773,.77),10)
for j in range(15):
    beam(m,V((j-7)*.079,.777,.276),(.076,.75,.042),11+j%2)
for x in [-.626,0,.626]:
    for z in [-.498,.304]:
        beam(m,V(x,.862,z),(.091,1.17,.094),8)
        for y in [.362,1.21,1.33]:beam(m,V(x,y,z),(.139,.065,.14),9)
for j in range(25):beam(m,V((j-12)*.046,.79,.315),(.015,.748,.032),13)
for y in [.353,.468,.654,.828,1.006,1.156,1.263]:
    beam(m,V(0,y,.343),(1.395,.037,.044),8)
for i in [-1,1]:
    for j in range(3):
        beam(m,V(.69*i,1.26+.065*j,-.04),(.12,.063,.913+j*.14),12)
        beam(m,V(.67*i,1.295+.065*j,.304),(.245+j*.06,.041,.104),8)
# Flowing front slope, short rear return
roof=[(-.73,1.39),(-.604,1.488),(-.454,1.64),(-.24,1.898),(-.08,1.719),(.075,1.592),(.256,1.487),(.485,1.421),(.726,1.396)]
for (z,y),(u,h) in zip(roof,roof[1:]):
    for offset,c in [(0,18),(.052,16)]:
        a,b=-.027,.027
        layers=[[V(x,t+offset+dy,k) for x,dy in [(-.925,a),(-.925,b),(.925,b),(.925,a)]] for k,t in [(z,y),(u,h)]]
        l,r=layers
        for j in range(4):m.face([l[j-1],r[j-1],r[j],l[j]],[uv(c)]*4)
        for ring in [l,r[::-1]]:m.face(ring,[uv(c)]*4)
for x in np.linspace(-.904,.904,23):
    pipe(m,[V(x,y+.08,z) for z,y in roof],.018,17)
    pipe(m,[V(x,y-.036,z) for z,y in roof],.024,12,6)
pipe(m,[V(-.95,1.947,-.24),V(.95,1.947,-.24)],.055,18,16)
rope(m,.635,1.065,.421,.025)
lathe(m,0,.568,[(1.084,.072),(1.105,.072),(1.144,.055),(1.216,.052),(1.25,.01)],14,20)
pipe(m,[V(0,1.236,.568),V(0,1.441,.568)],.012,6)
pipe(m,[V(0,.51,.568),V(0,1.118,.568)],.018,13)
lathe(m,0,.568,[(.409,.043),(.532,.018),(.561,.027)],21)
pack('shrine-hokora',s,m)

s,m=Mesh(),Mesh()
beam(m,V(0,.195,0),(.606,.305,.367),11)
for i in [-1,1]:
    for j in [-1,1]:beam(m,V(i*.274,.185,j*.162),(.064,.37,.063),10)
    beam(m,V(0,.384,.19*i),(.66,.072,.04),12)
    beam(m,V(.308*i,.384,0),(.044,.072,.35),12)
for j in range(11):beam(m,V(.051*(j-5),.368,0),(.023,.076,.34),13,.003,.41)
plaque(m,0,.196,.185,.32,.22,1,12)
pack('shrine-saisen',s,m)

file=out/'shrine.glb'
save(file,items,[material('stone'),material('wood-lacquer'),material('lamp-paper',emissiveFactor=[1,.69,.31])],[atlas])
raw=file.read_bytes()
size=struct.unpack_from('<I',raw,12)[0]
doc=json.loads(raw[20:20+size])
next(n for n in doc['nodes'] if n['name']=='shrine-basin')['children'].append(len(doc['nodes']))
doc['nodes'].append(dict(name='water',translation=[0,.447,0]))
j=json.dumps(doc,separators=(',',':')).encode()
j+=b' '*(-len(j)%4)
tail=raw[20+size:]
file.write_bytes(raw[:8]+struct.pack('<II4s',20+len(j)+len(tail),len(j),b'JSON')+j+tail)
