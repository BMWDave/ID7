'use strict';
// Minimal cluster-render protocol v1. Transparent panel images only, no slot changes or map takeover.
const net=require('net');
const {Canvas}=require('./kit/canvas');
function json(obj) {
    const b=Buffer.from(JSON.stringify(obj)),packet=Buffer.alloc(b.length+5);
    packet.writeUInt32LE(b.length+1,0); packet[4]=74; b.copy(packet,5); return packet;
}
function raster(text,p,color) {
    const opts={font:'barlow',align:'center',literal:true};
    const w=Math.ceil(new Canvas(1,1).textWidth(text,p.size,opts))+6,h=Math.ceil(p.size*1.25);
    const x=p.align==='left'?p.x:p.align==='right'?p.x-w:Math.round(p.x-w/2), y=Math.round(p.y-h/2);
    if(x<0||x+w>1920||y<0||y+h>720||w>450)return null;
    const cv=new Canvas(w,h);
    cv.text(text,w/2,h/2+p.size*0.35,p.size,color||'#f4f7fb',opts);
    return {x,y,w,h,pixels:Buffer.from(cv.d.buffer)};
}
function boostRaster(sample,p){
    const meter=require('./boost')(sample,p);
    if(!meter)return null;
    const {x,y,w,h,lines,labels}=meter;
    if(x<0||x+w>1920||y<0||y+h>720||w>450)return null;
    const cv=new Canvas(w,h);
    lines.forEach(args=>cv.line(...args));
    labels.forEach(args=>cv.text(...args,{font:'barlow',align:'center',literal:true}));
    return {x,y,w,h,pixels:Buffer.from(cv.d.buffer)};
}
function flapRaster(state,p){
    if(state!=='OPEN'&&state!=='CLOSED')return null;
    const h=p.size,w=Math.round(h*174/82),y=Math.round(p.y-h/2);
    const x=p.align==='left'?p.x:p.align==='right'?p.x-w:Math.round(p.x-w/2);
    if(x<0||x+w>1920||y<0||y+h>720)return null;
    const mask=require('./tip'),rgba=Buffer.alloc(mask.length*4);
    const rgb=state==='OPEN'?[67,220,117]:[147,155,164];
    for(let i=0;i<mask.length;i++){
        for(let c=0;c<3;c++)rgba[i*4+c]=Math.round(rgb[c]*mask[i]/255);
        rgba[i*4+3]=mask[i];
    }
    const cv=new Canvas(w,h);
    cv.drawPicture(rgba,174,82,0,0,w,h);
    return {x,y,w,h,pixels:Buffer.from(cv.d.buffer)};
}
function shiftRaster(stage,p){
    const {x,y,w,h,parts}=require('./shift').shiftLights(Number(stage),p);
    if(!parts.length||x<0||x+w>1920||y<0||y+h>720)return null;
    const cv=new Canvas(w,h);
    parts.forEach(part=>cv.convex(part.points,part.color));
    return {x,y,w,h,pixels:Buffer.from(cv.d.buffer)};
}
function stripRaster(text,p){
    const R=require('./redline'),img=R.raster(p,text==='guide');
    if(!R.fits(img))return null;
    img.pixels=Buffer.from(img.pixels.buffer);
    return img;
}
function panel(onState,connect) {
    let socket,ready=false,buf=Buffer.alloc(0),seq=0,retry;
    const states=new Map(), wanted=new Map(), sent=new Map();
    function write(obj){socket.write(json(obj));}
    function publish(id) {
        if(!ready||socket.destroyed)return;
        if(wanted.has(id)&&wanted.get(id).permit&&!wanted.get(id).permit())wanted.delete(id);
        if(socket.bufferSize>524288){socket.destroy();return;}
        const img=wanted.get(id); let old=sent.get(id);
        if(!img){if(old){write({op:'drop',ref:id});sent.delete(id);}return;}
        const pos={x:img.x,y:img.y,w:img.w,h:img.h};
        // Fixed source texture per layer. Rebuild only on a size change.
        if(old&&(old.w!==img.w||old.h!==img.h)){write({op:'drop',ref:id});old=null;}
        if(!old)states.set(id,'Submitted');
        if(!old)write(Object.assign({op:'layer',target:'panel',class:'overlay',kind:'image',ref:id,
            iw:img.w,ih:img.h,z:12,visible:1},pos));
        else write(Object.assign({op:'set',ref:id,visible:1},pos));
        if(!old||old.key!==img.key) {
            const packet=Buffer.alloc(19+img.pixels.length);
            packet.writeUInt32LE(packet.length-4,0);packet[4]=70;
            packet.writeUInt32LE(id,5);packet.writeUInt32LE(++seq,9);
            img.pixels.copy(packet,19);socket.write(packet);
        }
        sent.set(id,img);
    }
    function open(){
        if(socket||retry||!wanted.size)return;
        onState('Connecting to cluster-render');
        const s=socket=(connect||net.createConnection)('/dev/shm/cluster-render/render.sock');
        s.once('connect',()=>{if(s===socket)write({op:'hello',app:'jinetix_cluster_plus',proto:1});});
        s.setTimeout(4000,()=>s.destroy());
        s.on('error',()=>s.destroy());
        s.on('close',()=>{
            if(socket!==s)return;
            socket=null;ready=false;states.clear();sent.clear();buf=Buffer.alloc(0);
            onState('Renderer unavailable');
            if(wanted.size)retry=setTimeout(()=>{retry=null;open();},3000);
        });
        s.on('data',chunk=>{
            if(socket!==s)return;
            buf=Buffer.concat([buf,chunk]);
            while(buf.length>=4){
                const n=buf.readUInt32LE(0);
                if(!n||n>1048576)return s.destroy();
                if(buf.length<4+n)return;
                const packet=buf.slice(4,4+n);buf=buf.slice(4+n);
                if(packet[0]!==74)continue;
                let ev;
                try {ev=JSON.parse(packet.toString('utf8',1));}catch(e){return s.destroy();}
                if(ev.ev==='hello'&&!ready){
                    ready=true;s.setTimeout(0);onState('Renderer connected');
                    wanted.forEach((v,id)=>publish(id));
                }
                if(ev.ev==='layer'&&wanted.has(ev.ref)){
                    states.set(ev.ref,String(ev.state)+(ev.reason?' · '+ev.reason:''));
                    onState('Panel · '+ev.state);
                }
                if(ev.ev==='error'){
                    states.set(ev.ref,ev.reason||'Rejected');
                    onState('Renderer declined layer');
                }
            }
        });
    }
    function close(){
        clearTimeout(retry);retry=null;
        if(socket)socket.destroy();
        socket=null;ready=false;states.clear();sent.clear();wanted.clear();buf=Buffer.alloc(0);
    }
    function update(entries){
        const keep=new Set();
        let blocked=false;
        for(const e of entries){
            // A preview and live value can be identical. Keep their lifetimes separate.
            const preview=!!(e.permit&&e.permit());
            const id=e.id,key=e.text+'@'+e.p.size+':'+preview+':'+e.p.align+':'+e.color+':'+!!e.p.boostNumber+((id===8||id===9)?JSON.stringify(e.p):id===7?JSON.stringify([e.p.width,e.p.shiftConfig]):''),prev=wanted.get(id);
            if(prev&&prev.key===key&&prev.cx===e.p.x&&prev.cy===e.p.y){prev.permit=e.permit;keep.add(id);continue;}
            const img=(id===8||id===9)?stripRaster(e.text,e.p):id===7?shiftRaster(e.text,e.p):id===6?flapRaster(e.text,e.p):id===5?boostRaster(e.text,e.p):raster(e.text,e.p,e.color);
            if(!img){
                blocked=true;
                states.set(id,'Outside bounds');
                continue;
            }
            keep.add(id);wanted.set(id,Object.assign(img,{key,permit:e.permit,cx:e.p.x,cy:e.p.y}));
            publish(id);
        }
        wanted.forEach((v,id)=>{if(!keep.has(id)){wanted.delete(id);publish(id);}});
        if(!wanted.size){
            const denied=entries.map(e=>[e.id,states.get(e.id)]);
            close();denied.forEach(pair=>states.set(pair[0],pair[1]));
        }else open();
        return blocked;
    }
    return {update,close,state:id=>states.get(id)||(wanted.has(id)?'Connecting':'Idle')};
}
module.exports={panel,json,raster,boostRaster,flapRaster,shiftRaster,stripRaster};
