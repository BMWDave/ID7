'use strict';
// Run after the preview build. No vehicle, socket or SDK required.
const assert=require('assert'), fs=require('fs'),path=require('path'),EventEmitter=require('events');
const stage=path.resolve(__dirname,'../../dist/jinetix_cluster_plus'),js=path.join(stage,'source/javascript');
const L=require(path.join(js,'layout')),S=require(path.join(js,'service')),P=require(path.join(js,'panel'));
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'cluster-test-'));
const manifest=require('../../apps/jinetix_cluster_plus/app.json');
assert.equal(manifest.requires['cluster-render'],'0.11.10','Use the standard MGU Store renderer release');
const labels=require(path.join(js,'labels'));
assert.equal(labels.defaults[L.driveMode(3)],'SPORT (I)');
assert.equal(labels.defaults[L.driveMode(9)],'ECO PLUS (I)');
const points=L.defaults();
const boost=points[6];
const empty=P.boostRaster('0',boost),half=P.boostRaster('15',boost),full=P.boostRaster('30',boost);
assert(empty.y+empty.h<points[0].y-points[0].size/2);
assert.equal(empty.x,points[0].x);
assert(!empty.pixels.equals(half.pixels)&&!half.pixels.equals(full.pixels));
assert(P.boostRaster('35',boost).pixels.equals(full.pixels));
assert(!P.boostRaster('unknown',boost));
assert(!P.boostRaster('15',Object.assign({},boost,{x:1900})));
assert.equal(P.boostRaster('15',Object.assign({},boost,{align:'right'})).x,boost.x-empty.w);
for(const code of [112,115,105])assert(require(path.join(js,'kit/fonts/barlow.json')).sizes[0].glyphs[code]);
assert(require(path.join(js,'kit/fonts/barlow.json')).sizes[0].glyphs[58]);
assert(fs.existsSync(path.join(js,'kit/fonts/OFL-Barlow.txt')));
assert(fs.existsSync(path.join(js,'kit/fonts/barlow.json')));
assert.equal(require(path.join(stage,'source/package.json')).mguAppStartType,'autostart');
assert.equal(L.driveMode(2),'SPORT PLUS');assert.equal(L.driveMode(255),null);
for(const [raw,expected] of [['COMFORT','COMFORT'],['comfort_plus','COMFORT PLUS'],
    ['SPORT_DYNAMIC','SPORT'],['SPORT_EXPERT','SPORT PLUS'],['Sport+','SPORT PLUS'],
    ['SPORT INDIVIDUAL','SPORT INDIVIDUAL'],['ECO_PRO_EFFICIENT','ECO PRO'],[8,'ECO PRO PLUS'],[9,'ECO PRO INDIVIDUAL'],['ECO_PRO_STANDARD','ECO PRO'],
    ['ECO_PRO_INDIVIDUAL','ECO PRO INDIVIDUAL'],['ADAPTIVE','ADAPTIVE'],['4','COMFORT']]){
    assert.equal(L.driveMode(raw),expected);
}
for(const bad of [null,undefined,'','SIGNAL_UNBEFUELLT','RESERVIERT','-1',{},['COMFORT']])
    assert.equal(L.driveMode(bad),null);
assert.equal(L.temperature(148,'F'),'212°F');assert.equal(L.temperature(255,'F'),null);
const sock=new EventEmitter(),packets=[];
sock.write=b=>packets.push(b);sock.destroy=()=>sock.emit('close');sock.setTimeout=()=>{};
const panel=P.panel(()=>{},()=>sock);
const entry={id:1,text:'SPORT',p:points[0]};
panel.update([entry]);sock.emit('connect');
const hello=P.json({ev:'hello'});
sock.emit('data',hello.slice(0,3));sock.emit('data',hello.slice(3));
const command=i=>JSON.parse(packets[i].toString('utf8',5));
assert.equal(command(0).proto,1);
assert.deepEqual([command(1).target,command(1).kind,command(1).class],['panel','image','overlay']);
assert.equal(packets[2][4],70);
assert.equal(packets[2].length,19+command(1).iw*command(1).ih*4);
panel.update([entry]);assert.equal(packets.length,3);
L.nudge(entry.p,'x',1);panel.update([entry]);assert.equal(packets.length,4);
assert.equal(JSON.parse(packets[3].toString('utf8',5)).op,'set');
const strip={id:1,text:'TEST',p:{x:960,y:670,size:30}};
assert(!panel.update([Object.assign({permit:()=>true},strip)]));
assert.equal(command(packets.length-2).y,651);
sock.emit('data',P.json({ev:'layer',ref:1,state:'shown'}));
assert.equal(panel.state(1),'shown');
assert(!panel.update([strip]));
for(const align of ['left','right','center']){
    strip.p.align=align;
    assert(!panel.update([strip]));
    for(const label of ['SPORT','SPORT INDIVIDUAL']){
        const img=P.raster(label,strip.p);
        assert.equal(img.x,align==='left'?960:align==='right'?960-img.w:Math.round(960-img.w/2));
    }
    assert.equal(command(packets.length-2).x,P.raster(strip.text,strip.p).x);
}
const old=L.defaults();old.forEach(p=>delete p.align);
L.save(dir,old);assert(L.read(dir).every(p=>p.align==='center'));
old[0].align='left';L.save(dir,old);assert.equal(L.read(dir)[0].align,'left');
L.save(dir,L.defaults());
assert(!P.raster('TEST',{x:960,y:719,size:30},true));
const watchers={},values={autoOverlay:false},calls=[];
let panic,change;
const ctx={dataDir:dir,settings:{get:k=>values[k],onChange:f=>{change=f;}},onPanic:f=>{panic=f;},
    signals:{watch:async (iface,inst,h)=>{Object.assign(watchers,h);return {shutdown:async()=>{}};}},log:console};
const fake=()=>({update:es=>{calls.push(es);return false;},close:()=>calls.push([])});
const service=S.create(ctx,fake);
assert.deepEqual(Object.keys(watchers),[]);
service.show(true);
assert(!service.parked());assert(!service.save(points));
const speed=v=>watchers.statusCarSpeed2({speedVehicleCentreOfGravity:v});
speed(0);service.preview(1,strip.p);assert(service.previewing);
const permit=calls[calls.length-1][0].permit;
assert(permit());speed(1);assert(!service.previewing);assert(!permit());
speed(0);points[0].enabled=true;points[4].enabled=true;points[5].enabled=true;
assert(service.save(points));assert.deepEqual(L.read(dir),points);
values.autoOverlay=true;change('autoOverlay');
assert(!service.running,'startup switch must not start the current session');
assert(service.save(points,0));assert(service.running);
service.saveLabel('SPORT INDIVIDUAL','MY MODE');
service.saveLabel('ECO PRO INDIVIDUAL','MY MODE');
assert.equal(labels.open(dir).get('SPORT INDIVIDUAL'),'MY MODE');
assert.throws(()=>service.saveLabel('SPORT','  '));
service.show(false);
assert.throws(()=>service.saveLabel('SPORT','TEST'));
// Actual G01 diagnostic photo: a text enum, with no active preview.
const fes=raw=>watchers.statusFESVehicleDynamicSwitchHMI({actualValueModeDrivingExperience:raw});
fes(3);
assert.equal(calls.pop()[0].color,'#ff4144');
fes(9);
const custom=calls.pop()[0];
assert.equal(custom.text,'MY MODE');
assert.equal(custom.color,'#32aaff');
fes('COMFORT');
assert.equal(service.diagnostics()[0].signal,'Receiving');
assert.equal(service.diagnostics()[0].value,'COMFORT');
const live=calls.pop();
assert.equal(live.length,1);
assert.equal(live[0].text,'COMFORT');
assert(!live[0].permit);
assert(P.raster(live[0].text,live[0].p,false));
fes('SIGNAL_UNBEFUELLT');
assert.equal(service.diagnostics()[0].signal,'Invalid value');
assert.deepEqual(calls.pop(),[]);
fes('SPORT_EXPERT');
assert.equal(calls.pop()[0].text,'SPORT+');
fes(2);
watchers.statusEngineTemperature({temperatureEngineOilDrive:148,temperatureEngineDrive:139});
assert.equal(service.diagnostics()[0].raw,'2');
assert.equal(service.diagnostics()[5].signal,'Receiving');
assert.equal(service.diagnostics()[1].signal,'Disabled');
assert.deepEqual(calls.pop().map(e=>e.text),['SPORT+','C: 196°F','O: 212°F']);
service.show(true);speed(0);points[6].enabled=true;
assert(service.save(points,6));
watchers.statusSwitchDriveDynamicSport2({sport:{displayBoostPressure:100}});
assert.equal(service.diagnostics()[6].raw,'FES 100');
assert.equal(calls.pop().find(e=>e.id===7).text,'14.5 PSI');
watchers.statusSwitchDriveDynamicSport2({displayBoostPressure:0});
assert.equal(service.diagnostics()[6].value,'0.0 PSI');
watchers.statusSwitchDriveDynamicSport2({displayBoostPressure:254});
assert(!calls.pop().some(e=>e.id===7));
points[6].enabled=false;service.save(points,6);
watchers.statusSwitchDriveDynamicSport2({displayBoostPressure:100});
assert.equal(service.diagnostics()[6].signal,'Disabled');
panic(true);assert.deepEqual(calls.pop(),[]);
const startup=S.create(ctx,fake);assert(startup.running);assert(startup.saved[0].enabled);
values.autoOverlay=false;change('autoOverlay');assert(startup.running);
startup.show(true);speed(0);startup.preview(1,strip.p);
assert(startup.previewing);startup.show(false);assert(!startup.previewing);
panic(true);
const hu=require('./hu-stub').headUnit(stage,{dataDir:dir,fresh:true,image:async(n,cv)=>{
    fs.writeFileSync(path.join(stage,'position.png'),Buffer.isBuffer(cv)?cv:cv.png());
}});
hu.ctx.signals=ctx.signals;
let buttons;
hu.ctx.canvas=(w,h)=>{
    buttons={};
    return Object.assign(hu.display.canvas(w,h),{own:true,target(x,y,w,h,run,key){buttons[key]=run;}});
};
async function check(){
    hu.start();await hu.loopFn();speed(0);await hu.loopFn();
    await hu.handlers.LABELS();
    fs.copyFileSync(path.join(stage,'position.png'),path.join(stage,'labels.png'));
    await buttons.CLEAR();
    await buttons.CHAR_18();
    await buttons.PREVIEW();
    await buttons.SAVE();
    assert.equal(labels.open(dir).get('SPORT'),'S');
    await buttons.RESET();
    await buttons.SAVE();
    assert.equal(labels.open(dir).get('SPORT'),'SPORT');
    await hu.handlers.LABELS();
    await hu.handlers.RIGHT();
    assert.equal(L.read(dir)[0].x,points[0].x+1);
    await hu.handlers.LIST();
    fs.copyFileSync(path.join(stage,'position.png'),path.join(stage,'coordinates.png'));
    await hu.handlers.LIST();
    await hu.handlers.ENABLE();assert(!L.read(dir)[0].enabled);
    await hu.handlers.ENABLE();assert(L.read(dir)[0].enabled);
    await hu.handlers.DIAG();
    fs.copyFileSync(path.join(stage,'position.png'),path.join(stage,'diagnostics.png'));
    await hu.handlers.DIAG();
    console.log('Cluster Plus positioning, startup, panel frames and movement lock passed');
}
check().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
