// Distances in metres. Flood-sort land from sea level, lifting pits by a
// tiny gradient to give every inland cell a strictly downhill receiver.
const fs = require('node:fs')
const N=1024, size=N*N, dx=2300/(N-1)
const input=fs.readFileSync(0)
const h=new Float64Array(input.buffer,input.byteOffset,size)
const uplift=new Float64Array(size),next=new Float64Array(size)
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
for(let i=0;i<size;i++) uplift[i]=1.03*Math.pow(Math.max(0,h[i])/400,1.3)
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
const steps=+process.argv[2],K=+process.argv[3]
for(let step=0;step<steps;step++){
    const n=route()
    next.set(h)
    for(let a=0;a<n;a++){
        const i=order[a],r=K*Math.sqrt(area[i])/length[i]
        next[i]=(h[i]+uplift[i]+r*next[dest[i]])/(1+r)
    }
    for(let a=0;a<n;a++){
        const i=order[a]
        h[i]=next[i]*.84+.04*(next[i-1]+next[i+1]+next[i-N]+next[i+N])
    }
    // Limit the post-diffusion slope along each downhill edge.
    for(let a=0;a<n;a++){
        const i=order[a]
        const a0=Math.min(h[i-1],h[i+1]),b0=Math.min(h[i-N],h[i+N])
        const delta=Math.abs(a0-b0)
        const limit=delta>=dx?Math.min(a0,b0)+dx:(a0+b0+Math.sqrt(2*dx*dx-delta*delta))*.5
        if(h[i]>limit) h[i]=limit+.14*(h[i]-limit)
    }
}
route()
process.stdout.write(Buffer.from(h.buffer))
process.stdout.write(Buffer.from(area.buffer))
