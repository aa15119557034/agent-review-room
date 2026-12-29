from parts import *
import json,struct
rng=random.Random(42)
atlas=Image.new('RGB',(2048,2048),'#eee5d4')
normal=Image.new('RGB',atlas.size,(128,128,255))
night=Image.new('RGB',atlas.size)
d,n,e=map(ImageDraw.Draw,(atlas,normal,night))
for i,c in enumerate(['#eee6d8','#d7d2c7','#bb8069','#928778','#f9f6e9','#576062','#c39c74','#989e97']):
    d.rectangle((i*256,0,i*256+255,255),c)
for j in range(1,8):
    for i in range(16):
        x,y=i*128,j*256
        d.rectangle((x,y,x+127,y+255),rng.choice(['#e8dfcf','#d8d5c9','#f2eada']))
        d.rectangle((x+12,y+27,x+115,y+203),'#686461')
        n.rectangle((x+10,y+25,x+118,y+208),(56,152,227))
        n.rectangle((x+16,y+32,x+113,y+199),(184,76,228))
        n.rectangle((x+20,y+36,x+109,y+195),(128,128,255))
        for a,b in [(19,61),(66,109)]:
            d.rectangle((x+a,y+36,x+b,y+193),rng.choice(['#788588','#939e9c','#676e72','#86817b']))
            d.rectangle((x+a,y+36,x+b,y+52),'#535d63')
            d.line((x+a,y+101,x+b,y+101),'#cfc9ba',4)
        if rng.random()<.3:
            for a,b in [(19,61),(66,109)]:
                e.rectangle((x+a,y+36,x+b,y+193),rng.choice(['#ffe1ac','#ffcb87','#c7e5fa']))
night.save(out/'windows-night.png')
specs={'slim':(25.8,25.8,80,3),'slab':(43.6,18.8,44,1),'midrise30':(53.6,20.8,35.5,1),
       'setback':(30.8,30.8,60,3),'landmark':(20.8,20.8,110,4)}
def tower(shape,roof):
    W,D,H,tiers=specs[shape]
    if roof=='billboard':H={'slab':45.8,'midrise30':37.8}.get(shape,H)
    top=H-(7.8 if roof=='billboard' else 5.5)
    parts={}
    def block(name,p,s,col,b=0):
        m=parts.setdefault((name,0),Mesh())
        box(m,p,s,((col+.5)/8,.0625),b)
    block('podium',(0,2.9,0),(W,5.8,D-.32),3,.6)
    for sign in [-1,1]:
        block('podium',(0,3,sign*(D/2-.11)),(W-2,3.6,.22),5)
        for x in np.linspace(-W/2+1,W/2-1,2*round(W/3)+1):
            block('podium',(x,2.9,sign*(D/2-.105)),(.14,5.66,.21),1,.035)
        block('podium',(0,4.6,sign*(D/2-.095)),(W-1,.25,.19),6)
    win=parts['windows',1]=Mesh()
    h0=5.8
    for level in range(tiers):
        h1=top*([1] if tiers==1 else [.6,.83,1] if tiers==3 else [.57,.77,.92,1])[level]
        w,d=(W-3.4)*(1-.132*level),(D-3.4)*(1-.132*level)
        h=h1-h0
        block('body-'+str(level+1),(0,h0+h/2,0),(w,h,d),level%2,.55)
        block('parapet',(0,h1-.24,0),(w+.84,.5,d+.84),4,.48)
        block('crown-band',(0,h1-.84,0),(w+.58,.52,d+.58),2,.36)
        floors=max(1,round((h-1.3)/3.15))
        fh=(h-1.3)/floors
        for side in range(4):
            f=V(sin(side*pi/2),0,cos(side*pi/2))
            right=np.cross(Y,f)
            span,depth=(w,d) if side%2==0 else (d,w)
            bays=round((span-1.6)/2.3)
            bw=(span-1.6)/bays
            for col in range(bays+1):
                c=f*(depth/2+.025)+right*(col-bays*.5)*bw
                if col%3==0 or col==bays:
                    block('pilasters',c+f*.15+Y*(h0+h*.5),(.39,h,.39),2 if col==0 else 4,.05)
                if col==bays:continue
                for row in range(floors):
                    p=c+Y*(h0+row*fh)
                    u,v=rng.randrange(16)/16,rng.randrange(1,8)/8
                    win.face([p,p+right*bw,p+right*bw+Y*fh,p+Y*fh],
                             [(u,v+.125),(u+.0625,v+.125),(u+.0625,v),(u,v)])
                    if side%2==0 and col%5==1:
                        block('pilasters',p+right*bw*.5+f*.55,(bw,.18,1.24),1)
                        block('pilasters',p+right*bw*.5+f*1.08+Y*.43,(bw,.82,.13),7)
        h0=h1
    block('core',(w*.5,H*.5,0),(2.35,H,3.25),2,.24)
    block('roof-detail',(-w*.26,top+1.1,-d*.22),(w*.32,2.2,3.1),7,.23)
    if roof=='tank':
        m=parts['roof-detail',0]
        m.tube([V(0,top+1,0),V(0,H-.38,0),V(0,H,0)],[2.4,2.4,2],16,(.42,.04,.01,.01))
        for x in [-1,1]:
            for z in [-1,1]:block('roof-detail',(x,top+.52,z),(.42,1.1,.42),5)
    else:
        block('roof-detail',(0,H-2.65,0),(8,5.3,.5),5)
        for x in [-3,0,3]:block('roof-detail',(x,top+1.35,0),(.34,2.8,.34),3)
        for x in range(-3,4):block('roof-detail',(x,H-2.5,.29),(.62,1+cos(x)*.8,.14),6)
    name='skyline-tower-'+shape+'-'+roof
    path=out/(name+'.glb')
    save(path,{name:parts},[material('masonry'),material('window-grid',normalTexture=dict(index=1))],[atlas,normal])
    # Match legacy exact node names.
    buf=path.read_bytes()
    length=struct.unpack_from('<I',buf,12)[0]
    doc=json.loads(buf[20:20+length])
    for o in doc['nodes'][1:]:o['name']=o['name'].removeprefix(name+'-')
    j=json.dumps(doc,separators=(',',':')).encode()
    j+=b' '*(-len(j)%4)
    tail=buf[20+length:]
    path.write_bytes(struct.pack('<4sIII4s',b'glTF',2,20+len(j)+len(tail),len(j),b'JSON')+j+tail)
for shape in specs:
    for roof in ['tank','billboard']:tower(shape,roof)
