'use strict';
const L=require('./layout');
const vehicle='de.bmw.infotainment.vehicle.';
function create(ctx,makePanel) {
    const {settings,log,signals}=ctx;
    let saved=L.read(ctx.dataDir), running=!!settings.get('autoOverlay'), panic=false;
    let screen=false,zeroUntil=0,sample=null,expiry,previewTimer,output;
    let status='Idle',blocked=false;
    const values={},subs={};
    function parked(){return screen&&!panic&&Date.now()<zeroUntil;}
    function stopPreview(){clearTimeout(previewTimer);sample=null;}
    function paint(){
        const entries=[];
        if(!panic&&running)for(const k of Object.keys(values)){
            const i=Number(k);
            if(saved[i].enabled&&values[i]&&(!sample||sample.id!==i+1))
                entries.push({id:i+1,text:values[i],p:saved[i]});
        }
        if(sample&&parked())entries.push(sample);
        blocked=false;
        if(!entries.length){
            if(output)output.close();
            status=panic?'Paused':!running?'Off':saved.some(p=>p.enabled)?'Waiting for live readings':'Enable a readout and save';
            return;
        }
        if(!output)output=(makePanel||require('./panel').panel)(s=>{status=s;});
        blocked=output.update(entries);
    }
    function watch(key,needed,iface,field,receive,pollMs,stale) {
        if(!needed){
            const old=subs[key];
            if(old){delete subs[key];clearTimeout(old.timer);old.promise.then(s=>s.shutdown()).catch(()=>{});stale();}
            return;
        }
        if(subs[key])return;
        const sub=subs[key]={};
        sub.promise=signals.watch(iface,'1',{[field]:v=>{
            if(subs[key]!==sub)return;
            clearTimeout(sub.timer);
            sub.timer=setTimeout(()=>{stale();paint();},pollMs*3);
            receive(v||{});
        }},log,{pollMs});
        sub.promise.catch(e=>log.warn(String(e)));
    }
    function sync(){
        const live=running&&!panic;
        watch('speed',screen&&!panic,vehicle+'Vehicle2','statusCarSpeed2',v=>{
            zeroUntil=v.speedVehicleCentreOfGravity===0?Date.now()+3200:0;
            clearTimeout(expiry);
            if(!zeroUntil){stopPreview();paint();}
            else expiry=setTimeout(()=>{zeroUntil=0;stopPreview();paint();},3200);
        },1000,()=>{clearTimeout(expiry);zeroUntil=0;stopPreview();});
        watch('mode',live&&saved[0].enabled,'de.bmw.infotainment.drivingexcitement.FES','statusFESVehicleDynamicSwitchHMI',v=>{
            const m=L.driveMode(v.actualValueModeDrivingExperience);
            if(m!==values[0]){values[0]=m;paint();}
        },10000,()=>{delete values[0];});
        watch('temp',live&&(saved[4].enabled||saved[5].enabled),vehicle+'CDS','statusEngineTemperature',v=>{
            const unit=settings.get('temperature')==='C'?'C':'F';
            const c=L.temperature(v.temperatureEngineDrive,unit),o=L.temperature(v.temperatureEngineOilDrive,unit);
            values[4]=c&&'COOLANT '+c; values[5]=o&&'OIL '+o;paint();
        },5000,()=>{delete values[4];delete values[5];});
        paint();
    }
    settings.onChange(k=>{
        if(k==='autoOverlay')running=!!settings.get(k);
        if(k==='temperature')watch('temp',false,null,null,null,null,()=>{delete values[4];delete values[5];});
        sync();
    });
    if(ctx.onPanic)ctx.onPanic(on=>{panic=on;sync();});
    sync();
    return {
        parked, get running(){return running;},get saved(){return saved;},
        get previewing(){return !!sample;},
        get status(){return blocked?'Outside panel or lower band':status;},
        show(on){screen=on;sync();},
        toggle(){if(parked()){running=!running;stopPreview();sync();}},
        cancel(){stopPreview();paint();},
        preview(i,p){
            if(!parked())return;
            stopPreview();
            sample={id:i+1,text:L.items[i][2],p};
            previewTimer=setTimeout(()=>{stopPreview();paint();},30000);
            paint();
        },
        save(points){
            if(!parked())return false;
            L.save(ctx.dataDir,points);
            saved=points.map(p=>Object.assign({},p));stopPreview();sync();return true;
        }
    };
}
module.exports={create};
