'use strict';
const {Diag}=require('./kit/diag');
const {ReadOnlyDiag}=require('./kit/readonly-diag');
const {MhdReader}=require('./kit/mhd/mhd');
function create(ctx,emit) {
    const transport=new Diag(ctx.signals,ctx.log);
    const link=new ReadOnlyDiag(ctx.signals,ctx.log,{transport});
    let session,timer,expiry;
    function stop(){
        session=null;
        clearTimeout(timer);clearTimeout(expiry);
        link.cancel();
    }
    function start(){
        stop();
        const token=session={};
        const current=()=>session===token;
        const ready=()=>current()&&link.available&&!link.parked;
        const reader=new MhdReader(link,transport,ready,()=>2,ctx.log);
        async function tick(){
            if(!current())return;
            let fuel=null,status='Link offline';
            try{
                if(!ready())reader.reset();
                else {
                    await reader.poll();
                    status=reader.status();
                    fuel=reader.current();
                }
            }catch(e){ctx.log.warn(String(e));status='Read error';reader.reset();}
            if(!current())return;
            clearTimeout(expiry);
            if(ready())emit(fuel,status);
            else emit(null,'Link offline');
            expiry=setTimeout(()=>{if(current())emit(null,'Stale');},6500);
            timer=setTimeout(tick,2000);
        }
        tick();
    }
    transport.on('available',()=>{
        if(session){
            emit(null,'Waiting');
            start();
        }
    });
    link.init().catch(e=>ctx.log.warn(String(e)));
    return {link,stop,run(){if(!session)start();}};
}
module.exports={create};
