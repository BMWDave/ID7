'use strict';
// Run the app worker without opening a port or touching an existing session.
const assert = require('node:assert/strict');
const { fork, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const work = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'id7-test-'));
const stage = path.join(work,'jinetix_flex_fuel');
async function test() {
    let child;
    try {
        execFileSync('python3',['-c','import sys; import build; build.DIST=sys.argv[1]; build.build("jinetix_flex_fuel",preview_only=True)',work],{cwd:__dirname});
        child = fork(path.join(__dirname,'emulator/worker.js'),[stage,work],{cwd:work,silent:true});
        child.stderr.pipe(process.stderr);
        const next = async condition => {
            const signal = AbortSignal.timeout(6000);
            for (;;) {
                const [m] = await once(child,'message',{signal});
                if (m.png && condition(m)) return m;
            }
        };
        let frame = await next(m=>m.frame>=3);
        assert.equal(Buffer.from(frame.png,'base64').readUInt32BE(0),0x89504e47);
        assert.equal(frame.settings.source,'auto');
        assert.equal(frame.settings.target,40);
        assert(!frame.targets.some(t=>t.key==='Find'));
        assert.equal(frame.sim.can,40);
        assert.equal(frame.settings.volumeUnit,'gal');
        assert.equal(frame.sim.tank,6.3);
        for (const key of ['Refuel','History','Source','Readiness','Pulls','Stations','Ethanol']) {
            const index = frame.targets.findIndex(t=>t.key===key);
            assert(index>=0,key);
            child.send({action:'press',index,key});
            frame = await next(m=>m.selected===index);
            if (key==='Refuel') {
                const plus = frame.targets.findIndex(t=>t.key==='fill-target+');
                child.send({action:'press',index:plus,key:'fill-target+'});
                frame = await next(m=>m.settings.target===45);
            }
        }
        for (const [key,value] of [['can',32],['active',22],['tank',9.5],...['offline','rom','stock','timeout','fallback','online'].map(v=>['mode',v])]) {
            child.send({action:'simulate',key,value,unit:frame.settings.volumeUnit});
            frame = await next(m=>m.sim[key]===value);
        }
        const has = (m,key) => m.targets.some(t => t.key === key);
        async function press(key, condition) {
            const index = frame.targets.findIndex(t => t.key === key);
            assert(index >= 0,key);
            child.send({action:'press',index,key});
            frame = await next(condition);
            assert.deepEqual(frame.targets.slice(0,7).map(t=>t.key),
                ['Ethanol','Refuel','History','Source','Readiness','Pulls','Stations']);
            assert(!has(frame,'Find'));
        }
        await press('Source',m=>m.selected===3);
        assert(!has(frame,'bm3-calibrate'));
        child.send({action:'simulate',key:'can',value:40});
        await next(m=>m.sim.can===40);
        child.send({action:'simulate',key:'mode',value:'bm3'});
        frame = await next(m=>has(m,'bm3-calibrate'));
        await press('bm3-calibrate',m=>has(m,'bm3-scan'));
        await press('bm3-scan',m=>has(m,'pick-150:u8'));
        await press('pick-150:u8',m=>has(m,'pick-150:u8'));
        await press('pick-150:u8',m=>has(m,'bm3-recalibrate'));
        assert.equal(frame.settings.source,'auto');
        const saved = fs.readFileSync(path.join(work,'bm3find.json'),'utf8');
        assert.equal(JSON.parse(saved).found.type,'u8');
        await press('bm3-recalibrate',m=>has(m,'bm3-back'));
        await press('bm3-back',m=>has(m,'bm3-recalibrate'));
        assert.equal(fs.readFileSync(path.join(work,'bm3find.json'),'utf8'),saved);
        child.send({action:'set',key:'source',value:'MHD'});
        await next(m=>m.settings.source==='MHD' && !has(m,'bm3-recalibrate'));
        child.send({action:'set',key:'source',value:'RAM'});
        await next(m=>m.settings.source==='RAM' && has(m,'bm3-recalibrate'));
        child.send({action:'set',key:'volumeUnit',value:'l'});
        frame = await next(m=>m.settings.volumeUnit==='l');
        assert.equal(frame.sim.tank,36);
        assert.deepEqual(frame.volume,{name:'L',capacity:65});
        child.send({action:'set',key:'volumeUnit',value:'uk'});
        frame = await next(m=>m.settings.volumeUnit==='uk');
        assert.deepEqual(frame.volume,{name:'UK gal',capacity:14.3});
        assert.equal(frame.sim.tank,7.9);
        child.send({action:'set',key:'tankSize',value:83});
        frame = await next(m=>m.settings.tankSize===83);
        assert.equal(frame.volume.capacity,18.3);
        child.send({action:'set',key:'volumeUnit',value:'gal'});
        frame = await next(m=>m.settings.volumeUnit==='gal');
        assert.deepEqual(frame.volume,{name:'US gal',capacity:21.9});
        assert.equal(frame.sim.tank,9.5);
        assert.equal(frame.settings.fillLitres,37.85411784);
        console.log('Emulator navigation, controls, scenarios and settings passed');
    } finally {
        if(child) child.kill();
        fs.rmSync(work,{recursive:true,force:true});
    }
}
test().catch(e=>{console.error(e);process.exitCode=1});
