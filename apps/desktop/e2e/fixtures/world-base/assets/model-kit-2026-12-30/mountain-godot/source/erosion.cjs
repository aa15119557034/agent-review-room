// Distances in metres. Flood-sort land from sea level, lifting pits by a
// tiny gradient to give every inland cell a strictly downhill receiver.
const fs = require('node:fs')
const N=+process.argv[3], size=N*N, dx=2300/(N-1)
const input=fs.readFileSync(0)
const field=k=>new Float64Array(input.buffer,input.byteOffset+8*size*k,size)
const z=field(0),uplift=field(1),K=field(2),critical=field(3)
const h=new Float64Array(size)
const next=new Float64Array(size)
const area=new Float64Array(size),length=new Float64Array(size)
const heap=new Int32Array(size+1),order=new Int32Array(size)
const dest=new Int32Array(size),seen=new Uint8Array(size)
const offset=[1,-1,N,-N,N+1,N-1,-N+1,-N-1]
const dist=offset.map((_,k)=>dx*(k<4?1:Math.SQRT2))
let count=0
function push(i){
    seen[i]=1
    let k=++count
    while(k>1 && h[heap[k>>1]]>h[i]){
        heap[k]=heap[k>>1]
        k>>=1
    }
    heap[k]=i
}
function pop(){
    const i=heap[1],last=heap[count--]
    let k=1
    while(2*k<=count){
        let c=2*k
        if(c<count && h[heap[c+1]]<h[heap[c]]) c++
        if(h[heap[c]]>=h[last]) break
        heap[k]=heap[c]
        k=c
    }
    heap[k]=last
    return i
}
function route(){
    let n=0
    seen.fill(0)
    area.fill(dx*dx)
    for(let i=N+1;i<size-N-1;i++){
        if(h[i]>0)continue
        for(const d of offset) if(h[i+d]>0){push(i);break}
    }
    while(count){
        const i=pop()
        if(h[i]>0){
            order[n++]=i
            let slope=0
            for(let k=0;k<8;k++){
                const j=i+offset[k],s=(h[i]-h[j])/dist[k]
                if(s>slope){
                    slope=s
                    dest[i]=j
                    length[i]=dist[k]
                }
            }
            if(!slope)throw Error('closed basin')
        }
        for(const d of offset){
            const j=i+d
            if(!seen[j] && h[j]>0){
                h[j]=Math.max(h[j],h[i]+.0001)
                push(j)
            }
        }
    }
    for(let a=n-1;a>=0;a--){
        const i=order[a]
        area[dest[i]]+=area[i]
    }
    return n
}
const steps=+process.argv[2]
for(let step=0;step<steps;step++){
    for(let i=0;i<size;i++)z[i]=uplift[i]>0?z[i]+uplift[i]:0
    h.set(z)
    const n=route()
    for(let a=0;a<n;a++){
        const i=order[a],j=dest[i],r=K[i]*Math.pow(area[i],.45)/length[i]
        z[i]=Math.min((z[i]+r*z[j])/(1+r),z[j]+critical[i]*length[i])
    }
    next.set(z)
    for(let a=0;a<n;a++){
        const i=order[a]
        z[i]=next[i]*.76+.06*(next[i-1]+next[i+1]+next[i-N]+next[i+N])
    }
}
h.set(z)
route()
process.stdout.write(Buffer.from(z.buffer,z.byteOffset,z.byteLength))
process.stdout.write(Buffer.from(area.buffer))
