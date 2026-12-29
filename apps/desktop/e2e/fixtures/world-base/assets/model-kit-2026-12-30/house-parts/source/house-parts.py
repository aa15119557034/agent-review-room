from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'shrine/source'))
from craft import *
out=Path(__file__).resolve().parents[1]

def lamp(m,g,x,y,z):
    beam(m,V(x,y,z),(.124,.22,.056),26,.009)
    beam(g,V(x,y,z+.052),(.104,.173,.064),31,.012)
    for j in [-1,1]:
        beam(m,V(x,y+j*.091,z+.046),(.136,.018,.105),26,.01)
        beam(m,V(x+j*.045,y,z+.083),(.009,.182,.011),26)

for tag,w,c in [('a',2.1,10),('b',1.88,26)]:
    m,v,g=Mesh(),Mesh(),Mesh()
    for j in range(2):
        for k in range(5):
            beam(m,V((k-2)*w/5,.064+.128*j,.55-.116*j),(w/5-.002,.128,1.1-.232*j),24+j,.008)
    beam(m,V(0,2.34,.537),(w,.118,1.074),22,.012)
    for j in range(9):
        beam(m,V((j-4)*w/9,2.386,.546),(w/9-.002,.026,1.092),c)
    beam(m,V(0,2.3625,1.068),(w,.075,.064),c)
    for i in [-1,1]:
        x=i*(w/2-.096)
        beam(m,V(x,1.257,.79),(.092,2.05,.108),c,.009)
        for y in [.333,2.22]:
            beam(m,V(x,y,.79),(.122,.14,.132),28)
        beam(m,V(x,1.27,.086),(.113,2.036,.163),c)
        beam(m,V(i*(w/2-.35),2.195,.827),(.43,.05,.093),c,.004,i*.41)
    beam(m,V(0,1.262,.02),(w-.24,2.012,.04),25)
    for y in [.279,2.235]:
        beam(m,V(0,y,.106),(w-.22,.044,.139),27)
    if tag=='a':
        for i in [-1,1]:
            x=i*.363
            z=.086+.022*i
            beam(m,V(x,1.26,z),(.727,1.93,.043),11)
            beam(v,V(x,1.485,z+.031),(.66,1.39,.016),30)
            for j in range(11):
                beam(m,V(x+.067*(j-5),1.26,z+.048),(.022,1.933,.033),10)
            for y in [.362,.747,1.165,1.587,1.998,2.191]:
                beam(m,V(x,y,z+.05),(.724,.044,.047),10)
            beam(m,V(i*.034,1.223,z+.079),(.035,.201,.028),14)
    else:
        for i in range(9):
            beam(m,V((i-4)*.104,1.26,.074),(.102,1.912,.063),11 if i%3 else 23)
        beam(m,V(-.244,1.354,.117),(.147,1.575,.046),26)
        beam(v,V(-.244,1.354,.148),(.099,1.531,.021),30)
        for y in [1.05,1.56]:beam(m,V(.354,y,.164),(.046,.036,.121),26)
        pipe(m,[V(.354,.981,.219),V(.354,1.625,.219)],.016,26,12)
    lamp(m,g,w/2-.096,1.94,.861)
    for j in range(11):
        beam(m,V((j-5)*w/12,2.268,.528),(.046,.037,1.024),23)
    if tag=='b':
        for k in [-1,1]:
            for j in range(4):
                beam(m,V(k*(.509+.057*j),1.257,.085),(.023,1.97,.044),26)
    beam(m,V(0,.26,.527),(.61,.008,.314),28,.024)
    for k in range(13):beam(m,V(0,.265,.527+.021*(k-6)),(.561,.003,.009),27,.003)
    for y,z in [(.123,1.087),(.251,.855)]:
        beam(m,V(0,y,z),(w-.02,.009,.024),27)
    pack('porch-'+tag,m,v,g)

for i,tag in enumerate('ab'):
    m,g=Mesh(),Mesh()
    w=.42+.06*i
    if i:
        beam(m,V(0,.669,0),(w,1.338,.352),25,.018)
        for j in range(4):
            beam(m,V(-.18+j*.12,.34,.181),(.108,.642,.027),23)
        for k in [-1,1]:
            beam(m,V(.224*k,.653,.173),(.03,1.306,.051),26)
    else:
        for j in range(7):
            beam(m,V(0,.095+j*.19,0),(w,.19,.352),24,.012)
            beam(m,V(0,.187+j*.19,.176),(w-.026,.006,.002),27,0)
    beam(m,V(0,1.363,0),(w+.04,.074,.392),26 if i else 28,.013)
    beam(m,V(0,.793,.199),(.37,.278,.114),26 if i else 23,.015)
    beam(m,V(0,.843,.265),(.319,.035,.017),6)
    beam(m,V(0,.885,.278),(.344,.026,.063),27)
    pipe(m,[V(0,.721,.251),V(0,.721,.267)],.017,14,12)
    beam(m,V(-.076,1.042,.187),(.202,.127,.028),23)
    plaque(m,-.076,1.042,.202,.19,.114,i,22)
    beam(m,V(.115,1.07,.195),(.081,.153,.046),28)
    pipe(m,[V(.115,1.035,.216),V(.115,1.035,.228)],.019,15,16)
    for j in range(4):beam(m,V(.115,1.083+j*.012,.219),(.057,.004,.004),6,0)
    if i:
        beam(g,V(0,1.251,.189),(.354,.072,.047),31)
        for k in [-1,1]:beam(m,V(0,1.251+.045*k,.195),(.384,.019,.08),26)
    else:lamp(m,g,0,1.246,.196)
    pack('gatepost-'+tag,m,Mesh(),g)

for name,w,h in [('gate-a',.9,1.15),('balcony-rail',1,1.1)]:
    m=Mesh()
    for i in [-1,1]:
        beam(m,V(i*(w/2-.023),h/2,0),(.046,h,.057),26)
    for y in [.089,h-.18,h-.025]:beam(m,V(0,y,0),(w,.05,.066),26)
    for j in range(11):
        beam(m,V(w*(j-5)/12,h*.512,0),(.019,h-.113,.026),26)
    if name=='gate-a':
        for y in [.18,.96]:lathe(m,-.418,.036,[(y,.022),(y+.106,.022)],28)
        beam(m,V(.402,.813,.039),(.075,.147,.033),28)
        for j in range(10):
            x=(j-4.5)*.075
            for sign in [-1,1]:
                beam(m,V(x,1.032,0),(.013,.133,.022),26,.002,sign*.57)
        beam(m,V(.348,.84,.076),(.138,.029,.055),27)
    pack(name,m)

for tag in ['block','tile']:
    for end in [False,True]:
        m=Mesh()
        w=.144 if end else 2
        if tag=='block':
            for j in range(5):
                if end:
                    beam(m,V(0,.104+j*.208,0),(w,.208,.116),24,.008)
                    continue
                for k in range(5):
                    x=(k-2)*.4
                    y=.104+.208*j
                    if j!=3:
                        beam(m,V(x,y,0),(.4,.208,.112),24,.005)
                        beam(m,V(x,y-.1,0),(.4,.008,.113),27,0)
                    else:
                        for i in [-1,1]:
                            beam(m,V(x+i*.189,y,0),(.022,.2,.112),24)
                            beam(m,V(x,y+i*.094,0),(.4,.02,.112),24)
                            for a in [-1,1]:
                                beam(m,V(x+.086*i,y+.04*a,0),(.194,.025,.103),24,.003,-i*a*.43)
            beam(m,V(0,1.07,0),(w,.06,.12),28,0)
        else:
            beam(m,V(0,.515,0),(w-.002 if end else w,1.03,.092),25,.004 if end else 0)
            for y,c in [(.062,24),(.19,22),(.991,23)]:
                beam(m,V(0,y,0),(w,.124 if y<.2 else .052,.1),c,0)
            beam(m,V(0,1.047,0),(w,.04,.119),26,0)
            n=1 if end else 14
            for j in range(n):
                x=w*((j+.5)/n-.5)
                pipe(m,[V(x,1.061,-.06),V(x,1.061,.056)],.039,28,12)
                pipe(m,[V(x,1.061,.053),V(x,1.061,.06)],.028,28,10)
                arc(m,V(x,1.061,.057),.021,.003,27,count=6,k=4)
        pack('wall-'+tag+('-end' if end else ''),m)

for tag,w,h in [('a',1.65,1.2),('b',.75,.95)]:
    m,v,g,f=Mesh(),Mesh(),Mesh(),Mesh()
    for y in [.028,h-.028]:
        beam(m,V(0,y,.107),(w,.056,.214),27)
    beam(m,V(0,.019,.169),(w,.038,.164),26)
    for x in [-w/2+.023,w/2-.023,-.081]:
        beam(m,V(x,h/2,.103),(.046,h-.088,.194),28)
    beam(m,V(w/2-.098,h/2,.117),(.196,h-.096,.217),26)
    for j in range(6):beam(m,V(w/2-.17+.026*j,h/2,.229),(.012,h-.115,.014),28)
    for y in [.081,h-.081]:
        beam(m,V(-.074,y,.18),(w-.173,.048,.048),28)
    beam(v,V(-.076,h/2,.154),(w-.24,h-.126,.008),30)
    n=30 if tag=='a' else 15
    for j in range(n):
        x=-w/2+.044+(w-.237)*(j+.5)/n
        beam(f,V(x,h/2,.054),((w-.234)/n,h-.127,.028 if j%2 else .041),22 if j%2 else 25,.009)
    pack('window-'+tag,m,v,g,f)
glass=material('window-glass',alphaMode='BLEND')
glass['pbrMetallicRoughness'].update(baseColorFactor=[1,1,1,.38],roughnessFactor=.21)
save(out/'house-parts.glb',items,[material('exterior'),glass,material('lamp-paper',emissiveFactor=[1,.71,.4]),material('curtain')],[atlas])
