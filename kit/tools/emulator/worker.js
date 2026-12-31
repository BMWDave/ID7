'use strict';
// Each reload gets a fresh module cache, event loop and simulated transport.
const path = require('node:path');
const { headUnit } = require('../hu-stub');
const [stage, dataDir] = process.argv.slice(2);
process.env.MGU_RENDERER = 'software';
process.env.MGU_PANIC_DIR = dataDir;
const kit = name => require(path.join(stage, 'source/javascript/kit', name));
const { MARKER: kitMarker, BLOCK_SIZE, baseOf } = require(path.join(stage,'source/javascript/bm3_blocks'));
const { Diag } = kit('diag');
const { unitOf, toUnit, toLitres } = require(path.join(stage,'source/javascript/blend'));
const unit = () => unitOf(hu.settings.get('volumeUnit'));
const sim = { can: 40, active: 0, tank: 24, mode: 'online' };
let link;
Diag.prototype.init = async function () {
    link = this;
    this.available = sim.mode !== 'offline';
};
// Only synthetic replies, using the same fixtures as test_eca.js.
Diag.prototype.physical = async function (addr, sid, data, ms, accept) {
    if (!this.available || addr !== 18) return null;
    const key = Buffer.from([sid, ...data]).toString('hex');
    let reply;
    if (key === '2f044d4844') reply = ['stock','bm3','generic','conflict'].includes(sim.mode) ? '7f2f31' : '6f044d4844320120';
    else if (sid === 0x23 && sim.mode === 'bm3') {
        const marker = Buffer.alloc(255);
        marker.write('BM3_#R4C9L8S02_');
        // Synthetic block with one channel following the simulated gauge.
        const block = Buffer.alloc(BLOCK_SIZE, 0xff);
        block[150] = sim.can;
        const address = Buffer.from(data).readUInt32BE(1);
        const buf = address >= kitMarker ? marker : block;
        const offset = address - (buf === marker ? kitMarker : baseOf('R4C9L8S02'));
        if (offset < 0 || offset + data[5] > buf.length) return null;
        reply = '63' + buf.subarray(offset,offset+data[5]).toString('hex');
    } else if (sid === 0x23) reply = '7f2331';
    else if ((key === '22550d' || key === '0152') && ['generic','conflict'].includes(sim.mode)) {
        const val = key === '0152' && sim.mode === 'conflict' ? sim.active : sim.can;
        reply = (key === '0152' ? '4152' : '62550d') + Buffer.from([Math.round(val*255/100)]).toString('hex');
    }
    else if (key === '22f101') reply = '62f101080000' + (sim.mode === 'rom' ? '5c64' : '5d55') + '503c05';
    else if (key === '22f102') reply = '7f2231';
    else if (/^2c03f30[13]$/.test(key)) reply = '6c' + key.slice(2);
    else if (/^2c02f30[13]14b00060c201b00060d201$/.test(key))
        reply = sim.mode === 'fallback' && data[2] === 3 ? '7f2c31' : '6c' + key.slice(2,8);
    else if (/^22f30[13]$/.test(key) && sim.mode !== 'timeout')
        reply = '62' + key.slice(2) + Buffer.from([sim.active, sim.can]).toString('hex');
    else return null;
    const bytes = Array.from(Buffer.from(reply, 'hex'));
    return !accept || accept(bytes) ? bytes : null;
};

let tabs = [], selected = 0, targets = [], frame = 0;
const gauges = kit('gauges');
const drawFrame = gauges.frame;
gauges.frame = (cv, theme, names, index, badges) => {
    drawFrame(cv, theme, names, index, badges);
    selected = index;
    tabs = (cv.tabRects || []).map(r => ({ ...r, key: names[r.i], run: () => hu.display.onTab(r.i) }));
    targets = tabs.concat(cv.targets || []);
};
const hu = headUnit(stage, {
    live: true, fresh: true, dataDir,
    sets: { demo: 'off', pullGuard: false, interval: 2,
        pumpName: '91', tankMode: 'manual', tankSize: 65 },
    image: async (name, cv) => {
        process.send({ frame: ++frame, png: cv.png().toString('base64'), width: cv.w, height: cv.h,
            selected, targets: targets.map(({ x,y,w,h,key }) => ({ x,y,w,h,key })),
            volume: { name: unit().name, capacity: Number(toUnit(hu.settings.get('tankSize'),unit()).toFixed(unit().dec)) },
            sim: { ...sim, tank: Number(toUnit(Math.min(sim.tank,hu.settings.get('tankSize')),unit()).toFixed(unit().dec)) },
            settings: hu.settings.values });
    }
});
// Include the app's interactive controls in the software canvas.
hu.ctx.canvas = (w,h) => Object.assign(hu.display.canvas(w,h), { own: true });
const options = hu.spec.settings.filter(s => !['renderer','layout','pullGuard','interval','demo'].includes(s.key));
process.send({ options, title: hu.spec.title, version: hu.spec.version });
const feed = () => hu.feed('de.bmw.infotainment.KombiIF', 'statusRangeTankStatus', { fluidLevelFuelTank: sim.tank });
hu.settings.onChange(key => {
    if (key === 'tankSize') {
        sim.tank = Math.min(sim.tank,hu.settings.get('tankSize'));
        feed();
    }
});
const probe = () => hu.ui.comp('BTN_PROBE').emit('action', {});
process.on('message', async m => {
    if (m.action === 'press' && Number.isInteger(m.index)) {
        const target = targets[m.index];
        if (target && target.key === m.key) await target.run();
    } else if (m.action === 'probe') probe();
    else if (m.action === 'set') {
        const s = options.find(o => o.key === m.key);
        if (s && (s.steps || s.options.map(o => o[0])).includes(m.value)) hu.settings.set(s.key,m.value,'user');
    } else if (m.action === 'simulate') {
        const { key, value } = m;
        if (key === 'mode' && ['online','offline','timeout','stock','rom','fallback','bm3','generic','conflict'].includes(value)) {
            sim.mode = value;
            link.available = value !== 'offline';
            link.emit('available',link.available);
        } else if (key === 'tank' && Number.isFinite(value) && value > 0 && value <= 150 && m.unit === unit().key) {
            sim.tank = Math.min(hu.settings.get('tankSize'),toLitres(value,unit()));
        } else if (['can','active'].includes(key) && Number.isInteger(value) && value >= 0 && value <= 100) sim[key] = value;
        else return;
        feed();
        if (sim.mode !== 'bm3') probe();
    }
});
hu.start();
setInterval(feed, 1000);
setTimeout(feed, 50);
process.on('disconnect', () => process.exit());
