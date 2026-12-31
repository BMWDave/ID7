'use strict';
const {DidReader}=require('./kit/dids');
const PSI_PER_KPA=0.145037738;
const ambient=[{did:'F433'},{obd:'33'}].map(c=>Object.assign(c,{min:50,max:115,timeoutMs:600}));
const actual=[
    {did:'580B',bytes:2,factor:1/256,max:400},
    {did:'F470',at:3,bytes:2,factor:1/32,max:600},
    {obd:'70',at:3,bytes:2,factor:1/32,max:600},
    {obd:'0B',max:254}
].map(c=>Object.assign(c,{min:20,timeoutMs:600}));

// FES reports gauge pressure in hundredths of a bar (numerically kPa).
// Only the absolute pressure from the DME needs atmospheric correction.
function sportValue(v,depth){
    if(!v||typeof v!=='object'||depth>4)return;
    if('displayBoostPressure' in v)return v.displayBoostPressure;
    for(const k of Object.keys(v)){
        const n=sportValue(v[k],depth+1);
        if(n!==undefined)return n;
    }
}
function create(getLink,emit,clock){
    const now=clock||Date.now,picks={};
    let lastSport=now(),rpmUntil=0,closed=false,busy=false,epoch=0,baro,baroUntil=0;
    let lastGood=0,source='',misses=0,retry=0;
    function send(kpa,from,raw,status){
        source=from;
        lastGood=now();
        emit(kpa==null?null:(Math.max(0,kpa)*PSI_PER_KPA).toFixed(1)+' PSI',from,raw,status);
    }
    function sport(payload){
        const n=sportValue(payload,0);
        if(closed)return;
        if(Number.isInteger(n)&&n>=0&&n<254){
            lastSport=now();epoch++;misses=retry=0;
            send(n,'FES',n);
        }else if(source!=='DME')send(null,'',n,'Invalid value');
    }
    function rpm(n){
        if(Number.isInteger(n)&&n>1600&&n<65535)rpmUntil=now()+3000;
        else{
            rpmUntil=0;epoch++;baroUntil=0;
            if(source==='DME')send(null,'',null,'Waiting for RPM');
        }
    }
    async function tick(){
        if(closed)return;
        if(source&&now()-lastGood>=1500)send(null,'',null,'Stale');
        if(busy||now()-lastSport<3000||now()>=rpmUntil||now()<retry)return;
        const ticket=epoch;
        const eligible=()=>!closed&&ticket===epoch&&now()<rpmUntil;
        busy=true;
        try{
            const link=getLink();
            const ready=()=>eligible()&&link.available&&!link.parked;
            if(!ready()){baroUntil=0;send(null,'',null,'Link offline');return;}
            const reader=new DidReader({physical:(...args)=>ready()?link.physical(...args):null},{ecu:0x12});
            reader.pick=picks;
            if(link.silent&&link.silent(0x12))link.wake(0x12);
            if(now()>=baroUntil){
                baro=await reader.value('ambient',ambient);
                if(!ready())return;
                if(baro!==null)baroUntil=now()+60000;
            }
            const abs=baro===null?null:await reader.value('actual',actual);
            if(!ready())return;
            if(abs===null){
                retry=now()+(++misses>=5?60000:2000);
                send(null,'',null,baro===null?'No ambient':'No pressure');
            }else{
                misses=0;
                send(abs-baro,'DME',abs.toFixed(1));
            }
        }catch(e){
            if(eligible()){retry=now()+5000;send(null,'',null,'Read error');}
        }finally{busy=false;}
    }
    const timer=setInterval(tick,200);
    return {sport,rpm,tick,stop(){closed=true;clearInterval(timer);}};
}
module.exports={create};
