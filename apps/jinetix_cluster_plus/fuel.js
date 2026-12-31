'use strict';
const {Diag}=require('./kit/diag');
const {ReadOnlyDiag}=require('./kit/readonly-diag');
const {MhdReader}=require('./kit/mhd/mhd');
const {DME}=require('./kit/mhd/protocol');

// 5D55 MHD multi-map metadata, documented by IterioDev Live Adjustments.
// Both values are zero-based. A single-map tune has no selectable slot.
async function readSlot(read) {
    const last=await read(0xfb);
    if(last===0)return {status:'Single map'};
    if(!Number.isInteger(last)||last<1||last>3)return {status:'No map count'};
    const index=await read(0xfd);
    if(!Number.isInteger(index)||index<0||index>last)return {status:'Invalid slot'};
    return {index,slot:index+1};
}
function create(ctx,emit) {
    const transport=new Diag(ctx.signals,ctx.log);
    const link=new ReadOnlyDiag(ctx.signals,ctx.log,{transport});
    let session,timer,expiry;
    function stop(){
        session=null;
        clearTimeout(timer);clearTimeout(expiry);
        link.cancel();
    }
    function start(ethanol,map){
        stop();
        const token=session={ethanol,map};
        const current=()=>session===token;
        const ready=()=>current()&&link.available&&!link.parked;
        const reader=new MhdReader(link,transport,ready,()=>2,ctx.log);
        // One queued byte at a time. The response does not echo the address.
        const read=offset=>link.queue(async()=>{
            if(!ready())return null;
            const u=await transport.physical(DME,0x23,[0x24,0xb0,0,0x60,offset,0,1],800,
                b=>(b.length===2&&b[0]===0x63)||(b[0]===0x7f&&b[1]===0x23),{hardTimeoutMs:2000});
            return u&&u.length===2&&u[0]===0x63?u[1]:null;
        });
        async function tick(){
            if(!current())return;
            let fuel=null,result={},status='Link offline';
            try{
                if(!ready())reader.reset();
                else {
                    await reader.poll(!ethanol);
                    status=reader.status();
                    if(map&&ready()&&reader.poller.mhd&&reader.poller.profile&&reader.poller.profile.family==='5D55')
                        result=await readSlot(read);
                    if(ethanol)fuel=reader.current();
                }
            }catch(e){ctx.log.warn(String(e));status='Read error';reader.reset();}
            if(!current())return;
            clearTimeout(expiry);
            if(ready())emit(fuel,result,status);
            else emit(null,{},'Link offline');
            expiry=setTimeout(()=>{if(current())emit(null,{},'Stale');},6500);
            timer=setTimeout(tick,2000);
        }
        tick();
    }
    transport.on('available',()=>{
        if(session){
            emit(null,{},'Waiting');
            start(session.ethanol,session.map);
        }
    });
    link.init().catch(e=>ctx.log.warn(String(e)));
    return {link,stop,run(ethanol,map){
        if(session&&session.ethanol===ethanol&&session.map===map)return;
        start(ethanol,map);
    }};
}
module.exports={create,readSlot};
