'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { fork, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname,'../../..');
const id = 'jinetix_flex_fuel';
const work = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'id7-'));
const address = '127.0.0.1:' + (Number(process.env.PORT) || 7317);
let worker, config, latest, timer;
const clients = new Set();
function send(res, msg) { res.write('data: ' + JSON.stringify(msg) + '\n\n'); }
function broadcast(msg) { for (const res of clients) if (!res.writableNeedDrain) send(res,msg); }
function start() {
    if (worker) worker.kill();
    worker = config = latest = null;
    broadcast({status:'Building preview…'});
    // Keep emulator rebuilds away from dist/ and private installable builds.
    const build = spawnSync('python3', ['-c',
        'import sys; sys.path.insert(0,"kit/tools"); import build; build.DIST=sys.argv[1]; build.build(sys.argv[2],preview_only=True)',
        work,id], {cwd:root,encoding:'utf8'});
    if (build.status !== 0) {
        console.error(build.error || build.stderr);
        return broadcast(latest = {status:'Build failed. Check Terminal and save to retry.'});
    }
    const data = path.join(work,'session');
    fs.rmSync(data,{recursive:true,force:true});
    fs.mkdirSync(data);
    const child = worker = fork(path.join(__dirname,'worker.js'),[path.join(work,id),data],{cwd:data});
    child.on('message', msg => {
        if (worker !== child) return;
        if (msg.options) config = msg;
        else latest = msg;
        broadcast(msg);
    });
    child.on('exit', () => {
        if (worker === child) broadcast(latest = {status:'App stopped. Check Terminal and save to retry.'});
    });
}
const server = http.createServer((req,res) => {
    res.setHeader('Cache-Control','no-store');
    const reject = () => res.writeHead(400).end();
    if (req.headers.host !== address || (req.headers.origin && req.headers.origin !== 'http://' + address)) return reject();
    if (req.method === 'GET' && req.url === '/') {
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','X-Frame-Options':'DENY'});
        return fs.createReadStream(path.join(__dirname,'index.html')).pipe(res);
    }
    if (req.method === 'GET' && req.url === '/events') {
        res.writeHead(200,{'Content-Type':'text/event-stream'});
        res.flushHeaders();
        clients.add(res);
        res.on('close', () => clients.delete(res));
        if (config) send(res,config);
        if (latest) send(res,latest);
        return;
    }
    if (req.method !== 'POST' || req.url !== '/input' || req.headers['content-type'] !== 'application/json') return reject();
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 1024) req.destroy(); });
    req.on('end', () => {
        try {
            const msg = JSON.parse(body);
            if (msg?.action === 'reset') start();
            else if (worker?.connected && typeof msg?.action === 'string') worker.send(msg);
            else return reject();
            res.writeHead(204).end();
        } catch { reject(); }
    });
});
server.listen(Number(address.split(':')[1]),'127.0.0.1', () => {
    console.log('Flex Fuel simulator  http://' + address);
    start();
    for (const dir of ['apps/'+id,'kit/runtime','kit/tools/emulator']) {
        fs.watch(path.join(root,dir), (_,file) => {
            if (file === 'index.html') return broadcast({reload:true});
            if (!file || !/\.(js|json)$/.test(file) || file === 'server.js') return;
            clearTimeout(timer);
            timer = setTimeout(start,350);
        });
    }
});
function stop() {
    if (worker) worker.kill();
    fs.rmSync(work,{recursive:true,force:true});
    process.exit();
}
process.on('SIGINT',stop);
process.on('SIGTERM',stop);
