'use strict';
const fs = require('fs');
const path = require('path');
// Stable order shared with the Mac editor. X follows the alignment anchor. Y is always centered.
const items = [
    ['mode','Drive mode','SPORT+',279,390,24,'left'],
    ['ethanol','Ethanol','E40 (38)',67,678,20,'left'],
    ['coolant','Coolant','C: 196°F',1834,686,17,'left'],
    ['oil','Oil','O: 214°F',1757,686,17,'left'],
    ['boost','Boost','14.2 PSI',396,254,20,'left'],
    ['flap','Exhaust flap','OPEN',285,440,26,'left'],
    ['shift','Shift lights','9',960,143,46,'center']
];
function defaults() {
    return items.map(a => ({x:a[3], y:a[4], size:a[5], enabled:false,align:a[6]||'center'}));
}
function valid(p) {
    return p && (p.align===undefined || ['center','left','right'].includes(p.align)) && Number.isInteger(p.x) && p.x>=0 && p.x<=1920 && Number.isInteger(p.y) &&
        p.y>=0 && p.y<=720 && Number.isInteger(p.size) && p.size>=16 && p.size<=92 && typeof p.enabled==='boolean';
}
function read(dir) {
    try {
        const data=JSON.parse(fs.readFileSync(path.join(dir,'panel-v1.json'),'utf8'));
        if(data.shift===undefined)data.shift=defaults()[6];
        if(data.shift&&(!Number.isInteger(data.shift.width)||data.shift.width<96||data.shift.width>450))delete data.shift.width;
        if(data.flap===undefined)data.flap=defaults()[5];
        if(items.every(a=>valid(data[a[0]]))){
            const b=data.boost;
            if(b.x===987&&b.y===364&&b.size===36&&(!b.align||b.align==='center'))
                data.boost=defaults()[4];
            return items.map(a=>Object.assign({align:'center'},data[a[0]]));
        }
    } catch(e) { if(e.code!=='ENOENT') return defaults(); }
    return defaults();
}
function save(dir,points) {
    if(points.length!==items.length || !points.every(valid)) throw Error('Invalid position');
    const file=path.join(dir,'panel-v1.json'), data={};
    items.forEach((a,i)=>{ data[a[0]]=points[i]; });
    fs.writeFileSync(file+'.tmp',JSON.stringify(data));
    fs.renameSync(file+'.tmp',file);
}
function nudge(p,key,delta) {
    const low=key==='size'?16:0, high={x:1920,y:720,size:92}[key];
    p[key]=Math.max(low,Math.min(high,p[key]+delta));
}
// FES can deliver either an enum name (e.g. COMFORT on the G01) or its numeric ID.
// Only render recognized modes. Never treat a missing or reserved value as Comfort.
const modes = {
    1:'SPORT', 2:'SPORT PLUS', 3:'SPORT INDIVIDUAL', 4:'COMFORT', 5:'COMFORT PLUS',
    6:'COMFORT INDIVIDUAL', 7:'ECO PRO', 8:'ECO PRO PLUS', 9:'ECO PRO INDIVIDUAL', 10:'ADAPTIVE',
    SPORT:'SPORT', SPORTSTANDARD:'SPORT', SPORTDYNAMIC:'SPORT',
    SPORTEXPERT:'SPORT PLUS', SPORTPLUS:'SPORT PLUS', SPORTINDIVIDUAL:'SPORT INDIVIDUAL',
    COMFORT:'COMFORT', COMFORTSTANDARD:'COMFORT', COMFORTPLUS:'COMFORT PLUS',
    COMFORTINDIVIDUAL:'COMFORT INDIVIDUAL', ADAPTIVE:'ADAPTIVE',
    ECOPRO:'ECO PRO', ECOPROEFFICIENT:'ECO PRO', ECOPROSTANDARD:'ECO PRO', ECOPROINDIVIDUAL:'ECO PRO INDIVIDUAL',
    ECOPROPLUS:'ECO PRO PLUS'
};
function driveMode(v) {
    if(typeof v!=='string' && typeof v!=='number')return null;
    const key=String(v).trim().toUpperCase().replace(/\+$/, 'PLUS').replace(/([A-Z])[ _-]+(?=[A-Z])/g,'$1');
    return Object.prototype.hasOwnProperty.call(modes,key)?modes[key]:null;
}
function temperature(raw,unit) {
    if(!Number.isInteger(raw)||raw<0||raw>=255)return null;
    return Math.round(unit==='F'?(raw-48)*1.8+32:raw-48)+'°'+unit;
}
function modeColor(text) {
    if(/^SPORT\b/.test(text))return '#ff4144';
    if(/^COMFORT\b/.test(text))return '#ffcf40';
    if(/^ECO PRO\b/.test(text))return '#32aaff';
    return '#f4f7fb';
}
function ethanol(sensor,active) {
    if(!Number.isInteger(sensor)||sensor<0||sensor>100)return null;
    return 'E'+sensor+(Number.isInteger(active)&&active>=0&&active<=100?' ('+active+')':'');
}
module.exports={ethanol,modeColor,items,defaults,read,save,nudge,driveMode,temperature};
