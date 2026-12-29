from shop import *
out=Path(__file__).resolve().parents[1]
rng=random.Random(75)
rand=rng.uniform
items={}
def begin(name):
    global body,leaves
    body,leaves=Mesh(),Mesh()
    items[name]={('body',0):body,('leaves',1):leaves}
def bloom(p,c,count=7,size=.026):
    normal=unit(V(rand(-.55,.55),rand(.2,1),rand(.32,1)))
    u,v=frame(normal)
    for j in range(count):
        a=j*2.4
        ax=u*cos(a)+v*sin(a)
        side=np.cross(normal,ax)
        r=size*(1-.47*j/count)
        tip=p+r*ax+normal*size*(.18+.59*j/count)
        mid=p*.27+tip*.73-normal*.004
        pts=[p,mid-side*r*.46,tip-side*r*.25,tip+side*r*.25,mid+side*r*.46]
        leaves.face(pts,[uv(c if j%4 or c!=16 else 17)]*5,.8+.2*j/count,[0,.6,1,1,.6])
    blade(leaves,p,normal*size*.84,.005,23,.002)
def oval(p,d,w,c):
    # Two folded half blades with a broad shoulder and a short point.
    side=unit(np.cross(d,V(.14,.08,1)))*w
    ridge=p+.52*d+V(0,0,.003)
    for sign in (-1,1):
        pts=[ridge,p,p+.3*d+sign*.92*side,p+.67*d+sign*side,p+d]
        leaves.face(pts,[uv(c)]*5,.96,[.55,0,.3,.7,1])

def compound(p,a):
    axis=unit(V(cos(a),sin(a),rand(.23,.88)))
    side=unit(np.cross(axis,V(0,0,1)))
    q=p+axis*.072
    pipe(body,[p,q],.0014,12,3)
    for j in range(2):
        for sign in [-1,1]:
            d=unit(axis*.56+side*sign+V(0,0,rand(-.24,.33)))
            oval(p+axis*(.019+.026*j),d*rand(.033,.046),.013,12+j)
    oval(q,axis*.048,.016,14)

def plant(p,h,r,c,count=8):
    for j in range(count):
        a=j*2.4
        tip=p+V(cos(a)*r*rand(.28,1),h*rand(.61,1),sin(a)*r*rand(.3,1))
        pipe(body,[p,tip],.0028,12,4)
        for l in range(5):
            origin=p+(tip-p)*(.2+.15*l)
            b=a+l*2.4
            oval(origin,V(.043*cos(b),rand(.012,.041),.044*sin(b)),.017,12+l%3)
        if c:bloom(tip,c,[9,14,6,5,11][c%5],.021+.003*(c%4))
def pot(p,r,h,c):
    pipe(body,[p,p+Y*h*.87,p+Y*h],[r*.69,r,r],c,16)
    arc(body,p+Y*h*.95,r,.009,2 if c==9 else 7,'xz')
    pipe(body,[p+Y*h,p+Y*(h+.004)],r*.94,0,16)
begin('trellis-rose')
for x in np.linspace(-1.17,1.17,12):
    beam(body,(x,1.1,.033),(.06,2.2,.066),2)
for h in np.linspace(.08,2.16,10):
    beam(body,(0,h,.083),(2.4,.064,.042),1)
for j in range(12):
    x=[-.74,.03,.72][j%3]
    end=[1.02,-.91,-.72,-.87,.95,.52,.13,-.4,.15,.72,.31,-1.04][j]
    path=[]
    for i in range(21-j%4):
        t=i/20
        path.append(V(x+(end-x)*t+.19*sin(t*9+j)*sin(pi*t),t*2.09,.128+.023*sin(t*14+j)))
    pipe(body,path,np.linspace(.016,.003,len(path)),12,6)
    for i,p in enumerate(path[2:]):
        for k in range(1+(i>3)+(i>8)+(i>12)):
            compound(p,rand(-.4,3.7))
        if rng.random()<.08+.035*i:
            tip=p+V(rand(-.07,.07),.036,.09)
            pipe(body,[p,tip],.003,13,4)
            for angle in [0,2.1,4.2]:
                end=tip+V(cos(angle)*.034,sin(angle)*.035,.012)
                pipe(body,[tip,end],.002,13,4)
                bloom(end,rng.choice([16,17,18]),15,.029)
for i in range(5):
    begin('cut-flower-'+str(i+1))
    pot(V(0,0,0),.15,.34,6)
    arc(body,V(0,.27,0),.144,.005,5,'xy',0,pi)
    for j in range([18,17,9,10,16][i]):
        a=j*2.4
        p=V(.065*cos(a),.34,.065*sin(a))
        tip=p+V(.122*cos(a),rand(.24,.37)+.04*i,.122*sin(a))
        pipe(body,[p,tip],.003,13,4)
        for k in range(9 if i==4 else 3):
            q=p+(tip-p)*(.14+k*(.104 if i==4 else .22))
            b=a+2.4*k
            oval(q,V(.05*cos(b),.02,.05*sin(b)),.024 if i==4 else .015,13 if i!=4 else 20)
        if i==0:
            for k in range(6):
                b=k*tau/6
                v=V(cos(b),0,sin(b))
                u=np.cross(Y,v)
                leaves.face([tip,tip+.03*v-.021*u+Y*.036,tip+.02*v+Y*.069,
                             tip+.03*v+.021*u+Y*.036],[uv(16+k%2)]*4,1,[0,.6,1,.6])
        elif i==1:
            for k in range(9):
                q=tip+V(rand(-.058,.058),rand(0,.061),rand(-.06,.06))
                pipe(body,[tip,q],.001,13,3)
                bloom(q,19,4,.009)
        elif i==2:
            normal=unit(V(.25*cos(a),.54,1))
            u,v=frame(normal)
            for k in range(18):
                angle=k*tau/18
                axis=u*sin(angle)+v*cos(angle)
                side=np.cross(normal,axis)
                leaves.face([tip,tip+.054*axis-.014*side,tip+.084*axis+normal*.008,
                             tip+.054*axis+.014*side],[uv(23 if k%3 else 10)]*4,.98,[0,.7,1,.7])
            pipe(body,[tip,tip+normal*.017],.032,0,14)
        elif i==3:
            for k in range(20):
                q=tip+V(.056*cos(k*2.4),rand(.006,.055),.054*sin(k*2.4))
                pipe(body,[tip,q],.0015,13,3)
                bloom(q,22 if k%4 else 19,4,.026)
begin('steps')
for j in range(3):
    h,z=.17+j*.24,.68-.26*j
    beam(body,(0,h,z),(1.24,.04,.26),2)
    for x in [-.54,.54]:beam(body,(x,h/2,z),(.064,h,.065),1)
    for i in range(4):
        p=V((i-1.5)*.29,h+.02,z)
        pot(p,.092,.145,9)
        plant(p+Y*.145,.16,.088,[18,23,17,22][(i+j)%4],6)
for j in range(2):
    begin('window-box-'+str(j))
    beam(body,(0,.18,.2),(1.18,.36,.38),9,.03)
    beam(body,(0,.36,.2),(1.2,.06,.4),8,.024)
    beam(body,(0,.392,.2),(1.15,.016,.35),0)
    for x in np.linspace(-.47,.47,8):plant(V(x,.4,.2),.25,.127,[19,22][j],8)
    begin('shrub-'+str(j))
    pot(V(0,0,0),.245,.37,9)
    for i in range(10):plant(V(.12*cos(i),.37,.12*sin(i)),.44+j*.18,.24,None,12)
arm=Image.new('RGB',atlas.size,(255,193,0))
ImageDraw.Draw(arm).rectangle((384,0,447,63),(255,88,205))
hardware=material('cedar-tin-clay')
hardware['pbrMetallicRoughness'].update(metallicFactor=1,roughnessFactor=1,metallicRoughnessTexture=dict(index=1))
save(out/'florist.glb',items,[hardware,material('petals',doubleSided=True)],[atlas,arm])
