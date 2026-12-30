from pathlib import Path
import sys,json,struct
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'crossing/source'))
from rails import *
out=Path(__file__).resolve().parents[1]
swatches(0,'f2ece0 ee9dbb 86cdbb b7bcc3 3b3a4c c6ccd3 7e858e 595e67 50545c 3e3c47 ece7dd a9a196 c46a86 5f80b2 f2c230 b3d4df 609685 f9f1d6 e34749')
bands=[(1.30,1.78,0),(1.78,2.02,1),(2.02,2.05,0),(2.05,2.09,2),(2.09,2.15,0)]
doors=[-6,0,6]
windows=[(-8.55,-7.45),(-4.6,-3.1),(-2.9,-1.4),(1.4,2.9),(3.1,4.6)]
def part(name,*meshes):
    items[name+suffix]={(tag,i):m for i,(tag,m) in enumerate(zip(['body','glass','interior','head','tail'],meshes)) if m.f}

def box(m,x,y,z,w,h,d,c,r=0):
    beam(m,V(x,y,z),(w,h,d),c,0 if low else r)
def strip(m,x,y,z,w,h,c):
    box(m,x,y,z,w,h,.08,c)
def body(cab):
    m,g,e,h,t=[Mesh() for _ in range(5)]
    end=8.35 if cab else 8.8
    mid=(end-8.8)/2
    length=end+8.8
    box(m,mid,1.16,0,length,.28,2.8,11)
    profile=[]
    for a in np.linspace(0,pi,13 if low else 41):
        z=1.4*cos(a)
        y=3.4+.4*max(0,1-abs(z/1.4)**3.2)**(1/3.2)
        profile.append((z,y))
    for i,(z,y) in enumerate(profile):
        n=unit(V(0,((y-3.4)/.4)**2.2/.4,copysign(abs(z/1.4)**2.2/1.4,z)))
        k=len(m.p)
        for x in [-8.8,end]:m.point(V(x,y,z),n,uv(3))
        if i:m.quad(k-2,k-1,k+1,k)
    for x in ([-8.8] if cab else [-8.8,end]):
        ring=[V(x,y,z) for z,y in profile]
        m.face(ring if x>0 else ring[::-1],[uv(3)]*len(ring))
    box(m,mid,3.426,0,length,.05,2.68,10)
    for i in [-1,1]:
        z=i*1.36
        strip(m,mid,3.275,z,length,.25,0)
        box(m,mid,3.363,1.414*i,length,.061,.044,5)
        gaps=windows+([(7.46,7.82),(7.99,8.29)] if cab else [(7.45,8.55)])
        for start,stop in [(-8.8,-6.65),(-5.35,-.65),(.65,5.35),(6.65,end)]:
            for y0,y1,c in bands:
                strip(m,(start+stop)/2,(y0+y1)/2,z,stop-start,y1-y0,c)
            prev=start
            for a,b in gaps:
                if a<start or b>stop:continue
                strip(m,(prev+a)/2,2.65,z,a-prev,1,0)
                x=(a+b)/2
                w=b-a
                strip(m,x,3.085,z,w,.13,0)
                box(g,x,2.585,z,w,.87,.016,15)
                if not low:
                    for j in [-1,1]:
                        box(m,x+j*(w/2-.022),2.585,z,.044,.87,.094,4)
                        box(m,x,2.585+j*.414,z,w,.042,.094,4)
                    if w>1:box(m,x,2.581,z,w,.036,.087,5)
                prev=b
            strip(m,(prev+stop)/2,2.65,z,stop-prev,1,0)
        for d in doors:
            box(m,d,3.201,i*1.431,1.57,.055,.094,5)
            if not low:
                for j in [-1,1]:box(m,d+.664*j,2.22,z,.028,1.86,.092,6)
                box(m,d,1.304,1.248*i,1.38,.008,.14,14)
        panel(m,V(5.026,2.682,1.403*i),V(.54*i,0,0),Y*.224,1,6)
        for x,w in [(-7.76,1.54),(-3,4.11),(3,4.11)]+([] if cab else [(7.76,1.54)]):
            box(m,x,1.49,i*1.12,w,.34,.355,6)
            box(m,x,1.692,i*1.051,w,.114,.514,13 if abs(x)>6 else 12,.054)
            box(m,x,1.912,i*1.256,w,.445,.107,13 if abs(x)>6 else 12,.031)
            if low:continue
            box(m,x,3.05,i*1.17,w,.025,.3,5)
            pipe(m,[V(x-w/2,3.3,i*.86),V(x+w/2,3.3,i*.86)],.017,5,10)
            for j in [-1,1]:
                pipe(m,[V(x+j*w/2,1.3,i*.8),V(x+j*w/2,3.3,i*.8),V(x+j*w/2,3.3,i*1.26)],.019,5,10)
            for u in np.linspace(-w*.43,w*.43,3 if w<2 else 7):
                box(m,x+u,3.19,i*.86,.028,.21,.012,0)
                arc(m,V(x+u,3.035,i*.86),.055,.011,14 if w<2 else 0,count=14,k=5)
                box(m,x+u,3.09,i*1.17,.022,.08,.3,5)
        for x in np.arange(-7.89,6.6,1.25) if not low else [0]:
            box(e,x,3.381,i*.594,1.12 if not low else 14,.021,.151,17)
    for sign in ([-1] if cab else [-1,1]):
        x=sign*8.758
        for i in [-1,1]:box(m,x,2.35,i*.908,.084,2.1,.984,0)
        box(m,x,3.24,0,.084,.32,.832,0)
        for i in [-1,1]:box(m,sign*8.9,2.16,i*.485,.2,1.93,.11,9)
        box(m,sign*8.9,3.14,0,.2,.13,1.084,9)
    for j,x in enumerate([-3.92,-2.37,-.62,1.21,3.15]):
        box(m,x,.792,0,1.36,.446,1.864,7,.042)
        if not low:
            for i in [-1,1]:
                for l in range(6):box(m,x,.648+l*.051,.94*i,1.194,.018,.027,8)
    box(m,0,3.91,0,3.2,.34,1.86,3,.091)
    for x in [-5.8,-3.5,3.5,5.6]:box(m,x,3.844,0,.53,.118,.37,6,.04)
    if not low:
        for x in [-.812,.812]:
            lathe(m,x,0,[(4.08,.383),(4.096,.383)],6,36)
            for j in range(5):beam(m,V(x,4.105,(j-2)*.122),(.553,.019,.033),3)
    if not low:
        for i in [-1,1]:
            for y in [3.84,3.9,3.96]:
                box(m,0,y,.939*i,2.7,.018,.022,6)
            for j in range(5):
                x=-4.125+j*1.805
                pipe(m,[V(x,1.117,1.212*i),V(x,.593,1.212*i)],.036,6,16)
            for y in [1.26,3.314]:
                box(m,mid,y,i*1.402,length,.023,.023,5)
            for d in doors:
                for j in [-1,1]:box(m,d+.764*j,3.206,1.427*i,.051,.097,.09,6)
            if cab:
                for x in [7.36,7.92]:box(m,x,2.225,i*1.402,.022,1.848,.016,6)
                box(m,7.815,2.019,i*1.432,.041,.17,.062,5)
    if cab:nose(m,g,h,t)
    part('car-end' if cab else 'car-mid',m,g,e,h,t)

def nose(m,g,h,t):
    # Bow and rake along the original +X cab axis.
    def point(y,z,offset=0):
        q=abs(z/1.4)
        dep=(.45+.06*(1-q*q)-.30*(max(0,y-2.1)/1.7)**1.3-.06*max(0,(1.3-y)/.28)**2)
        return V(8.35+dep*max(0,1-q**4.2)**(1/4.2)+offset,y,z)
    zs=np.linspace(-1.4,1.4,13 if low else 41)
    for y0,y1,c in [(1.02,1.3,0),(1.3,1.78,0),(1.78,2.02,1),(2.02,2.05,0),(2.05,2.09,2),(2.09,2.151,4),(2.151,3.008,15),(3.008,3.38,4),(3.38,3.4,0)]:
        for a,b in zip(zs,zs[1:]):
            dest=g if c==15 and abs((a+b)/2)<1.19 else m
            dest.face([point(y0,a),point(y1,a),point(y1,b),point(y0,b)],[uv(4 if c==15 and dest==m else c)]*4)
    for a,b in zip(zs,zs[1:]):
        for q in np.linspace(0,1,4 if low else 9)[1:]:
            step=1/(3 if low else 8)
            def cap(z,u):
                base=point(3.4,z)
                return V(8.35+(base[0]-8.35)*cos(pi*u/2),3.4+.4*sin(pi*u/2)*max(0,1-abs(z/1.4)**3.2)**(1/3.2),z)
            face=[cap(a,q-step),cap(a,q),cap(b,q),cap(b,q-step)]
            if a==-1.4:face=face[1:]
            if b==1.4:face=face[:-1]
            m.face(face,[uv(3)]*len(face))
    for z in [-1.17,0,1.17]:
        pipe(m,[point(y,z,.01) for y in [2.11,2.54,3.02]],.042,4,8 if low else 18)
    for y in [2.142,3.01]:
        pipe(m,[point(y,z,.014) for z in np.linspace(-1.18,1.18,9 if low else 25)],.035,4,8)
    panel(m,V(8.787,3.176,0),V(0,0,-1.25),Y*.262,0,6)
    for i in [-1,1]:
        if not low:
            pipe(m,[point(2.131,i*.236,.036),point(2.56,i*.717,.044)],.017,9,12)
            pipe(m,[point(2.245,i*.445,.063),point(2.774,i*.894,.065)],.022,9,12)
        for lens,y,c,r in [(h,1.612,17,.104),(t,1.402,18,.071)]:
            p=point(y,i*.969)
            pipe(m,[p-V(.066,0,0),p+V(.056,0,0)],r+.026,4,12 if low else 28)
            pipe(lens,[p+V(.051,0,0),p+V(.079,0,0)],r,c,12 if low else 28)
        box(m,8.611,.831,.794*i,.244,.471,1.012,7,.075)
        if not low:
            pipe(m,[V(8.65,.8,.3*i),V(8.81,.66,.33*i),V(8.87,.5,.345*i)],.025,9,10)
    box(m,8.68,.86,0,.62,.12,.14,8)
    box(m,9.07,.86,0,.24,.26,.3,7,.03)
    box(m,9.195,.86,0,.02,.18,.2,4)
    box(m,9.01,.658,0,.2,.14,.34,8)
    box(m,7.02,2.35,0,.082,2.1,2.62,10)
    for i in [-1,1]:
        box(m,8.355,1.175,.768*i,.795,.194,1.18,0,.189)
    box(m,8.434,1.143,0,.625,.196,2.114,6)
    if not low:
        for y in [1.152,1.222,1.292]:
            box(m,8.851,y,0,.041,.041,1.12,4)
        for z in [-.913,.913]:
            pipe(m,[V(8.809,.607,z),V(8.811,.993,z)],.042,6,14)
    box(m,8.27,1.75,0,.632,.889,2.54,7,.032)
    if not low:
        for i in range(8):
            lathe(m,8.086,.218+i*.09,[(2.194,.032),(2.218,.029)],14 if i==0 else 5,16)
        box(m,7.64,1.73,.68,.5,.18,.55,13,.04)
        box(m,7.394,2.06,.68,.12,.601,.521,13,.03)
        pipe(m,[V(7.64,1.3,.68),V(7.64,1.69,.68)],.081,9,16)

for low in [False,True]:
    suffix='-lod1' if low else ''
    for cab in [True,False]:body(cab)
    for i in [-1,1]:
        m,g=Mesh(),Mesh()
        for y0,y1,c in [(1.29,1.78,0)]+bands[1:]+[(2.15,2.18,0),(3,3.17,0)]:
            box(m,0,(y0+y1)/2,0,.68,y1-y0,.04,c)
        for j in [-1,1]:box(m,j*.285,2.59,0,.11,.82,.04,0)
        box(g,0,2.59,0,.46,.82,.013,15)
        if not low:
            for j in [-1,1]:
                box(m,j*.23,2.59,0,.035,.82,.05,4)
                box(m,0,2.59+j*.409,0,.489,.035,.05,4)
            box(m,-i*.326,2.23,0,.023,1.88,.048,9)
        part('door-left' if i<0 else 'door-right',m,g)
    m=Mesh()
    for i in [-1,1]:
        z=i*.56
        pipe(m,[V(0,0,z+i*u) for u in [-.078,-.054,-.052,.06]],[.46,.46,.43,.43],6,12 if low else 36)
        if not low:
            pipe(m,[V(0,0,z+i*u) for u in [.059,.068,.07,.14]],[.36,.36,.143,.14],7,28)
    pipe(m,[V(0,0,-.88),V(0,0,.88)],.072,8,10 if low else 24)
    part('wheelset',m)
    m=Mesh()
    box(m,0,.7,0,.34,.2,1.62,8)
    for i in [-1,1]:
        box(m,0,.842,.86*i,2.76,.154,.162,8,.037)
        for x in [-1.05,1.05]:
            box(m,x,.58,.86*i,.32,.20,.20,7,.035)
            if not low:
                pipe(m,[V(x,.58,.95*i),V(x,.58,i)],.07,6,20)
                pipe(m,[V(x+.075*cos(a),.677+.12*a/(9*pi),.86*i+.075*sin(a)) for a in np.linspace(0,9*pi,41)],.013,6,6)
    part('bogie',m)
    m=Mesh()
    for i in [-1,1]:
        box(m,0,3.997,.42*i,1.42,.071,.068,7)
        for x in [-.61,.61]:
            lathe(m,x,.42*i,[(3.76,.063),(3.98,.063)],0,12)
        pipe(m,[V(-.5,4.05,.19*i),V(.683,4.46,.18*i),V(-.35,5.06,.13*i)],.036,6,10 if low else 18)
        box(m,-.35+.136*i,5.12,0,.045,.05,1.12,7)
    for y,x,w in [(4.05,-.5,.916),(4.46,.683,.444),(5.06,-.35,.62)]:
        pipe(m,[V(x,y,-w/2),V(x,y,w/2)],.05,6,12)
    box(m,-.35,5.075,0,.33,.05,.38,5)
    if not low:
        for i in [-1,1]:
            for x in [-.61,.61]:
                for j in range(4):lathe(m,x,.42*i,[(3.798+j*.047,.087),(3.815+j*.047,.069)],0,18)
            for x in [-.486,-.214]:
                pipe(m,[V(x,5.12,.542*i),V(x,5.09,.646*i),V(x,5.018,.704*i)],.018,6,12)
        pipe(m,[V(-.6,4.018,.38),V(-.1,4.187,.21)],.039,7,16)
    part('pantograph',m)
    for tag in ['car-end','car-mid']:
        total=sum(n*sum(len(m.f) for m in items[key+suffix].values()) for key,n in [(tag,1),('wheelset',4),('bogie',2),('door-left',6),('door-right',6),('pantograph',1)])
        print('assembled',tag+suffix,total)
        assert total<=(8000 if low else 40000)
save(out/'train.glb',items,[material('train-enamel'),transparent('train-glass',.35),material('lamp-interior',emissiveFactor=[1,.84,.62]),material('lamp-head',emissiveFactor=[1,.93,.68]),material('lamp-tail',emissiveFactor=[.63,.02,.01])],[atlas])
