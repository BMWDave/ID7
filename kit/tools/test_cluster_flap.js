'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path');
const load=n=>require('../../dist/jinetix_cluster_plus/source/javascript/'+n);
const F=load('flap'),P=load('panel'),L=load('layout');
const points=L.defaults(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'cp-flap-'));
const before=Object.fromEntries(L.items.slice(0,5).map((a,i)=>[a[0],points[i]]));
before.mode.x=345;
before.active={enabled:true};before.map={enabled:true};
fs.writeFileSync(path.join(dir,'panel-v1.json'),JSON.stringify(before));
assert.deepEqual(L.read(dir),points);
assert.equal(points[5].enabled,false);
const open=P.flapRaster('OPEN',points[5]),closed=P.flapRaster('CLOSED',points[5]);
assert(!open.pixels.equals(closed.pixels));
assert(!P.flapRaster('UNKNOWN',points[5]));
assert.equal(open.pixels[3],0);
const normal=P.boostRaster('14.2 PSI',points[4]);
const numbered=P.boostRaster('14.2 PSI',Object.assign({},points[4],{boostNumber:true}));
assert(!normal.pixels.equals(numbered.pixels));
assert.equal(normal.w,numbered.w);
assert.equal(F.decode(0x64fd,[98,100,253,0,0]).state,null);
assert.equal(F.decode(0x64fd,[98,100,253,255,255]),null);
assert.equal(F.decode(0x64fd,[98,100,253,3,232]).state,'OPEN');
assert.equal(F.decode(0x64fd,[98,100,253,35,40]).state,'CLOSED');
assert.equal(F.decode(0x651e,[98,101,30,3,51]).state,'OPEN');
assert.equal(F.decode(0x651e,[98,101,30,28,205]).state,'CLOSED');
async function test(){
    const requests=[];
    const link={available:true,silent:()=>false,physical:async(ecu,sid,data,ms,accept)=>{
        assert.equal(ecu,18);assert.equal(sid,34);
        const did=Buffer.from(data).toString('hex');requests.push(did);
        const reply={'64fd':[127,34,49],'651e':[98,101,30,3,51],'4a65':[98,74,101,0]}[did];
        assert(accept(reply));return reply;
    }};
    let reader;
    const values=await new Promise(resolve=>{
        reader=F.create(link,(...r)=>{if(r[3]!=null)resolve(r);},()=>true);
    });
    reader.stop();
    assert.deepEqual(requests,['64fd','651e','4a65']);
    assert.equal(values[0],'OPEN');assert.equal(values[1],'651E 10%');assert.equal(values[3],0);
    // A slow condition reply must not hold back the first frame.
    const frames=[];
    let release,reads=0;
    const slow={...link,physical:async(ecu,sid,data,ms)=>{
        if(data[0]===74){
            assert(ms<250);
            return new Promise(resolve=>{release=resolve;});
        }
        return ++reads===1?[98,100,253,3,232]:[98,100,253,35,40];
    }};
    reader=F.create(slow,(...args)=>frames.push(args),()=>true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(frames.map(f=>f[0]),['OPEN']);
    release([98,74,101,1]);
    await new Promise(resolve=>setTimeout(resolve,400));
    reader.stop();
    assert.deepEqual(frames.map(f=>[f[0],f[3]]),[['OPEN',null],['OPEN',1],['CLOSED',null]]);
    let emitted=false;
    reader=F.create(link,()=>{emitted=true;},()=>false);
    reader.stop();await new Promise(resolve=>setImmediate(resolve));assert(!emitted);
    console.log('Flap output, fallback, condition flag, icon, saved layout and numeric boost passed');
}
test().catch(e=>{console.error(e);process.exit(1);});
