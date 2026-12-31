'use strict';
const assert=require('assert');
const {create}=require('../../dist/jinetix_cluster_plus/source/javascript/pressure');
async function test(){
    let now=0,last,read=[],pending,delay=false,baro=95;
    const link={available:true,physical:async(ecu,sid,data,ms,accept)=>{
        assert.equal(ecu,18);
        const key=Buffer.from([sid,...data]).toString('hex');
        read.push(key);
        if(delay)await new Promise(resolve=>{pending=resolve;});
        const bytes={'22f433':[98,244,51,baro],'22580b':[98,88,11,195,0],
            '0133':[65,51,baro]}[key];
        assert(bytes&&accept(bytes));
        return bytes;
    }};
    const b=create(()=>link,(...r)=>{last=r;},()=>now);
    try{
        const sport=n=>b.sport({displayBoostPressure:n});
        for(const n of [254,255,-1,null,'80']){sport(n);assert.equal(last[0],null);}
        now=3100;await b.tick();assert.equal(read.length,0);
        b.rpm(3200);sport(0);await b.tick();assert.equal(read.length,0);
        now+=1600;await b.tick();assert.equal(last[3],'Stale');
        now+=1500;b.rpm(3200);await b.tick();
        assert.deepEqual(read,['22f433','22580b']);
        assert.deepEqual(last.slice(0,2),['14.5 PSI','DME']);
        delay=true;const late=b.tick();sport(50);pending();await late;
        assert.deepEqual(last.slice(0,2),['7.3 PSI','FES']);
        delay=false;now+=4000;b.rpm(0);await b.tick();assert.equal(read.length,3);
        baro=0;b.rpm(3400);await b.tick();assert.equal(last[3],'No ambient');
        assert.equal(last[0],null);
        now+=2500;baro=95;await b.tick();assert.equal(last[1],'DME');
        b.rpm(0);assert.equal(last[0],null);
    }finally{b.stop();}
    console.log('Boost conversion, source selection, expiry, engine stop and late replies passed');
}
test().catch(err=>{console.error(err);process.exitCode=1;});
