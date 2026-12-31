'use strict';
const fs = require('fs');
const path = require('path');
// Stable order shared with the Mac editor. X and Y denote the center of each label.
const items = [
    ['mode','Drive mode','SPORT PLUS',987,540,33],
    ['ethanol','Ethanol','E40',549,451,39],
    ['active','MHD Active','ACTIVE E40',549,497,24],
    ['map','Map slot','MAP 2',549,536,24],
    ['coolant','Coolant','COOLANT 196°F',1395,451,28],
    ['oil','Oil','OIL 214°F',1395,497,28],
    ['boost','Boost','14.2 PSI',987,364,36]
];
function defaults() {
    return items.map(a => ({x:a[3], y:a[4], size:a[5], enabled:false}));
}
function valid(p) {
    return p && Number.isInteger(p.x) && p.x>=0 && p.x<=1920 && Number.isInteger(p.y) &&
        p.y>=0 && p.y<=720 && Number.isInteger(p.size) && p.size>=16 && p.size<=92 && typeof p.enabled==='boolean';
}
function read(dir) {
    try {
        const data=JSON.parse(fs.readFileSync(path.join(dir,'panel-v1.json'),'utf8'));
        if(items.every(a=>valid(data[a[0]]))) return items.map(a=>data[a[0]]);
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
function driveMode(v) {
    const codes={1:'SPORT',2:'SPORT PLUS',3:'SPORT INDIVIDUAL',4:'COMFORT',5:'COMFORT PLUS',
        6:'COMFORT INDIVIDUAL',7:'ECO PRO',8:'ECO PRO',9:'ECO PRO',10:'ADAPTIVE'};
    return Object.prototype.hasOwnProperty.call(codes,v)?codes[v]:null;
}
function temperature(raw,unit) {
    if(!Number.isInteger(raw)||raw<0||raw>=255)return null;
    return Math.round(unit==='F'?(raw-48)*1.8+32:raw-48)+'°'+unit;
}
module.exports={items,defaults,read,save,nudge,driveMode,temperature};
