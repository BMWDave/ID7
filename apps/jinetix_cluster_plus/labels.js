'use strict';
const fs=require('fs'),path=require('path');
const defaults={
    SPORT:'SPORT','SPORT PLUS':'SPORT+','SPORT INDIVIDUAL':'SPORT (I)',
    COMFORT:'COMFORT','COMFORT PLUS':'COMFORT+','COMFORT INDIVIDUAL':'COMFORT (I)',
    'ECO PRO':'ECO PRO','ECO PRO PLUS':'ECO PRO+','ECO PRO INDIVIDUAL':'ECO PLUS (I)',
    ADAPTIVE:'ADAPTIVE'
};
const modes=Object.keys(defaults);
const keys='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()+-. ';
function valid(text){
    return typeof text==='string'&&text.trim()!==''&&text.length<=20&&
        Array.from(text).every(c=>keys.includes(c));
}
function open(dir){
    const file=path.join(dir,'mode-labels.json');
    let labels={};
    try{
        const data=JSON.parse(fs.readFileSync(file,'utf8'));
        modes.forEach(m=>{if(valid(data[m]))labels[m]=data[m].trim();});
    }catch(e){if(e.code!=='ENOENT')console.warn('Invalid drive mode labels');}
    return {
        get:m=>labels[m]||defaults[m]||null,
        save(m,text){
            if(modes.indexOf(m)<0||!valid(text))throw Error('Invalid label');
            const next=Object.assign({},labels);
            if(text.trim()===defaults[m])delete next[m];
            else next[m]=text.trim();
            fs.writeFileSync(file+'.tmp',JSON.stringify(next));
            fs.renameSync(file+'.tmp',file);
            labels=next;
        }
    };
}
module.exports={defaults,modes,keys,valid,open};
