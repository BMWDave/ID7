'use strict';
// Run after python3 kit/tools/build.py --preview-only jinetix_flex_fuel
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const stage = path.resolve(__dirname, '../../dist/jinetix_flex_fuel');
const js = path.join(stage, 'source/javascript');
const { Diag } = require(path.join(js,'kit/diag'));
const { MhdReader } = require(path.join(js,'mhd'));
const fromHex = str => Array.from(Buffer.from(str, 'hex'));
let family = '5d55', sample = '0028', refuse = false, stock = false;
const requests = [];
Diag.prototype.init = async function () { this.available = true; };
Diag.prototype.physical = async function (addr, sid, data, ms, accept) {
    assert.strictEqual(addr, 18);
    const key = Buffer.from([sid,...data]).toString('hex');
    requests.push(key);
    let reply;
    if (key === '2f044d4844') reply = stock ? '7f2f31' : '6f044d4844320120';
    else if (key === '22f101') reply = '62f101080000' + family + '503c05';
    else if (key === '22f102') reply = '7f2231';
    else if (/^2c03f30[13]$/.test(key)) reply = '6c' + key.slice(2);
    else if (/^2c02f30[13]14b00060c201b00060d201$/.test(key))
        reply = refuse && data[2] === 3 ? '7f2c31' : '6c' + key.slice(2,8);
    else if (/^22f30[13]$/.test(key)) {
        if (!sample) return null;
        reply = '62' + key.slice(2) + sample;
    } else throw Error('Unexpected request ' + key);
    const bytes = fromHex(reply);
    assert(accept(bytes));
    return bytes;
};
async function test() {
    const diag = new Diag({},console);
    const link = { available: true, queue: fn => fn() };
    let enabled = true;
    const reader = new MhdReader(link, diag, () => enabled, () => 5);
    const poll = async () => { reader.poller.nextAt = 0; await reader.poll(); };
    await poll();
    assert.strictEqual(reader.current().value,40);
    assert.strictEqual(reader.current().active,0);
    reader.poller.lastGood -= 10000;
    assert.strictEqual(reader.current(),null);
    sample = '2800'; await poll(); assert.strictEqual(reader.current().value,0);
    sample = '28ff'; await poll(); assert.strictEqual(reader.current(),null);
    sample = '2628'; await poll(); assert.strictEqual(reader.current().active,38);
    sample = ''; await poll(); assert.strictEqual(reader.current(),null);
    reader.reset(); requests.length = 0; family = '5c64'; await poll();
    assert.strictEqual(reader.status(),'unsupported-rom');
    assert(!requests.some(x => x.startsWith('2c')));
    reader.reset(); stock = true; requests.length = 0; await poll();
    assert.deepStrictEqual(requests,['2f044d4844']);
    reader.reset(); stock = false; family = '5d55'; refuse = true; sample = '0028'; await poll();
    assert.strictEqual(requests.pop(),'22f301'); assert.strictEqual(reader.current().value,40);
    reader.reset(); refuse = false; enabled = false; requests.length = 0; await poll();
    assert.strictEqual(requests.length,0);
    console.log('MHD adapter tests passed');
    const out = path.join(stage,'simulated');
    fs.mkdirSync(out,{recursive:true});
    const hu = require('./hu-stub').headUnit(stage,{dataDir:out, fresh:true,
        sets:{demo:'off',pullGuard:false,pumpName:'91'},
        image:async (name,cv) => fs.writeFileSync(path.join(out,page+'.png'),Buffer.isBuffer(cv)?cv:cv.png())});
    let page = 'Ethanol';
    hu.start();
    await hu.loopFn();
    await new Promise(r=>setTimeout(r,800));
    assert.strictEqual(requests[requests.length-1],'22f303');
    for (page of ['Refuel','History','Source','Readiness']) await hu.handlers.BTN_PAGE({});
    console.log('Simulated app passed',out);
}
test().then(()=>process.exit(0),err=>{console.error(err);process.exit(1);});
