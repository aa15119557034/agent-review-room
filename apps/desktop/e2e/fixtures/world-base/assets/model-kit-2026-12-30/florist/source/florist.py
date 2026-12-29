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
def plant(p,h,r,c,count=8):
    for j in range(count):
        a=j*2.4
        tip=p+V(cos(a)*r*rand(.28,1),h*rand(.61,1),sin(a)*r*rand(.3,1))
        pipe(body,[p,tip],.0028,12,4)
        for l in range(5):
            origin=p+(tip-p)*(.2+.15*l)
            b=a+l*2.4
            blade(leaves,origin,V(.062*cos(b),rand(.012,.074),.066*sin(b)),.018,12+l%3)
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
for j in range(9):
    x=(j-4)*.25
    path=[V(x+.105*sin(i*.7+j),i*.108,.136+.025*sin(i*.45)) for i in range(20-abs(4-j)%3)]
    pipe(body,path,np.linspace(.016,.003,len(path)),12,6)
    for i,p in enumerate(path[2:]):
        for a in [i,i+2.1,i+4.2,i+.7,i+3.1,i+5.2]:
            blade(leaves,p,V(.085*cos(a),.075*sin(a),rand(.028,.085)),.024,12+i%3)
        if rng.random()<.92:
            tip=p+V(rand(-.07,.07),.036,.09)
            pipe(body,[p,tip],.003,13,4)
            for angle in [0,2.1,4.2]:
                end=tip+V(cos(angle)*.034,sin(angle)*.035,.012)
                pipe(body,[tip,end],.002,13,4)
                bloom(end,rng.choice([16,17,18]),15,.029)
for i,c in enumerate([17,23,22,19,9]):
    begin('cut-flower-'+str(i+1))
    pot(V(0,0,0),.15,.34,6)
    arc(body,V(0,.27,0),.144,.005,5,'xy',0,pi)
    plant(V(0,.34,0),.28+.04*i,.21,c,22)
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
save(out/'florist.glb',items,[material('cedar-tin-clay'),material('petals',doubleSided=True)],[atlas])
