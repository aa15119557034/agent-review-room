from pathlib import Path
import sys,json,struct
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
swatches(0,'c12e37 e04a42 962838 faf3e5 363e4a 636e73 bcc5c9 a2b9b4 d98b50 975634 ebbe61 518961 79ad53 275d50 e88591 468ba2')
for k in range(2):
    m,e=Mesh(),Mesh()
    rounded(m,V(0,.895,-.0625),(1,1.79,.625),.035,k)
    beam(m,V(0,1.8075,-.0045),(1.03,.045,.785),k,.018)
    rounded(m,V(0,.4375,.3125),(.99,.835,.125),.02,k)
    rounded(m,V(0,1.67,.3125),(.99,.23,.125),.02,k)
    for i in [-1,1]:
        beam(m,V(i*.4775,1.205,.3125),(.035,.7,.125),2)
        for j in range(10):
            beam(m,V(i*.503,.189+j*.021,-.131),(.012,.01,.312),2)
    panel(e,V(0,1.665,.381),V(.91,0,0),Y*.188,k*4)
    beam(m,V(0,1.205,.265),(.922,.7,.024),4)
    for j in range(3):
        y=.858+j*.233
        panel(e,V(0,y+.134,.28),V(.9,0,0),Y*.186,k*4+1+j)
        beam(m,V(0,y+.022,.323),(.92,.044,.102),3 if k else 6)
        for x in np.linspace(-.402,.402,10 if k else 12):
            rounded(m,V(x,y+.021,.376),(.056,.026,.011),.009,4,2)
            beam(e,V(x,y+.021,.383),(.034,.008,.004),15 if j else 1)
    rounded(m,V(.35,.568,.381),(.19,.472,.022),.019,4 if k else 2)
    pipe(m,[V(.35,.741,.39),V(.35,.741,.411)],.038,6,20)
    beam(m,V(.35,.741,.413),(.008,.051,.005),4)
    beam(m,V(.35,.644,.399),(.152,.042,.023),6)
    beam(m,V(.35,.644,.413),(.123,.01,.007),4)
    rounded(m,V(.35,.511,.391),(.124,.083,.036),.016,6,2)
    beam(e,V(.35,.511,.41),(.091,.052,.004),15)
    rounded(m,V(.35,.381,.396),(.113,.059,.027),.014,5,2)
    rounded(m,V(-.13,.18,.38),(.65,.214,.028),.028,6)
    rounded(m,V(-.13,.18,.398),(.603,.167,.015),.022,4)
    beam(m,V(-.13,.283,.408),(.66,.018,.048),6)
    beam(m,V(0,.036,.377),(.97,.065,.02),4)
    for j in range(14):beam(m,V(-.41+j*.043,.066,.394),(.027,.008,.004),2,0)
    if k:
        for j in range(3):beam(m,V(-.128,.442+.071*j,.38),(.545,.031,.011),3,.004,.12)
    else:
        panel(m,V(-.126,.571,.379),V(.573,0,0),Y*.311,8,22)
    for y in [.12,.78,1.72]:beam(m,V(-.492,y,.337),(.027,.093,.043),5)
    pack('vending-'+('b' if k else 'a'),m,e)

m=Mesh()
beam(m,V(0,.08,0),(.823,.16,.442),28,.023)
beam(m,V(0,.76,0),(.76,1.24,.398),7,.023)
beam(m,V(0,1.387,0),(.81,.045,.443),5,.012)
for i in [-1,1]:
    x=.182*i
    rounded(m,V(x,.763,.201),(.355,1.174,.027),.017,24)
    for j in range(8):beam(m,V(x,.235+j*.029,.218),(.276,.013,.025),5)
    for y in [.477,1.113]:
        pipe(m,[V(.347*i,y,.216),V(.347*i,y+.077,.216)],.013,6)
pipe(m,[V(.057,.682,.21),V(.057,.682,.245),V(.057,.835,.245),V(.057,.835,.21)],.011,5)
panel(m,V(-.185,1.09,.216),V(.196,0,0),Y*.126,9)
pack('power-box',m)
m=Mesh()
lathe(m,0,0,[(0,.135),(.092,.126),(.1,.047),(2.72,.039),(2.754,.012)],[24,6,0,2],16)
rounded(m,V(0,2.313,.062),(.382,.756,.054),.048,3)
panel(m,V(0,2.313,.091),V(.352,0,0),Y*.728,10,21)
for y in [.18,1.97,2.64]:lathe(m,0,0,[(y,.052),(y+.038,.052)],6)
pack('hydrant-sign',m)
for k in [0,1]:
    m=Mesh()
    beam(m,V(0,.02,0),(.36,.04,.36),4 if k else 1,.041)
    lathe(m,0,0,[(.04,.143),(.058,.139),(.062,.128),(.215,.101),(.285,.09),(.425,.068),(.515,.053),(.648,.03),(.66,.028),(.66,.018),(.555,.018)],[2,1,1,3,1,3 if k else 1,1,1,1,2],24)
    pack('cone-'+('b' if k else 'a'),m)

m=Mesh()
for i in [-1,1]:
    x=i*1.11
    beam(m,V(x,.05,0),(.45,.1,.45),24,.029)
    lathe(m,x,0,[(.1,.06),(.176,.045),(.19,.025),(1.799,.025)],6)
    beam(m,V(x,1.75,0),(.04,.04,.7),6)
    pipe(m,[V(-1.31,1.78,i*.28),V(1.31,1.78,i*.28)],.016,7)
for j,c in enumerate([3,15,14,25]):
    x=(j-1.5)*.489
    if j in [0,2]:
        arc(m,V(x,1.789,.28),.033,.006,5,start=-pi/2,end=pi,count=14)
        pipe(m,[V(x,1.76,.28),V(x,1.704,.28)],.006,5)
        pipe(m,[V(x-.174,1.62,.28),V(x,1.71,.28),V(x+.174,1.62,.28)],.007,5)
        for i in [-1,1]:
            beam(m,V(x+.171*i,1.555,.3),(.108,.172,.042),c,.008,.61*i)
        arc(m,V(x,1.68,.319),.063,.008,6 if j==0 else 3,start=pi,end=tau,count=12)
    else:
        for i in [-1,1]:beam(m,V(x+i*.135,1.79,.28),(.021,.086,.047),8)
    rows=[]
    for t in np.linspace(0,1,8):
        row=[]
        for u in np.linspace(-1,1,15):
            row.append(V(x+u*(.139 if j%2==0 else .179)+t*t*.022,(1.67-.037*abs(u) if j%2==0 else 1.8)-t*(.57+.16*(j%2))+.011*t*cos(u*6),.307+.025*sin(9*u+j)*t+.092*t*t))
        if rows:
            for l in range(14):
                face=[rows[-1][l],row[l],row[l+1],rows[-1][l+1]]
                for side in [face,[p-V(0,0,.004) for p in face[::-1]]]:
                    m.face(side,[uv(c)]*4,1,[min(1,max(0,((1.67 if j%2==0 else 1.8)-p[1])/.75)) for p in side])
        rows.append(row)
pack('laundry',m)

m=Mesh()
beam(m,V(0,.05,0),(.72,.1,.3),5)
rounded(m,V(0,.38,0),(.8,.56,.28),.018,25)
beam(m,V(0,.675,0),(.82,.03,.3),24)
pipe(m,[V(-.112,.38,.139),V(-.112,.38,.146)],.242,4,44)
for j in range(5):
    a=tau*j/5
    beam(m,V(-.112+.127*cos(a),.38+.127*sin(a),.148),(.175,.063,.012),5,.004,a+.26)
for r in [.061,.091,.121,.151,.181,.211,.24]:
    arc(m,V(-.112,.38,.163),r,.005,24,count=32,k=5)
for a in np.arange(10)*tau/10:
    pipe(m,[V(-.112,.38,.166),V(-.112+.241*cos(a),.38+.241*sin(a),.166)],.005,24,5)
pipe(m,[V(-.112,.38,.14),V(-.112,.38,.18)],.048,25,16)
for j in range(15):beam(m,V(.263,.194+j*.024,.143),(.168,.009,.013),24)
for j in range(2):
    pipe(m,[V(.31,.24+j*.063,-.124),V(.31,.24+j*.063,-.196),V(.31+j*.043,.359,-.254),V(.31+j*.043,1.3,-.254)],.017,24)
beam(m,V(.331,1.31,-.254),(.147,.11,.093),25)
pack('ac-unit',m)
m=Mesh()
rounded(m,V(0,.466,.1),(.28,.32,.16),.042,24)
rounded(m,V(0,.515,.183),(.209,.091,.031),.012,25)
beam(m,V(0,.521,.201),(.166,.044,.009),4)
for i in [-1,1]:
    x=.082*i
    pipe(m,[V(x,.58,.091),V(x,.739,.091),V(.205*i,.739,.091),V(.205*i,0,.091)],.019,5,12)
    lathe(m,x,.091,[(.634,.034),(.675,.034)],6,6)
    beam(m,V(.205*i,.208,.064),(.071,.027,.128),6)
pack('gas-meter',m)
m=Mesh()
beam(m,V(0,.059,.109),(.44,.118,.218),5,.021)
beam(m,V(0,.122,.109),(.41,.014,.197),7,.013)
for j in range(7):beam(m,V(0,.13,.036+.022*j),(.352,.006,.009),5)
beam(m,V(0,.134,.109),(.134,.009,.064),15)
pack('water-box',m)
m=Mesh()
beam(m,V(0,.201,.096),(1.285,.402,.192),5,.012)
for j in range(4):
    x=(j-1.5)*.315
    rounded(m,V(x,.202,.196),(.308,.381,.022),.012,6)
    beam(m,V(x,.322,.213),(.267,.039,.014),4)
    beam(m,V(x,.351,.232),(.281,.013,.069),7)
    panel(m,V(x-.022,.189,.209),V(.154,0,0),Y*.074,11+j)
    pipe(m,[V(x+.091,.111,.204),V(x+.091,.111,.232)],.019,5,16)
    beam(m,V(x+.091,.111,.233),(.005,.022,.004),4)
pack('mailboxes',m)

rng=random.Random(51)
for k,tag in enumerate(['clay','foam','bucket']):
    m,leaf=Mesh(),Mesh()
    if k==1:
        beam(m,V(0,.103,0),(.662,.206,.307),25,.025)
        beam(m,V(0,.209,0),(.612,.011,.263),9,.012)
        for i in [-1,1]:beam(m,V(.337*i,.156,0),(.042,.042,.201),24)
    else:
        lathe(m,0,0,[(0,.111),(.025,.125),(.238,.159),(.24,.173),(.275,.173),(.28,.151),(.245,.141)],[9,8,9,8,8,9] if not k else 15,22)
        lathe(m,0,0,[(.242,.141),(.25,.151)],9,16)
        if k:arc(m,V(0,.233,0),.17,.006,6,start=pi,end=tau)
    for j in range(7 if k==1 else 5):
        x=(j-3)*.088 if k==1 else .069*cos(j*2.5)
        p=V(x,.211 if k==1 else .243,.061*sin(j*2.5))
        q=p+V(rng.uniform(-.059,.059),rng.uniform(.176,.416),rng.uniform(-.06,.06))
        pipe(m,[p,q],[.006,.003],13,5)
        for l in range(9):
            a=l*2.4+j
            base=p+(q-p)*(.14+l*.09)
            d=V(cos(a),0,sin(a))*(.146-.008*l)
            lateral=V(-sin(a),0,cos(a))
            first=len(leaf.p)
            for index in range(7):
                t=index/6
                spread=.031*sin(pi*t)**.78
                height=.045*t+.034*sin(pi*t)
                for edge in [-1,0,1]:
                    point=base+t*d+height*Y+edge*spread*lateral+abs(edge)*spread*.28*Y
                    normal=unit(Y*np.linalg.norm(d)-unit(d)*(.045+.034*pi*cos(pi*t))-.26*edge*lateral)
                    leaf.point(point,normal,uv(11+l%2),.84+.16*t,t)
                if index:
                    n=first+3*index
                    for offset in [0,1]:
                        a=n+offset
                        if index>1:leaf.f.append((a-3,a-2,a+1))
                        if index<6:leaf.f.append((a-3,a+1,a))
        for a in np.arange(6)*tau/6:
            pipe(m,[q,q+V(.025*cos(a),.012,.025*sin(a))],[.007,.013],[14,3,10][j%3],5)
    items['planter-'+tag]={('body',0):m,('leaves',2):leaf}

m=Mesh()
beam(m,V(0,.03,0),(.78,.02,.26),6)
for i in [-1,1]:
    for j in [-1,1]:beam(m,V(i*.36,.35,j*.1),(.02,.62,.02),6)
    for y in [.3,.66]:beam(m,V(0,y,.1*i),(.74,.021,.013),6)
    beam(m,V(0,.05,.125*i),(.78,.04,.012),6)
    beam(m,V(.375*i,.025,0),(.031,.05,.258),5)
for j in range(7):beam(m,V((j-3)*.12,.66,0),(.014,.02,.2),6)
for j,c in enumerate([15,4,14,11,5,22]):
    x=(j-2.5)*.12
    h=.72+.028*cos(j*2)
    lathe(m,x,0,[(.04,.006),(.117,.007),(.125,.015),(h-.104,.034),(h-.09,.031),(h,.047)],c,12)
    for a in np.arange(7)*tau/7:
        v=V(cos(a),0,sin(a))
        pipe(m,[V(x,.143,0)+v*.015,V(x,h-.092,0)+v*.031,V(x,h,0)+v*.047],.003,5,5)
    lathe(m,x,0,[(h-.106,.036),(h-.08,.036)],4)
    pipe(m,[V(x,h,0),V(x,.848,0)],.008,5)
    arc(m,V(x,.848,.041),.041,.01,9,'yz',-pi/2,pi/2,16)
pack('umbrella-rack',m)
m=Mesh()
lathe(m,0,0,[(0,.11),(.012,.112),(.068,.088),(.076,.088),(.078,.078),(.023,.071)],15,32)
for j in range(23):
    x,z=(rng.uniform(-.044,.044),rng.uniform(-.044,.044))
    lathe(m,x,z,[(.023,.009),(.036,.012),(.043,.006)],8+j%2,6)
pack('cat-bowl',m)
m=Mesh()
pipe(m,[V(-.102,.183,0),V(-.102,1.24,0)],.013,8,12)
for j in range(26):
    x=(j-12.5)*.009
    pipe(m,[V(-.102+x*.44,.22,0),V(-.102+x,rng.uniform(0,.012),rng.uniform(-.012,.012))],[.005,.009],10 if j%3 else 8,6)
for y in [.156,.193]:beam(m,V(-.102,y,0),(.161,.018,.042),9)
beam(m,V(.168,.008,0),(.263,.016,.242),15)
for i in [-1,1]:beam(m,V(.168+.126*i,.038,0),(.012,.062,.24),15)
beam(m,V(.168,.044,-.116),(.26,.083,.014),15)
pipe(m,[V(.168,.056,-.116),V(.168,.612,-.116)],.014,6)
arc(m,V(.168,.625,-.116),.027,.009,15)
pack('broom-set',m)
save(out/'street-bits.glb',items,[material('street-enamel'),material('lamp-display',emissiveFactor=[.51,.46,.39]),material('petals-foliage',doubleSided=True)],[atlas])
