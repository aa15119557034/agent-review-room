from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'florist/source'))
from shop import *
out=Path(__file__).resolve().parents[1]
items={}

def new(name):
    global m
    m=Mesh()
    items[name]={('body',0):m}
for name,c in [('teal',20),('cherry',8)]:
    new('cycle-'+name)
    for x in [-.56,.56]:
        p=V(x,.34,0)
        arc(m,p,.318,.022,4,count=48,k=10)
        arc(m,p,.292,.011,6,count=40)
        pipe(m,[p-V(0,0,.068),p+V(0,0,.068)],.023,5)
        for i in range(28):
            a=tau*i/28
            pipe(m,[p+V(0,0,.022*(-1)**i),p+.292*V(cos(a),sin(a),0)],.0017,6,4)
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
        pipe(m,[neck,V(.365,1,0),V(.36,1.02,.18*s),V(.235,1,.255*s)],.012,6)
        pipe(m,[V(.32,1.014,.205*s),V(.235,1,.255*s)],.019,0)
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
    beam(m,(.655,.72,0),(.29,.022,.32),2)
    for y in [.74,.83,.94]:
        for s in [-1,1]:
            pipe(m,[V(.51,y,s*.16),V(.8,y,s*.16)],.007,1)
            pipe(m,[V(.51 if s<0 else .8,y,-.16),V(.51 if s<0 else .8,y,.16)],.007,1)
    for s in [-1,1]:
        for i in range(9):
            for x,z in [(.51+i*.03625,.16*s),(.655+s*.145,-.16+i*.04)]:
                pipe(m,[V(x,.72,z),V(x,.94,z)],.004,2,5)
for j,c in enumerate([20,8,21]):
    new('board-'+str(j))
    for s in [-1,1]:
        for x in [-.273,.273]:
            pipe(m,[V(x,.007,s*.24),V(x,.97,s*.018)],.027,2,8)
        beam(m,(0,.95,s*.02),(.6,.07,.044),1)
        beam(m,(0,.16,s*.205),(.59,.055,.043),1)
    pipe(m,[V(-.3,.97,0),V(.3,.97,0)],.03,5)
    for x in [-.265,.265]:
        pipe(m,[V(x,.31,-.17),V(x,.31,.17)],.009,6)
    face=items['board-'+str(j)]['sign',1]=Mesh()
    x,y=j*160,224
    draw.rectangle((x,y,x+159,y+159),'#'+colors[c])
    draw.rounded_rectangle((x+6,y+6,x+152,y+152),9,outline='#fff1cd',width=3)
    # Hand-drawn katakana: カフェ / ケーキ / ソラ
    strokes={
        'カ':[[2,8,24,8,21,27,16,26],[13,1,11,14,7,22,2,27]],
        'フ':[[1,5,25,5,21,16,14,23,6,27]],
        'ェ':[[6,12,22,12],[14,12,14,25],[3,25,25,25]],
        'ケ':[[9,1,6,10,1,16],[6,9,26,9],[18,9,16,20,9,27]],
        'ー':[[2,14,26,14]],
        'キ':[[2,8,24,6],[2,18,26,16],[11,1,16,27]],
        'ソ':[[3,4,8,14],[24,3,21,14,15,22,6,27]],
        'ラ':[[5,3,23,3],[2,11,25,11,20,21,11,27]]}
    word=['カフェ','ケーキ','ソラ'][j]
    for k,glyph in enumerate(word):
        for line in strokes[glyph]:
            draw.line([(x+80-19*len(word)+38*k+line[l],y+22+line[l+1]) for l in range(0,len(line),2)],'#fff5cf',3)
    if j==0:
        for k in range(3):
            h=y+73+24*k
            draw.line((x+23,h,x+72+k*6,h-2),'#fff7cc',3)
            draw.text((x+98,h-10),str(320+k*60),'#fff7cc',font_size=17)
    elif j==1:
        draw.polygon([(x+28,y+97),(x+112,y+74),(x+132,y+92),(x+132,y+130),(x+28,y+130)],'#ffe5ad')
        draw.line((x+28,y+111,x+132,y+108),'#ce5a53',6)
        draw.ellipse((x+77,y+61,x+96,y+82),'#ffaba0')
    else:
        draw.polygon([(x+23,y+88),(x+86,y+88),(x+86,y+64),(x+139,y+99),(x+86,y+136),(x+86,y+111),(x+23,y+111)],'#ffdb77')
    face.face([V(-.26,.16,.218),V(.26,.16,.218),V(.26,.95,.034),V(-.26,.95,.034)],
              [((x+a)/512,(y+b)/512) for a,b in [(1,159),(159,159),(159,1),(1,1)]])
new('recycling')
for i,c in enumerate([20,8,10]):
    x=(i-1)*.48
    beam(m,(x,.41,0),(.45,.82,.43),7,.045)
    beam(m,(x,.82,0),(.47,.087,.45),c,.03)
    beam(m,(x,.665,.219),(.32,.135,.017),4,.008)
    beam(m,(x,.42,.222),(.21,.18,.02),c)
    pipe(m,[V(x-.11,.82,-.23),V(x+.11,.82,-.23)],.027,5)
def plank(center,size):
    x,y,z=np.array(size)/2
    rings=[]
    b=.004
    for level,inset in [(-y,b),(-y+b,0),(y-b,0),(y,b)]:
        w,d=x-inset,z-inset
        rings.append([center+V(a,level,c) for a,c in
                      [(-w+b,-d),(w-b,-d),(w,-d+b),(w,d-b),(w-b,d),(-w+b,d),(-w,d-b),(-w,-d+b)]])
    m.face(rings[0],[uv(2)]*8,.62)
    m.face(rings[-1][::-1],[uv(2)]*8)
    for lo,hi in zip(rings,rings[1:]):
        for i in range(8):
            m.face([lo[i-1],hi[i-1],hi[i],lo[i]],[uv(2)]*4,.93)
for typ,w,h in [('chair',.44,.46),('table',.91,.71)]:
    new('folding-'+typ)
    for j in range(6):plank(V(0,h,(j-2.5)*w/6),(w,.032,w/6-.006))
    for sign in [-1,1]:
        x=sign*w*.39
        beam(m,(x,h-.026,0),(.034,.032,w*.97),5)
        for s in [-1,1]:
            pipe(m,[V(x,.01,s*w*.38),V(x,h,-s*w*.38)],.016,5)
        pipe(m,[V(x-.026,h/2,0),V(x+.026,h/2,0)],.029,6)
        if typ=='chair':pipe(m,[V(x,h,-.16),V(x,.91,-.24)],.015,5)
    if typ=='chair':
        for y in [.735,.84]:plank(V(0,y,-.216),(w,.084,.044))
for j,c in enumerate([20,2,13]):
    new(['milk-crate','carton','beer-crate'][j])
    beam(m,(0,.018,0),(.52,.036,.37),c)
    if j==1:
        beam(m,(0,.19,0),(.515,.33,.36),2)
        beam(m,(0,.354,0),(.07,.007,.36),3)
        beam(m,(0,.18,.181),(.16,.105,.006),11)
        continue
    for s in [-1,1]:
        for i in range(8):
            beam(m,((i-3.5)*.07,.148,s*.17),(.023,.28,.023),c)
            beam(m,(s*.245,.148,(i-3.5)*.048),(.023,.28,.023),c)
        for h in [.08,.17,.28]:
            beam(m,(0,h,s*.17),(.52,.035,.027),c)
            beam(m,(s*.245,h,0),(.027,.035,.37),c)
    if j==2:
        for x in [-.18,-.06,.06,.18]:
            for z in [-.106,0,.106]:
                p=V(x,.036,z)
                pipe(m,[p,p+Y*.18,p+Y*.22,p+Y*.3],[.045,.045,.021,.021],12)
                pipe(m,[p+Y*.3,p+Y*.315],.023,10)
new('barrel')
pipe(m,[Y*h for h in [0,.16,.34,.52,.68]],[.245,.282,.296,.282,.245],1,24)
for y,r in [(.07,.263),(.54,.28),(.65,.254)]:arc(m,Y*y,r,.014,5,'xz')
for a in np.arange(20)*tau/20:
    p=V(sin(a),0,cos(a))
    pipe(m,[Y*h+p*r for h,r in [(0,.245),(.16,.282),(.34,.296),(.52,.282),(.68,.245)]],.005,0,4)
save(out/'street-props.glb',items,[material('shop-hardware'),material('sign-face',doubleSided=True)],[atlas])
