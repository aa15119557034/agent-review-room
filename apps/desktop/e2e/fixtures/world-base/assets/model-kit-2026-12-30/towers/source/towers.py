from parts import *
import json,struct
rng=random.Random(42)
atlas=Image.new('RGB',(2048,2048),'#eee5d4')
normal=Image.new('RGB',atlas.size,(128,128,255))
night=Image.new('RGB',atlas.size)
d,n,e=map(ImageDraw.Draw,(atlas,normal,night))
for i,c in enumerate(['#eee6d8','#b2cfcb','#ce8264','#956749','#f9f6e9','#294953','#e6b572','#719890']):
    d.rectangle((i*256,0,i*256+255,255),c)
    for x in range(i*256+32,i*256+254,64):
        n.line((x,0,x,255),(86,128,240),3)
        n.line((x+3,0,x+3,255),(180,128,240),3)
    for y in range(32,255,64):
        n.line((i*256,y,i*256+255,y),(128,88,240),3)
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
        if j==7:
            d.rectangle((x,y,x+127,y+255),rng.choice(['#477675','#5f9596','#669897','#497f81']))
            d.rectangle((x+2,y+2,x+125,y+252),outline='#a2c4bb',width=4)
            d.rectangle((x+4,y+208,x+123,y+246),'#306066')
            n.rectangle((x,y,x+127,y+255),(128,128,255))
            n.line((x+6,y,x+6,y+255),(164,128,246),4)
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
        start=len(m.p)
        box(m,p,s,((col+.5)/8,.0625),b)
        if name.startswith('body') or name=='podium':
            for i in range(start,len(m.p)):
                x,y,z=(m.p[i]-p)/s
                m.uv[i]=((col+.5+.9*(x if abs(m.n[i][2])>.5 else z))/8,(.5-.92*y)/8)
    block('podium',(0,2.9,0),(W,5.8,D-.32),{'landmark':5,'midrise30':1,'slim':0,'slab':6,'setback':3}[shape],.6)
    for sign in [-1,1]:
        block('podium',(0,3,sign*(D/2-.11)),(W-2,3.6,.22),5)
        for x in np.linspace(-W/2+1,W/2-1,2*round(W/3)+1):
            block('podium',(x,2.9,sign*(D/2-.105)),(.14,5.66,.21),1,.035)
        block('podium',(0,4.6,sign*(D/2-.095)),(W-1,.25,.19),6)
    win=parts['windows',1]=Mesh()
    tone={'slim':0,'slab':6,'setback':2,'midrise30':4,'landmark':1}[shape]
    h0=5.8
    for level in range(tiers):
        h1=top*([1] if tiers==1 else [.6,.83,1] if tiers==3 else [.57,.77,.92,1])[level]
        w,d=(W-3.4)*(1-.132*level),(D-3.4)*(1-.132*level)
        h=h1-h0
        block('body-'+str(level+1),(0,h0+h/2,0),(w,h,d),tone,.55)
        block('parapet',(0,h1-.24,0),(w+.84,.5,d+.84),4,.48)
        block('crown-band',(0,h1-.84,0),(w+.58,.52,d+.58),5 if shape=='landmark' else tone,.36)
        floors=max(1,round((h-1.3)/3.15))
        fh=(h-1.3)/floors
        for side in range(4):
            f=V(sin(side*pi/2),0,cos(side*pi/2))
            right=np.cross(Y,f)
            span,depth=(w,d) if side%2==0 else (d,w)
            bays=round((span-1.6)/(1.6 if shape=='setback' else 2.3))
            bw=(span-1.6)/bays
            for col in range(bays+1):
                c=f*(depth/2+.025)+right*(col-bays*.5)*bw
                if col%(1 if shape=='landmark' else 4)==0 or col==bays:
                    block('pilasters',c+f*.15+Y*(h0+h*.5),(.29,h,.4),tone if shape!='setback' else 3,.035)
                if col==bays:continue
                for row in range(floors):
                    p=c+Y*(h0+row*fh)
                    u,v=rng.randrange(16)/16,(.875 if shape=='landmark' else rng.randrange(1,7)/8)
                    if shape=='setback':
                        p+=right*bw*.18
                    dw=bw*(.64 if shape=='setback' else 1)
                    win.face([p,p+right*dw,p+right*dw+Y*fh,p+Y*fh],
                             [(u,v+.125),(u+.0625,v+.125),(u+.0625,v),(u,v)])
                    if shape=='slim' and side%2==0 and col%3!=0:
                        block('pilasters',p+right*bw*.5+f*.55,(bw,.18,1.24),1)
                        block('pilasters',p+right*bw*.5+f*1.08+Y*.43,(bw,.82,.13),7)
            if shape=='slab' and side%2==0:
                for row in range(floors):
                    p=f*(depth/2+.65)+Y*(h0+row*fh)
                    block('pilasters',p,(span,.19,1.46),4)
                    block('pilasters',p+f*.65+Y*.52,(span,.99,.14),0)
        h0=h1
    if shape=='landmark':
        for side in [-1,1]:
            for i in range(7):
                high=H-.42*abs(i-3)
                block('core',((i-3)*1.45,(top+high)/2,side*(d*.5-.3)),(.32,high-top,.42),1)
        block('core',(0,top+2,0),(w-.6,4,d-.6),5,.16)
    elif shape=='midrise30':
        block('core',(-W*.28,top*.5,d*.5+.5),(7,top,1.36),1,.09)
        for sx,sy in [(4,1.25),(1.25,4)]:
            block('core',(-W*.28,top-4,d*.5+1.23),(sx,sy,.18),4)
        for y in np.arange(7,top,6):
            block('pilasters',(0,y,0),(w+1.6,.66,d+1.8),1)
    elif shape=='slab':
        for s in [-1,1]:
            block('core',(s*(w*.5-.9),top*.51,0),(4.1,top*1.02,d+3),0,.32)
    else:
        block('core',(w*.5,top*.5,0),(2.35,top,3.25),tone,.24)
    for y in np.arange(32,top,31):
        tier=sum(y>top*t for t in ([.57,.77,.92] if tiers==4 else [.6,.83] if tiers==3 else []))
        level_width=(W-3.4)*(1-.132*tier)
        block('parapet',(0,y,0),(level_width+.72,.64,min(D-1,level_width+.72)),tone)

    block('roof-detail',(-w*.26,top+1.1,-d*.22),(w*.32,2.2,3.1),7,.23)
    for i in range(3):
        p=(i-1)*2.5
        block('roof-detail',(p,top+.68,d*.32),(2,1.36,1.2),7,.06)
        for k in range(4):
            block('roof-detail',(p,top+.22+k*.27,d*.32+.615),(1.8,.09,.08),5)
    if shape=='slim':
        for y in np.arange(7,top*.59,3.2):
            for sign in [-1,1]:
                block('pilasters',(sign*(W/2-1.58),y,0),(.58,.79,1.34),0,.065)
                block('pilasters',(sign*(W/2-1.27),y,0),(.07,.49,.94),5)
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
    save(path,{name:parts},[material('masonry',normalTexture=dict(index=1)),material('window-grid',normalTexture=dict(index=1))],[atlas,normal])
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
