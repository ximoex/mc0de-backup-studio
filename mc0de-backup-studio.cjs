#!/usr/bin/env node
'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const product='mc0de-backup-studio', version='1.0.0', MiB=1048576;
const help=product+' ROOT --archive PATH [--apply] [--max-total BYTES] [--stream-timeout SECONDS] [--json] [--quiet] [--output PATH]\n--help | --version\nPlan or create one uncompressed POSIX ustar backup.';
function requireOK(value){if(!value)throw new Error('Invalid input');}
function parse(args){
  const o={inputs:[]}, seen=new Set();
  for(let i=0;i<args.length;i++){
    const k=args[i];
    if(!k.startsWith('-')){requireOK(k);o.inputs.push(k);continue;}
    requireOK(k.startsWith('--')&&!seen.has(k));seen.add(k);
    const name=k.slice(2);
    if(('json quiet apply').trim().split(' ').includes(name))o[name]=true;
    else{
      requireOK(('output archive max-total stream-timeout').trim().split(' ').includes(name));
      const v=args[++i];requireOK(v&&!v.startsWith('-'));o[name]=v;
    }
  }
  return o;
}
function integer(v,min,max){
  requireOK(/^\d+$/.test(v)&&Number(v)>=min&&Number(v)<=max);
  return Number(v);
}
function fresh(file){
  const f=path.resolve(file);
  requireOK(!fs.lstatSync(f,{throwIfNoEntry:false}) && fs.lstatSync(path.dirname(f)).isDirectory());
  if(process.platform==='win32')requireOK(!path.basename(f).includes(':')&&!/[. ]$/.test(f));
  return path.join(fs.realpathSync.native(path.dirname(f)),path.basename(f));
}
function exportJSON(file,data){
  const fd=fs.openSync(file,'wx',0o600);
  try{fs.writeFileSync(fd,JSON.stringify(data)+'\n');}finally{fs.closeSync(fd);}
}
function finding(r,ruleId,id){r.findings.push({ruleId,id});}

const stat=f=>fs.lstatSync(f,{bigint:true});
const real=f=>fs.realpathSync.native(f);
function root(input,dir=true){
  const absolute=path.resolve(input),s=stat(absolute);
  requireOK(dir?s.isDirectory():s.isFile());
  const p=real(absolute);
  requireOK(identity(s,stat(p)));
  return {p,s,rel:''};
}
function inside(a,b){
  const d=path.relative(a,b);
  return !path.isAbsolute(d)&&d!=='..'&&!d.startsWith('..'+path.sep);
}
function identity(a,b){
  return a.dev===b.dev&&a.ino===b.ino&&a.mode===b.mode&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
}
function validate(f,fd){
  requireOK(real(f.p)===f.p && identity(f.s,stat(f.p)));
  if(fd!==undefined)requireOK(identity(f.s,fs.fstatSync(fd,{bigint:true})));
}
function opened(f,fn){
  validate(f);requireOK(f.s.isFile());
  const fd=fs.openSync(f.p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
  try{
    validate(f,fd);
    const value=fn(fd);
    validate(f,fd);
    return value;
  }finally{fs.closeSync(fd);}
}
function context(o,r,h){
  const c={...defaults,...h.limits,r,h,now:h.now||(()=>performance.now()),used:0,seen:0};
  c.end=c.now()+c.elapsed;
  return c;
}
function walk(top,c,include=()=>true){
  const files=[];
  function visit(dir,depth){
    requireOK(c.now()<c.end);validate(dir);
    const it=fs.opendirSync(dir.p,{bufferSize:1,encoding:process.platform==='win32'?'utf8':'buffer'});
    try{
      while(!c.stop){
        if(c.now()>=c.end){c.stop=true;c.r.complete=false;break;}
        const entry=it.readSync();if(!entry)break;
        if(++c.seen>c.entries){c.stop=true;c.r.complete=false;break;}
        let name;
        try{name=decodeName(entry.name);}catch{c.r.complete=false;continue;}
        const rel=dir.rel?dir.rel+'/'+name:name;
        if(['.git','node_modules'].includes(name)&&entry.isDirectory())continue;
        if(!include(rel,entry))continue;
        try{
          
          const p=path.join(dir.p,name),s=stat(p),f={p,s,rel};
          requireOK(inside(top.p,p)&&!s.isSymbolicLink());
          if(s.isDirectory()){requireOK(depth<c.depth);visit(f,depth+1);}
          else{requireOK(s.isFile());files.push(f);}
        }catch{c.r.complete=false;}
      }
    }finally{it.closeSync();}
    validate(dir);
  }
  try{visit(top,0);}catch{c.r.complete=false;}
  if(c.now()>=c.end)c.r.complete=false;
  return files.sort((a,b)=>a.rel<b.rel?-1:a.rel>b.rel?1:0);
}

const defaults={entries:10000,depth:20,elapsed:60000,maxFile:8589934591,maxTotal:10737418240,timeout:3600};
function decodeName(value){
  if(Buffer.isBuffer(value))return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(value);
  requireOK(!/[\ud800-\udfff]/u.test(value));return value;
}
function splitPath(value){
  const s=decodeName(value),raw=Buffer.from(s);
  requireOK(raw.length<=255&&!/[\x00-\x1f\x7f-\x9f\\]|^[A-Za-z]:/.test(s));
  requireOK(s.split('/').every(part=>part&&part!=='.'&&part!=='..'));
  if(raw.length<=100)return [Buffer.alloc(0),raw];
  for(let i=Math.min(155,raw.length-1);i>0;i--){
    if(raw[i]===47&&raw.length-i-1<=100)return [raw.subarray(0,i),raw.subarray(i+1)];
  }
  throw Error();
}
function header(file){
  const buf=Buffer.alloc(512),[prefix,name]=splitPath(file.rel);
  name.copy(buf);prefix.copy(buf,345);
  for(const [off,n,width] of [[100,384,7],[108,0,7],[116,0,7],[124,file.size,11],[136,0,11]])
    buf.write(n.toString(8).padStart(width,'0'),off);
  buf.fill(32,148,156);buf[156]=48;buf.write('ustar\0'+'00',257);
  const sum=buf.reduce((n,b)=>n+b,0);
  buf.write(sum.toString(8).padStart(6,'0')+'\0 ',148);
  return buf;
}
function archive(target,files,c){
  const chunk=Buffer.allocUnsafe(MiB);
  const deadline=c.now()+c.timeout*1000;
  const fd=fs.openSync(target,'wx',0o600);
  function check(){requireOK(c.now()<deadline);}
  function send(buf){
    let pos=0;
    while(pos<buf.length){
      check();const n=fs.writeSync(fd,buf,pos,buf.length-pos);
      requireOK(n>0);pos+=n;check();
    }
  }
  try{
    for(const f of files){
      check();
      opened(f,input=>{
        send(header(f));
        for(let left=f.size;left>0;){
          check();
          const n=fs.readSync(input,chunk,0,Math.min(left,MiB),null);
          requireOK(n>0&&c.used+n<=c.maxTotal&&f.size<=c.maxFile);
          c.h.read?.(n);check();validate(f,input);
          send(chunk.subarray(0,n));left-=n;c.used+=n;
        }
        send(Buffer.alloc((512-f.size%512)%512));
      });
    }
    send(Buffer.alloc(1024));
  }finally{fs.closeSync(fd);}
  check();
}
async function execute(o,r,h){
  requireOK(o.inputs.length===1&&o.archive);
  const maxTotal=integer(o['max-total']??defaults.maxTotal,MiB,2**40);
  const timeout=integer(o['stream-timeout']??3600,60,86400);
  const top=root(o.inputs[0]),target=fresh(o.archive);
  requireOK(!inside(top.p,target)&&(!o.output||(!inside(top.p,o.output)&&target.toUpperCase()!==o.output.toUpperCase())));
  const c=context(o,r,{...h,limits:{maxTotal,timeout,...h.limits}});
  const files=[];
  Object.assign(r.counts,{files:0,bytes:0,completed:0});
  for(const f of walk(top,c)){
    if(c.now()>=c.end){r.complete=false;break;}
    try{
      splitPath(f.rel);
      requireOK(f.s.size<=BigInt(c.maxFile));
      f.size=Number(f.s.size);
      if(f.size+r.counts.bytes>c.maxTotal){r.complete=false;break;}
      h.probe?.(f);opened(f,()=>{});
      files.push(f);r.counts.bytes+=f.size;r.counts.files++;
    }catch{r.complete=false;}
  }
  if(c.now()>=c.end)r.complete=false;
  if(o.apply&&r.complete){archive(target,files,c);r.counts.completed=1;}
}

async function run(args,h={}){
  if(args.length===1&&['--version','--help'].includes(args[0]))
    return {code:0,text:args[0]==='--version'?version:help};
  const r={product,version,complete:true,findings:[],counts:{},results:[]};
  let code=1,error='Check arguments and input. See --help.';
  try{
    const o=parse(args);
    if(o.output){error='Choose a new output file in an existing directory.';o.output=fresh(o.output);}
    error='Check input, options and permissions. See --help.';
    await execute(o,r,h);
    r.counts.findings=r.findings.length;
    if(o.output){
      error='Could not create output. Check the destination.';
      exportJSON(o.output,r);
    }
    code=(!r.complete||r.findings.length)?2:0;
  }catch{
    r.complete=false;r.error=error;r.counts.findings=r.findings.length;
  }
  const lines=[product+' '+version, r.error||(r.complete?'Complete':'Incomplete'),
    ...Object.entries(r.counts).map(([k,v])=>k+' '+v),
    ...r.findings.map(x=>x.ruleId+' | ID '+x.id),
    ...r.results.map(x=>JSON.stringify(x))];
  return {code,text:args.includes('--json')?JSON.stringify(r):lines.join('\n')};
}
module.exports={run,defaults,splitPath,decodeName};
if(require.main===module)run(process.argv.slice(2)).then(({code,text})=>{
  process.exitCode=code;console.log(text);
}).catch(()=>{process.exitCode=1;console.error('Operation failed.');});
