'use strict';
// Bank 1 DME output only. See NOTICE for signal references.
// 64FD is hundredths of a percent. The regulated channel uses the
// observed 8192-count scale, pending confirmation on each vehicle.
const plain=0x64fd,regulated=0x651e,condition=0x4a65;
function decode(did,reply){
    if(!reply||reply.length<5||reply[0]!==0x62||reply[1]!==did>>8||reply[2]!== (did&255))return null;
    const count=reply[3]*256+reply[4];
    const pct=Math.round(count*1000/(did===regulated?8192:10000))/10;
    if(pct>100)return null;
    // A dormant channel may return zero. Only use the two end-stop bands.
    const state=pct>=5&&pct<=20?'OPEN':pct>=80&&pct<=95?'CLOSED':null;
    return {raw:did.toString(16).toUpperCase()+' '+pct+'%',pct,state};
}
function create(link,emit,parked){
    let selected=null,stopped=false,timer,expiry,conditionSupported=true;
    let flag=null,nextCondition=0,lastState=null;
    const online=()=>!stopped&&link.available&&!link.parked;
    async function read(did){
        if(!online())return null;
        const bytes=[did>>8,did&255];
        return link.physical(0x12,0x22,bytes,did===condition?200:850,b=>
            (b[0]===0x62&&b[1]===bytes[0]&&b[2]===bytes[1])||(b[0]===0x7f&&b[1]===0x22));
    }
    async function poll(){
        let result=null,reason='No reply',delay=1000;
        try{
            if(!online()){selected=null;reason='Link offline';}
            else{
                if(link.silent(0x12))link.wake(0x12);
                for(const did of selected?[selected]:[plain,regulated]){
                    const reply=await read(did);
                    if(!online())break;
                    if(!reply)continue;
                    if(reply[0]===0x7f&&reply[2]===0x31){reason='Unsupported';continue;}
                    const candidate=decode(did,reply);
                    if(!candidate)break;
                    result=candidate;
                    if(result.state){selected=did;break;}
                    reason='Indeterminate';
                    if(result.pct!==0)break;
                }
                if(!result||result.pct===0){delay=reason==='Unsupported'?60000:5000;selected=null;}
            }
        }catch(e){reason='Read error';delay=5000;result=null;}
        if(stopped)return;
        if(!online()){result=null;reason='Link offline';flag=null;}
        clearTimeout(expiry);
        const state=result&&result.state;
        const started=Date.now();
        if(!state||state!==lastState||!parked())flag=null;
        lastState=state;
        emit(state,result&&result.raw,reason,flag);
        if(stopped)return;
        if(state){
            delay=250;
            expiry=setTimeout(()=>emit(null,null,'Stale'),3500);
            // Publish duty cycle first. Keep optional diagnostics serialized and bounded.
            if(conditionSupported&&parked()&&started>=nextCondition){
                nextCondition=started+1000;
                let b;
                try{b=await read(condition);}catch(e){b=null;}
                if(stopped)return;
                if(b&&b[0]===0x7f&&b[2]===0x31)conditionSupported=false;
                flag=b&&b[0]===0x62&&b.length===4&&b[3]<=1?b[3]:null;
                if(online()&&parked()&&Date.now()-started<delay)
                    emit(state,result.raw,reason,flag);
                else flag=null;
            }
        }
        if(!stopped)timer=setTimeout(poll,Math.max(0,delay-(Date.now()-started)));
    }
    poll();
    return {stop(){stopped=true;clearTimeout(timer);clearTimeout(expiry);}};
}
module.exports={create,decode};
