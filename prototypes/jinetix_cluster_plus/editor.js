'use strict';
const $ = id => document.getElementById(id);
const stage = $('stage'), app = 'jinetix_cluster_plus';
const names = {mode:'Drive mode', ethanol:'Ethanol', coolant:'Coolant', oil:'Oil', boost:'Boost',flap:'Exhaust flap',shift:'Shift lights',strip:'Redline A',stripB:'Redline B'};
const isStrip=id=>id==='strip'||id==='stripB';
const fields = ['sample','align','x','y','size','weight','color','visible'];
const photos = {}, histories = {};
let profile, layout, selected = 'mode', drag;
function modeColor(text) {
    if(/^SPORT\b/.test(text))return '#ff4144';
    if(/^COMFORT\b/.test(text))return '#ffcf40';
    if(/^ECO (?:PRO|PLUS)\b/.test(text))return '#32aaff';
    return '#f4f7fb';
}
function defaults() {
    const item = (sample,x,y,size,visible=true) => ({sample,align:'center',x:Math.round(x*1920/1632),y,size,weight:600,color:'#f4f7fb',visible});
    if(profile==='codedM') return {
        mode:{...item('SPORT+',0,390,24),x:279,align:'left'},
        ethanol:{...item('E40 (38)',0,678,20),x:67,align:'left'},
        coolant:{...item('C: 196°F',0,686,17),x:1834,align:'left'},
        oil:{...item('O: 214°F',0,686,17),x:1757,align:'left'},
        boost:{...item('14.2 PSI',0,254,20),x:396,align:'left'},
        flap:{...item('OPEN',0,440,26),x:285,align:'left'},
        stripB:{...item('Strip B',0,0,16,false),...Redline.segment(1)},
        strip:{...item('Strip',0,0,16,false),...Redline.config()},
        shift:{...item('6500',816,143,46,false),redline:6500}
    };
    return {
        mode:item('SPORT+',816,603,36),
        ethanol:item('E40 (38)',346,562,39),
        coolant:item('C: 196°F',1255,563,26), oil:item('O: 214°F',1255,606,26),
        boost:item('14.2 PSI',816,215,20,false),flap:{...item('OPEN',0,243,26,false),x:279,align:'left'},
        stripB:{...item('Strip B',0,0,16,false),...Redline.segment(1)},
        strip:{...item('Strip',0,0,16,false),...Redline.config()},
        shift:{...item('6500',816,143,46,false),redline:6500}
    };
}
function validate(data) {
    if (data.app !== app || data.version !== 1 || data.profile !== profile) throw Error('Choose the matching cluster profile before importing.');
    const out=defaults();
    for(const id of Object.keys(out)) {
        const w=data.widgets[id];
        if(isStrip(id)){
            if(w)Object.assign(out[id],Redline.segment(id==='stripB'?1:0,w),{visible:w.visible===true});
            continue;
        }
        if((id==='flap'||id==='shift')&&!w)continue;
        if(id==='shift'&&w&&Number.isInteger(w.redline)&&w.redline>=4500&&w.redline<=7500&&w.redline%100===0)
            out.shift.redline=w.redline;
        if(id==='boost'&&w)out.boost.boostNumber=w.boostNumber===true;
        if(data.width===1632 && w && Number.isInteger(w.x)) w.x=Math.round(w.x*1920/1632);
        if(![1632,1920].includes(data.width)||data.height!==720) throw Error('Unexpected canvas size.');
        if(w && w.align===undefined)w.align='center';
        if(!w || !['left','center','right'].includes(w.align) || typeof w.sample!=='string' || !w.sample.trim() || w.sample.length>22 ||
            typeof w.color!=='string' || !/^#[0-9a-f]{6}$/i.test(w.color) || typeof w.visible!=='boolean' ||
            ![400,500,600,700].includes(w.weight) || ['x','y','size'].some(k=>!Number.isInteger(w[k]) ||
            w[k]<Number($(k).min) || w[k]>Number($(k).max))) throw Error('Invalid layout values.');
        if(id==='boost'&&profile==='codedM'&&w.x===987&&w.y===364&&w.size===36&&w.align==='center')continue;
        for(const k of fields) out[id][k]=w[k];
    }
    return out;
}
function snapshot() {
    return JSON.stringify({app,version:1,profile,fontFamily:"Barlow",width:1920,height:720,widgets:layout},null,2);
}
function save() {
    try { localStorage.setItem(app+profile,snapshot()); $('msg').textContent='Saved locally'; }
    catch { $('msg').textContent='Storage unavailable · Export to save'; }
}
function remember() {
    const h=histories[profile];
    h.push(snapshot());
    if(h.length>60) h.shift();
}
function dialArt() {
    const sport=profile==='sport', perf=profile==='performance';
    const accent=perf?'#71bdf5':'#f33e31';
    function label(x,y,text,size,color='#ebf1fb',weight=500) {
        return '<text x="'+x+'" y="'+y+'" fill="'+color+'" text-anchor="middle" font-size="'+size+'" font-weight="'+weight+'">'+text+'</text>';
    }
    let art='<rect width="1632" height="720" fill="url(#sky)"/>';
    for(const right of [false,true]) {
        const X=x=>right?1632-x:x;
        const path=sport?'M520 94H228L93 239V432L189 507H468':'M540 93H345Q279 93 221 151L113 259Q74 298 74 360V419L159 509H462';
        art+='<g transform="'+(right?'translate(1632 0) scale(-1 1)':'')+'"><path d="'+path+'" fill="url(#dial)" stroke="#9da9b8" stroke-width="4"/><path d="'+path+'" transform="translate(9 8) scale(.98 .965)" stroke="'+accent+'" stroke-width="6" fill="none"/></g>';
        for(let i=0;i<=40;i++){
            const a=i/40, x=130+295*Math.pow(a,2.1), y=451-316*Math.sin(a*1.45);
            const dx=Math.cos(a*1.55),dy=Math.sin(a*1.55),len=i%5?9:23;
            art+='<path d="M'+X(x)+' '+y+' L'+X(x+dx*len)+' '+(y+dy*len)+'" stroke="'+(i===0?accent:'#bdc9d9')+'" stroke-width="'+(i%5?2:4)+'"/>';
            if(i%5===0)art+=label(X(x+dx*54),y+dy*54+10,right?i/5:i*4,29);
        }
        art+=label(X(355),380,right?'P':'0',107,'#fff',600)+label(X(355),426,right?'1/min × 1000':'mph',22,'#b4becd');
        art+='<path d="M'+X(65)+' 552v59h'+(right?'-':'')+'165" stroke="#53616f" stroke-width="9" fill="none"/><path d="M'+X(65)+' 552v59h'+(right?'-':'')+'90" stroke="#eef4fe" stroke-width="9" fill="none"/>';
        art+=label(X(150),579,right?'TEMP':'½',24);
    }
    art+='<path d="M638 528L783 307H849L994 528" fill="#17202c" stroke="#55687d" stroke-width="3"/><path d="M816 327V536" stroke="#adbbc8" stroke-dasharray="17 22" stroke-width="3"/>';
    art+=label(816,102,perf?'M40i':'M',38,'#ecf1fb',700)+label(816,143,sport?'SPORT VIEW':'',18,'#92a7bc');
    art+=label(550,693,'10:42',26)+label(1082,693,'+72°F',26);
    $('base').innerHTML=art;
}
let animation,phase=0;
function stopAnimation(){
    clearInterval(animation);animation=null;phase=0;
    $('sweep').textContent='Animate shift lights';
}
$('sweep').onclick=()=>{
    if(animation){stopAnimation();render();return;}
    const start=Date.now();
    phase=1;$('sweep').textContent='Stop animation';render();
    animation=setInterval(()=>{
        const next=shiftPreview(Date.now()-start);
        if(phase!==next){phase=next;render();}
    },100);
};
let zoom=1,focusId='',factory=false;
function frameSelection(force=false){
    const factor=adjusting()?1:zoom;
    const key=[selected,profile,factor].join('/');
    if(!force&&focusId===key)return;
    focusId=key;
    const compact=factor>1&&isStrip(selected);
    const w=1920/factor,h=(compact?420:720)/factor,p=layout[selected];
    stage.style.aspectRatio=w+' / '+h;
    const x=Math.min(1920-w,Math.max(0,p.x-w/2)),y=Math.min(720-h,Math.max(0,p.y-h/2));
    stage.setAttribute('viewBox',[x,y,w,h].join(' '));
    for(const b of $('zoom').children)b.classList.toggle('active',+b.dataset.z===factor);
}
for(const b of $('zoom').children)b.onclick=()=>{
    if(adjusting())editPhoto(false);
    zoom=+b.dataset.z;frameSelection(true);stage.focus({preventScroll:true});
};
$('compare').onclick=()=>{factory=!factory;render();};
$('both').onclick=()=>{
    remember();layout.strip.visible=layout.stripB.visible=true;factory=false;controls();save();
};
for(const [label,symbol,dx,dy] of [['Left','←',-1,0],['Up','↑',0,-1],['Down','↓',0,1],['Right','→',1,0]]){
    const b=document.createElement('button');b.textContent=symbol;b.setAttribute('aria-label','Move '+label.toLowerCase());
    b.onclick=()=>{
        const w=layout[selected],step=+$('step').value;
        remember();move(w.x+dx*step,w.y+dy*step);save();
    };
    $('step').parentElement.append(b);
}
function samples(){
    const box=$('test'),w=layout[selected];
    box.replaceChildren();
    const preset={mode:['SPORT+','SPORT (I)','COMFORT','ECO PRO'],flap:['OPEN','CLOSED'],ethanol:['E40','E40 (38)','E100 (100)']}[selected];
    if(preset)for(const value of preset){
        const b=document.createElement('button');b.textContent=value;
        b.classList.toggle('active',w.sample===value);
        b.onclick=()=>{remember();w.visible=true;w.sample=value;controls();save();};
        box.append(b);
    }
    if(selected==='boost'||selected==='shift'){
        const rpm=selected==='shift',slider=document.createElement('input'),out=document.createElement('output');
        Object.assign(slider,{type:'range',min:0,max:rpm?8000:30,step:rpm?50:0.1,value:parseFloat(w.sample)||0});
        slider.setAttribute('aria-label',rpm?'Test RPM':'Test boost');
        const update=()=>{out.textContent=slider.value+(rpm?' rpm':' psi');};
        let started=false;
        slider.oninput=()=>{
            if(!started){remember();started=true;}
            stopAnimation();w.visible=true;w.sample=slider.value;
            $('sample').value=w.sample;$('visible').value='1';update();render();save();
        };
        slider.onchange=()=>{started=false;controls();};
        update();box.append(slider,out);
    }
}
function stripsOverlap(a,b){
    const endX=Math.min(a.x+a.w,b.x+b.w),endY=Math.min(a.y+a.h,b.y+b.h);
    for(let y=Math.max(a.y,b.y);y<endY;y++){
        for(let x=Math.max(a.x,b.x);x<endX;x++){
            if(a.pixels[4*((y-a.y)*a.w+x-a.x)+3]&&b.pixels[4*((y-b.y)*b.w+x-b.x)+3])return true;
        }
    }
    return false;
}
function render() {
    frameSelection();
    const p=layout[selected];
    $('position').textContent=factory?'Factory view · overlays hidden':names[selected]+'   /   X '+p.x+'   Y '+p.y+(p.visible?'':'   ·   hidden');
    $('compare').textContent=factory?'Show overlays':'Factory view';
    $('compare').setAttribute('aria-pressed',String(factory));

    $('widgets').style.visibility=factory?'hidden':'';

    for(const b of $('step').parentElement.children)b.disabled=factory||adjusting()||$('preview').checked;

    const clean=$('preview').checked;
    $('marks').style.display=factory||clean||!$('guides').checked?'none':'';
    $('widgets').replaceChildren();
    const warnings=[],boxes=[],strips={};
    for(const [id,w] of Object.entries(layout)){
        if(!w.visible&&!(id==='shift'&&phase))continue;
        const el=(name,attrs)=>{const n=document.createElementNS(stage.namespaceURI,name);for(const k in attrs)n.setAttribute(k,attrs[k]);return n;};
        const g=el('g',{'data-id':id,transform:'translate('+w.x+' '+w.y+')'});
        if(isStrip(id)){
            const img=Redline.raster(w,selected===id&&$('guideStrip').checked&&!clean);
            if(!Redline.fits(img)){warnings.push(names[id]+' · check endpoints and bounds');continue;}
            strips[id]=img;
            const cv=document.createElement('canvas');
            cv.width=img.w;cv.height=img.h;
            cv.getContext('2d').putImageData(new ImageData(img.pixels,img.w,img.h),0,0);
            g.append(el('image',{x:img.x-w.x,y:img.y-w.y,width:img.w,height:img.h,href:cv.toDataURL()}));
            $('widgets').append(g);
        }else if(id==='shift'){
            const meter=shiftLights(phase||shiftStage(Number(w.sample),w.redline),w);
            g.setAttribute('transform','translate('+meter.x+' '+meter.y+')');
            g.append(el('rect',{width:meter.w,height:meter.h,fill:'transparent'}));
            for(const part of meter.parts)g.append(el('polygon',{points:part.points.join(' '),fill:part.color}));
            $('widgets').append(g);
        }else if(id==='flap'){
            const state=w.sample.trim().toUpperCase();
            if(!['OPEN','CLOSED'].includes(state)){warnings.push('Use OPEN or CLOSED for exhaust flap');continue;}
            const width=Math.round(w.size*174/82),x=w.align==='left'?0:w.align==='right'?-width:-width/2;
            const box=el('foreignObject',{x,y:-w.size/2,width,height:w.size});
            const icon=document.createElement('div');
            icon.style.cssText='width:100%;height:100%;mask:url(exhaust.svg) center/contain no-repeat;background:'+(state==='OPEN'?'#43dc75':'#939ba4');
            box.append(icon);g.append(box);$('widgets').append(g);
        }else if(id==='boost'){
            const meter=boostMeter(w.sample,w);
            if(!meter){warnings.push('Enter a numeric boost sample');continue;}
            g.setAttribute('transform','translate('+meter.x+' '+meter.y+')');
            for(const [x1,y1,x2,y2,width,stroke] of meter.lines)
                g.append(el('line',{x1,y1,x2,y2,stroke,'stroke-width':width,'stroke-linecap':'round'}));
            for(const [str,x,y,size,fill] of meter.labels){
                const label=el('text',{x,y,fill,'font-weight':600,'font-size':size,'text-anchor':'middle'});
                label.textContent=str;g.append(label);
            }
            g.append(el('rect',{width:meter.w,height:meter.h,fill:'transparent'}));
            $('widgets').append(g);
        }else{
            const t=el('text',{'text-anchor':{center:'middle',left:'start',right:'end'}[w.align],'dominant-baseline':'central','font-size':w.size,'font-weight':w.weight,fill:id==='mode'?modeColor(w.sample):w.color});
            t.textContent=w.sample;
            g.append(t);$('widgets').append(g);
        }
        const origin=g.transform.baseVal.getItem(0).matrix;
        const b=g.getBBox(), left=origin.e+b.x, top=origin.f+b.y, right=left+b.width, bottom=top+b.height;
        if(bottom>=646)warnings.push(names[id]+' in lower band');
        if(left<0||right>1920||top<0||bottom>720)warnings.push(names[id]+' clipped');
        for(const q of boxes){
            if(left>=q.right||right<=q.left||top>=q.bottom||bottom<=q.top)continue;
            if(strips[id]&&strips[q.id]&&!stripsOverlap(strips[id],strips[q.id]))continue;
            warnings.push(names[id]+' overlaps '+names[q.id]);
        }
        boxes.push({id,left,right,top,bottom});
        g.prepend(el('rect',{x:b.x-6,y:b.y-4,width:b.width+12,height:b.height+8,rx:5,fill:'transparent',stroke:!clean&&id===selected?'#75c8ff':'none','stroke-width':1.5,'vector-effect':'non-scaling-stroke'}));
    }
    $('note').textContent=warnings.join(' · ')||'Native indicators and warnings require in-car verification.';
    $('undo').disabled=!histories[profile].length;
}
for(let rpm=4500;rpm<=7500;rpm+=100)$('redline').add(new Option(String(rpm),String(rpm)));
$('redline').onchange=()=>{
    remember();layout.shift.redline=Number($('redline').value);render();save();
};
$('boostNumber').onchange=()=>{remember();layout.boost.boostNumber=$('boostNumber').checked;render();save();};
const stripInputs={};
for(const [key,[label,initial,min,max,step=1]] of Object.entries(Redline.fields)){
    if(key==='x'||key==='y')continue;
    const wrap=document.createElement('label'),input=document.createElement('input');
    Object.assign(input,{type:'number',min,max,step,id:'strip-'+key});
    wrap.append(label,input);$('stripFields').append(wrap);stripInputs[key]=input;
    input.oninput=()=>{
        if(!input.value||!input.checkValidity())return;
        remember();layout[selected][key]=Number(input.value);render();save();
    };
    input.onblur=()=>{input.value=layout[selected][key];};
}
$('guideStrip').onchange=render;
$('resetStrip').onclick=()=>{
    remember();layout[selected]=defaults()[selected];$('guideStrip').checked=false;controls();save();
};
function controls(){
    $('title').textContent=names[selected];samples();
    const strip=isStrip(selected);
    $('stripOptions').hidden=!strip;
    $('resetStrip').textContent=selected==='stripB'?'Reset B':'Reset A';
    for(const key of ['sample','align','size','weight','color'])$(key).parentElement.hidden=strip;
    for(const [key,input] of Object.entries(stripInputs))if(strip)input.value=layout[selected][key];
    if(selected!=='shift'&&animation)stopAnimation();
    $('redlineOption').hidden=selected!=='shift';
    $('redline').value=layout.shift.redline;
    $('sweep').hidden=selected!=='shift';
    $('boostOption').hidden=selected!=='boost';
    $('boostNumber').checked=!!layout.boost.boostNumber;
    for(const k of fields)$(k).value=k==='visible'?Number(layout[selected][k]):layout[selected][k];
    for(const b of $('layers').children){
        b.classList.toggle('active',b.dataset.key===selected);
        b.classList.toggle('muted',!layout[b.dataset.key].visible);
    }
    $('details').textContent=({strip:'X and Y anchor the strip. Left and right offsets move each end before rotation. Negative curve bows upward. Match these values in the car under Redline.',shift:'Enter sample RPM or animate the sweep. The simulator redline is saved with this profile.',flap:'Use OPEN for green or CLOSED for gray. Unknown readings hide the icon.',ethanol:'E40 (38) shows the sensor percentage followed by the active percentage used by the tune.',mode:'Drive mode colors follow the mode automatically. Try SPORT+, SPORT (I) or ECO PLUS (I).',boost:'The vehicle uses live boost. Enter a sample pressure from 0 to 30 psi to change the meter fill.'})[strip?'strip':selected]||'Display samples only. Edit the text to check different values and units.';
    render();
}
// Apply adjustments in panel coordinates, outside the original reference crop.
const photoKeys={}, initial={Width:100,Height:100,X:0,Y:0,Angle:0};
let calibration,photoKey;
const adjusting=()=>!$('calibration').hidden;
function editPhoto(on){
    $('calibration').hidden=!on;
    $('alignPhoto').setAttribute('aria-expanded',String(on));
    $('alignPhoto').classList.toggle('active',on);
    stage.classList.toggle('adjusting',on);
    if(layout)render();
    if(on)stage.focus({preventScroll:true});
}
function applyPhoto(persist=true,typing=null){
    const {X,Y,Width,Height,Angle}=calibration;
    $('photoTransform').setAttribute('transform',
        'translate('+(960+X)+' '+(360+Y)+') rotate('+Angle+') scale('+Width/100+' '+Height/100+') translate(-960 -360)');
    for(const k in initial){
        const field=$('photo'+k);
        if(field!==typing)field.value=calibration[k];
    }
    $('widthSlider').value=Width;$('heightSlider').value=Height;
    if(persist)try{localStorage.setItem(photoKey,JSON.stringify(calibration));}
    catch{$('msg').textContent='Photo adjustments could not be saved';}
}
function setOffset(x,y){
    calibration.X=Math.max(-3840,Math.min(3840,Math.round(x)));
    calibration.Y=Math.max(-1440,Math.min(1440,Math.round(y)));
    applyPhoto();
}
function loadCalibration(reference){
    editPhoto(false);
    $('alignPhoto').hidden=!reference&&!photos[profile];
    photoKey=app+'.photo.'+profile+'.'+(reference?'reference':photoKeys[profile]);
    calibration={...initial};
    let saved;
    try{saved=JSON.parse(localStorage.getItem(photoKey));}catch{}
    for(const k in initial){
        const input=$('photo'+k),v=saved&&saved[k];
        if(Number.isFinite(v)&&v>=+input.min&&v<=+input.max)calibration[k]=v;
    }
    applyPhoto(false);
}
for(const k in initial){
    const input=$('photo'+k);
    input.oninput=()=>{
        if(!input.value||!input.validity.valid)return;
        calibration[k]=input.valueAsNumber;applyPhoto(true,input);
    };
    input.onchange=()=>applyPhoto(false);
    const slider=$(k.toLowerCase()+'Slider');
    if(slider)slider.oninput=()=>{calibration[k]=slider.valueAsNumber;applyPhoto();};
}
$('alignPhoto').onclick=()=>editPhoto(!adjusting());
$('donePhoto').onclick=()=>editPhoto(false);
$('resetPhoto').onclick=()=>{calibration={...initial};applyPhoto();};
function switchProfile(){
    stopAnimation();factory=false;focusId='';
    profile=$('profile').value;
    histories[profile]=histories[profile]||[];
    layout=defaults();$('msg').textContent='';
    try{const saved=localStorage.getItem(app+profile);if(saved)layout=validate(JSON.parse(saved));}catch{$('msg').textContent='Using defaults';}
    $('base').style.display=photos[profile]?'none':'';
    $('back').removeAttribute('href');
    if(photos[profile])$('back').setAttribute('href',photos[profile]);
    const reference=profile==='codedM'&&!photos[profile];
    if(reference){
        $('base').style.display='none';
        $('back').setAttribute('href','local/m-road.png');
    }
    // Map the full, unmodified photo into a screen-sized viewport. Approximate only.
    for(const [key,value] of Object.entries(reference?
        {x:-121,y:-259,width:1889,height:1416,transform:'rotate(1 816 360)'}:
        {x:0,y:0,width:1632,height:720,transform:''})) $('back').setAttribute(key,value);
    loadCalibration(reference);
    $('clear').hidden=!photos[profile];
    dialArt();controls();
}
for(const id in names){
    const b=document.createElement('button');b.textContent=names[id];b.dataset.key=id;
    b.onclick=()=>{selected=id;factory=false;if(isStrip(id)&&!layout[id].visible){remember();layout[id].visible=true;save();}controls();stage.focus({preventScroll:true});};$('layers').append(b);
}
for(const k of fields) {
    const input=$(k);
    let editing=false;
    input.oninput=()=>{
        if(!input.checkValidity()||!input.value.trim())return;
        if(!editing)remember();
        editing=true;
        layout[selected][k]=k==='visible'?input.value==='1':['sample','color','align'].includes(k)?input.value.trim():Number(input.value);
        render();save();
    };
    input.onblur=input.onchange=()=>{editing=false;controls();};
}
function move(x,y){
    layout[selected].x=Math.round(Math.max(0,Math.min(1920,x)));
    layout[selected].y=Math.round(Math.max(0,Math.min(720,y)));
    controls();
}
const point=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(stage.getScreenCTM().inverse());
stage.onpointerdown=e=>{
    if(adjusting()&&!drag){
        const p=point(e);
        drag={photo:true,id:e.pointerId,dx:calibration.X-p.x,dy:calibration.Y-p.y};
        stage.focus({preventScroll:true});stage.setPointerCapture(e.pointerId);return;
    }
    const g=e.target.closest('[data-id]');if(!g||$('preview').checked||drag)return;
    stage.focus();selected=g.dataset.id;
    const p=point(e),w=layout[selected];
    drag={dx:w.x-p.x,dy:w.y-p.y,id:e.pointerId};stage.setPointerCapture(e.pointerId);controls();
};
stage.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    if(drag.photo){const p=point(e);setOffset(p.x+drag.dx,p.y+drag.dy);return;}
    if(!drag.moved){remember();drag.moved=true;}
    const p=point(e);move(p.x+drag.dx,p.y+drag.dy);
};
stage.onlostpointercapture=()=>{if(drag&&drag.moved)save();drag=null;};
stage.onkeydown=e=>{
    const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(adjusting()){
        if(e.key==='Escape')editPhoto(false);
        if(!d)return;
        e.preventDefault();const step=e.shiftKey?10:1;
        setOffset(calibration.X+d[0]*step,calibration.Y+d[1]*step);return;
    }
    if(!d||factory||$('preview').checked)return;
    e.preventDefault();remember();const w=layout[selected],n=e.shiftKey?10:1;move(w.x+d[0]*n,w.y+d[1]*n);save();
};
$('undo').onclick=()=>{layout=validate(JSON.parse(histories[profile].pop()));controls();save();};
$('profile').onchange=switchProfile;
$('guides').onchange=$('preview').onchange=render;
$('photo').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    e.target.value='';const key=profile,url=URL.createObjectURL(f), img=new Image();img.src=url;
    try{await img.decode();URL.revokeObjectURL(photos[key]);photos[key]=url;photoKeys[key]=[f.size,f.lastModified,img.naturalWidth,img.naturalHeight].join('-');if(profile===key)switchProfile();}
    catch{URL.revokeObjectURL(url);$('msg').textContent='Cannot read photo. Try PNG or JPEG.';}
};
$('clear').onclick=()=>{URL.revokeObjectURL(photos[profile]);delete photos[profile];switchProfile();};
$('export').onclick=()=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([snapshot()],{type:'application/json'}));a.download=app+'-'+profile+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$('load').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;e.target.value='';
    try{const data=validate(JSON.parse(await f.text()));remember();layout=data;controls();save();}
    catch(err){$('msg').textContent='Import failed. '+err.message;}
};
switchProfile();

// The photo is local to this checkout. Keep the original three profiles intact.
const photoProbe=new Image();
photoProbe.onload=()=>{
    const option=new Option('M · Photo reference','codedM');
    $('profile').prepend(option);
    if(profile==='road'&&!histories.road.length&&!photos.road){
        $('profile').value='codedM';
        $('guides').checked=false;
        selected='mode';
        switchProfile();
    }
};
photoProbe.src='local/m-road.png';

// Recheck glyph bounds after offline fonts replace the browser fallback.
document.fonts.addEventListener('loadingdone',render);

$('car').onclick=()=>{
    const rows=$('rows');
    rows.replaceChildren();
    for(const title of ['Readout','Panel X','Panel Y','Size','Align']){
        const h=document.createElement('strong');h.textContent=title;rows.append(h);
    }
    for(const [id,title] of Object.entries(names)){
        if(isStrip(id))continue;
        const label=document.createElement('span');label.textContent=title;rows.append(label);
        for(const k of ['x','y','size','align']){
            const input=$(k).cloneNode(true);
            input.id=id+'-'+k; input.required=true;input.value=layout[id][k];
            input.setAttribute('aria-label',title+' '+k);
            rows.append(input);
        }
    }
    $('coords').showModal();
};
$('cancel').onclick=()=>$('coords').close();
$('transfer').onsubmit=e=>{
    e.preventDefault();remember();
    for(const id in names)if(!isStrip(id))for(const k of ['x','y','size','align'])layout[id][k]=k==='align'?$(id+'-'+k).value:Number($(id+'-'+k).value);
    $('coords').close();controls();save();
};

$('sheet').onclick=()=>{
    const profileName=$('profile').selectedOptions[0].textContent;
    $('reportProfile').textContent=profileName+' · 1920 × 720 · simulated layout';
    const readouts=[['Readout','X','Y','Size','Align']];
    for(const [id,name] of Object.entries(names)){
        if(isStrip(id))continue;
        const w=layout[id];
        readouts.push([name,w.x,w.y,w.size,w.align]);
    }
    const strips=[['Redline','A','B']];
    for(const [k,[label]] of Object.entries(Redline.fields))
        strips.push([label,layout.strip[k],layout.stripB[k]]);
    const groups=[readouts,strips];
    $('tables').replaceChildren();
    for(const rows of groups){
        const table=document.createElement('table');
        rows.forEach((row,i)=>{
            const tr=table.insertRow();
            for(const value of row){
                const cell=document.createElement(i?'td':'th');
                cell.textContent=value;tr.append(cell);
            }
        });
        $('tables').append(table);
    }
    $('download').onclick=()=>{
        const text=['Cluster Plus · '+profileName+' · 1920 × 720',...groups.map(rows=>rows.map(row=>row.join('\t')).join('\n'))].join('\n\n');
        const a=document.createElement('a');
        a.download='Cluster-Plus-'+profile+'.txt';
        a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    };
    $('report').showModal();
};
$('closeReport').onclick=()=>$('report').close();
