'use strict';
// Run against the staged Cluster Plus app, with a simulated 5D55 transport.
const assert=require('assert'),path=require('path'),fs=require('fs'),os=require('os');
const js=path.resolve(__dirname,'../../dist/jinetix_cluster_plus/source/javascript');
const load=name=>require(path.join(js,name));
const L=load('layout'),P=load('panel'),S=load('service'),{Diag}=load('kit/diag');
const points=L.defaults();
assert.equal(L.ethanol(40,38),'E40 (38)');
assert.equal(L.ethanol(40,null),'E40');
assert.equal(L.ethanol(40,0),'E40 (0)');
assert.equal(L.ethanol(null,38),null);
assert.equal(L.ethanol(0,255),'E0');
const glyphs=load('kit/fonts/barlow.json').sizes[0].glyphs;
assert(glyphs[40]&&glyphs[41]);
for(const value of [0,38,88,99,100])assert(P.raster(L.ethanol(value,value),points[1]));
assert.deepEqual(L.items.map(a=>a[0]),['mode','ethanol','coolant','oil','boost','flap','shift']);
assert.deepEqual(points.map(p=>[p.x,p.y,p.size,p.align]),[
    [279,390,24,'left'],[67,678,20,'left'],[1834,686,17,'left'],
    [1757,686,17,'left'],[396,254,20,'left'],[285,440,26,'left'],[960,143,46,'center']
]);
for(let i=0;i<4;i++)assert(P.raster(L.items[i][2],points[i]));
for(const [name,color] of [['SPORT INDIVIDUAL','#ff4144'],['COMFORT PLUS','#ffcf40'],['ECO PRO INDIVIDUAL','#32aaff'],['ADAPTIVE','#f4f7fb']])
    assert.equal(L.modeColor(name),color);
let transport,family='5d55',requests=[],panic;
Diag.prototype.init=async function(){transport=this;this.available=true;this.emit('available',true);};
Diag.prototype.physical=async function(addr,sid,data,ms,accept){
    assert.equal(addr,18);
    const key=Buffer.from([sid,...data]).toString('hex');
    requests.push(key);
    const hex={'2f044d4844':'6f044d4844320120','22f101':'62f101080000'+family+'503c05',
        '22f102':'7f2231','2c03f303':'6c03f303','2c02f30314b00060c201b00060d201':'6c02f303',
        '22f303':'62f3032628'}[key];
    assert(hex,key);
    const reply=Array.from(Buffer.from(hex,'hex'));assert(accept(reply));return reply;
};
const ctx={dataDir:fs.mkdtempSync(path.join(os.tmpdir(),'cp-mhd-')),log:console,
    settings:{get:()=>true,onChange(){}},signals:{},onPanic:f=>{panic=f;}};
async function until(condition){
    for(let t=0;t<100;t++){
        if(condition())return;
        await new Promise(resolve=>setTimeout(resolve,60));
    }
    throw Error('Timed out: '+condition);
}
async function run(){
    let out=[];
    const start=()=>S.create(ctx,()=>({update(rows){out=rows.map(r=>r.text);},close(){out=[];}}));
    points[1].enabled=true;
    L.save(ctx.dataDir,points);
    // A failed lazy import must not take down the rest of the overlays.
    const failed=S.create(ctx,()=>({}),()=>{throw new SyntaxError('test');});
    assert.equal(failed.diagnostics()[1].signal,'Syntax error');
    panic(true);
    const app=start();
    await until(()=>out.includes('E40 (38)'));
    assert.deepEqual(out,['E40 (38)']);
    assert(!requests.some(k=>k.startsWith('23')));
    transport.available=false;transport.emit('available',false);
    assert.deepEqual(out,[]);assert.equal(app.diagnostics()[1].value,'—');
    panic(true);
    family='1234';requests=[];const unknown=start();
    await until(()=>unknown.diagnostics()[1].signal==='unsupported-rom');
    assert(!requests.some(k=>k.startsWith('23')||k.startsWith('2c')));
    panic(true);
    console.log('Cluster MHD sensor, active ethanol, disconnect and unsupported ROM passed');
}
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
