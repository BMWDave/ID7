'use strict';
const assert = require('node:assert/strict');
const { FuelSources } = require('../../apps/jinetix_flex_fuel/sources');
const { ramSource } = require('../../apps/jinetix_flex_fuel/ethanol');
const { MARKER } = require('../../apps/jinetix_flex_fuel/bm3_blocks');
const rom = 'R4C9L8S02';
const ram = ramSource({ address: '0x60038096', type: 'u8', exact: true });
function setup(mode, opts = {}) {
    const calls = [];
    const mhd = {
        poller: { mhd: opts.marker, state: opts.state || 'no-mhd' },
        poll: async () => calls.push('MHD'),
        current: () => opts.mhdReading || null,
        reset: () => calls.push('reset')
    };
    const read = async s => {
        calls.push(s.key || 'marker');
        if (s.key === '550D') return opts.bmw == null ? null : [0x62,0x55,0x0d,opts.bmw];
        if (s.key === 'OBD52') return opts.obd == null ? null : [0x41,0x52,opts.obd];
        if (s.key === 'RAM') return [0x63,41];
        if (!opts.rom) return [0x7f,0x23,0x31];
        const buf = Buffer.alloc(255);
        buf.write('BM3_#' + opts.rom + '_');
        const start = Buffer.from(s.data).readUInt32BE(1) - MARKER;
        return [0x63,...buf.subarray(start,start+s.data[5])];
    };
    const session = new FuelSources({ mode,mhd,read,ram:opts.ram,savedRom:opts.savedRom,
        enabled:()=>!opts.offline,interval:()=>5 });
    return { session,calls };
}
async function run() {
    for (const state of ['unsupported-rom','error','reading']) {
        const {session,calls} = setup('auto',{state,marker:{},bmw:102,rom});
        await session.poll();
        assert.equal(session.route,'MHD');
        assert.equal(session.current(),null);
        assert.deepEqual(calls,['MHD']);
    }
    const working = setup('auto',{marker:{},state:'reading',mhdReading:{value:0,active:40}});
    await working.session.poll();
    assert.equal(working.session.current().value,0);
    for (const mode of ['auto','RAM']) {
        const {session,calls} = setup(mode,{rom,ram,savedRom:rom});
        await session.poll();
        assert.equal(session.current().value,41);
        assert.equal(calls.includes('MHD'),mode==='auto');
        assert(!calls.includes('550D'));
        for (const opts of [{rom},{rom,ram,savedRom:'OLDROM'}]) {
            const b = setup(mode,opts);
            await b.session.poll();
            assert.equal(b.session.route,'bm3');
            assert.equal(b.session.current(),null);
            assert(!b.calls.includes('RAM'));
        }
    }
    const opts = {bmw:102,obd:102};
    const {session} = setup('auto',opts);
    await session.poll();
    assert.equal(session.current().value,40);
    opts.obd = 51;
    await session.poll();
    assert(session.conflict);
    assert.equal(session.current(),null);
    opts.bmw = opts.obd = 0;
    await session.poll();
    assert.equal(session.current(),null);
    opts.bmw = 102;
    opts.obd = null;
    await session.poll();
    assert.equal(session.current().value,40);
    session.sample.at -= 10000;
    assert.equal(session.current(),null);
    opts.bmw = null;
    await session.poll();
    assert.equal(session.current(),null);
    for (const mode of ['manual','MHD','550D','OBD52']) {
        const s = setup(mode,{bmw:0,obd:0});
        await s.session.poll();
        assert.deepEqual(s.calls,mode==='manual'?[]:[mode]);
        if (mode==='550D'||mode==='OBD52') assert.equal(s.session.current().value,0);
    }
    const offline = setup('auto',{offline:true});
    await offline.session.poll();
    assert.deepEqual(offline.calls,[]);
    console.log('Fuel source selection passed');
}
run().catch(e=>{console.error(e);process.exitCode=1});
