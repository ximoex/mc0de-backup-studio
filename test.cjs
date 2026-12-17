'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process'),
  {join}=require('node:path'),crypto=require('node:crypto'),M=1048576;
const {run,defaults}=require('./mc0de-backup-studio.cjs');
const write=fs.writeFileSync,read=fs.readFileSync,mkdir=p=>fs.mkdirSync(p,{recursive:true});
function fixture(t,files={}){
  const b=fs.mkdtempSync(join(require('node:os').tmpdir(),'qa-')),s=join(b,'left'),d=join(b,'right'),out=join(b,'report');
  t.after(()=>fs.rmSync(b,{recursive:true,force:true}));
  mkdir(s);mkdir(d);
  for(const [k,v] of Object.entries(files))write(join(s,k),v);
  return {b,s,d,out};
}
async function go(code,args,h={}){
  const x=await run([...args,'--json'],h);
  a.equal(x.code,code,x.text);a.ok(!x.text.includes('\x1b'));
  const r=JSON.parse(x.text);a.equal(r.product,'mc0de-backup-studio');a.equal(r.version,'1.0.0');
  a.equal(r.counts.findings,r.findings.length);a.ok(!/healthy|score/i.test(x.text));
  if(!code)a.equal(r.complete,true);
  if(code===2)a.ok(!r.complete||r.findings.length);
  return r;
}
test('Packaging | metadata, offline imports, shebang, MIT and exact npm file list',()=>{
  const pkg=require('./package.json'),src=read(join(__dirname,pkg.main),'utf8');
  a.equal(pkg.name,'mc0de-backup-studio');a.equal(pkg.version,'1.0.0');a.equal(pkg.main,pkg.name+'.cjs');
  a.equal(pkg.bin[pkg.name],'./'+pkg.main);a.equal(pkg.type,'commonjs');a.equal(pkg.license,'MIT');
  a.equal(pkg.author,'mC0de');a.equal(pkg.homepage,'https://mc0de.com/');a.equal(pkg.engines.node,'>=18');
  a.deepEqual(pkg.dependencies||{},{});a.equal(pkg.scripts.test,'node --test test.cjs');
  a.match(read(join(__dirname,'LICENSE.txt'),'utf8'),/MIT License/i);
  a.ok(src.startsWith('#!/usr/bin/env node'));a.doesNotMatch(src,/net-safety|node:(net|http|dns|tls|child_process)|fetch\(|unlinkSync|truncateSync/);
  const npm=process.env.npm_execpath?[process.execPath,process.env.npm_execpath]:['npm'];
  const pack=JSON.parse(cp.execFileSync(npm[0],[...npm.slice(1),'pack','--dry-run','--offline','--json'],{cwd:__dirname}))[0];
  a.deepEqual(pack.files.map(f=>f.path).sort(),['LICENSE.txt','README.md',pkg.main,'package.json']);
});
test('2 CLI | help, version, invalid flags, missing values and arguments',async()=>{
  for(const [flag,expected] of [['--help',/--json/],['--version',/^1\.0\.0$/]]){
    const x=await run([flag]);a.equal(x.code,0);a.match(x.text,expected);
  }
  for(const args of [['--overwrite'],['--unknown'],['--output'],[],['--json','--json']])
    a.equal((await run(args)).code,1);
});
test('2 CLI | direct quiet JSON, private marker fragments, no implicit file, exclusive matching export',async t=>{
  const marker='QA-MARKER-7f3k9x2p',f=fixture(t),args=clean(f,marker),out=join(f.b,marker);
  const old=fs.readdirSync(f.b);
  function cli(code,...v){
    const x=cp.spawnSync(process.execPath,[join(__dirname,'mc0de-backup-studio.cjs'),...args,...v],{encoding:'utf8'});
    a.equal(x.status,code,x.stdout);a.ok(x.stdout.trim());
    for(const s of [x.stdout,x.stderr,...(fs.existsSync(out)?[read(out,'utf8')]:[])]){
      a.ok(!s.includes(f.b));for(let i=0;i<=marker.length-8;i++)a.ok(!s.includes(marker.slice(i,i+8)));
    }
    return x.stdout;
  }
  cli(0,'--quiet');a.deepEqual(fs.readdirSync(f.b),old);
  const x=JSON.parse(cli(0,'--json','--quiet','--output',out));
  a.deepEqual(JSON.parse(read(out)),x);
  const orig=read(out);cli(1,'--output',out);a.deepEqual(read(out),orig);
});
test('2 CLI | failed export closes descriptor, arbitrary exception hidden',async t=>{
  const f=fixture(t),args=clean(f,'marker');let fd;
  try{
    fs.writeFileSync=x=>{fd=x;throw Error('PRIVATE_MARKER');};
    const r=await go(1,[...args,'--output',f.out]);a.ok(!JSON.stringify(r).includes('PRIVATE_MARKER'));
  }finally{fs.writeFileSync=write;}
  a.throws(()=>fs.fstatSync(fd),{code:'EBADF'});
});
test('2 CLI | existing symlink report and target preserved',async t=>{
  const f=fixture(t),target=join(f.b,'target');write(target,'unchanged');
  try{fs.symlinkSync(target,f.out);}catch(e){if(e.code==='EPERM')return t.skip('Symlink unavailable');throw e;}
  await go(1,[...clean(f,'value'),'--output',f.out]);a.equal(read(target,'utf8'),'unchanged');a.ok(fs.lstatSync(f.out).isSymbolicLink());
});

const {splitPath,decodeName}=require('./mc0de-backup-studio.cjs');
const args=f=>[f.s,'--archive',join(f.b,'out.tar')],apply=f=>[...args(f),'--apply'];
function clean(f,k){write(join(f.s,k),k);return args(f);}
function unpack(f){
  const buf=read(join(f.b,'out.tar')),entries=new Map();
  for(let i=0;i<buf.length;){
    const block=buf.subarray(i,i+512);
    if(block.every(x=>!x)){a.deepEqual(buf.subarray(i),Buffer.alloc(1024));return entries;}
    const field=(pos,len)=>block.subarray(pos,pos+len).toString().replace(/\0+$/,'');
    const num=(pos,len)=>parseInt(field(pos,len),8);
    a.equal(field(257,8),'ustar\0'+'00');a.equal(num(100,8),384);
    for(const off of [108,116,136])a.equal(num(off,8),0);
    let sum=0;for(let k=0;k<512;k++)sum+=k>=148&&k<156?32:block[k];
    a.equal(num(148,8),sum);
    const size=num(124,12),prefix=field(345,155),name=field(0,100);
    i+=512;entries.set(prefix?prefix+'/'+name:name,buf.subarray(i,i+size));i+=size;
    const pad=(512-size%512)%512;a.deepEqual(buf.subarray(i,i+pad),Buffer.alloc(pad));i+=pad;
  }
  a.fail('Missing end blocks');
}
test('1 Ustar | independent checksum, UTF-8, 150 and 255 bytes, nested empty and binary 9 MiB',async t=>{
  const f=fixture(t),entries=new Map();
  for(const [i,k] of ['résumé.pdf','تقرير.txt','a/empty','é'.repeat(50)+'/'+'é'.repeat(30),'x'.repeat(75)+'/'+'y'.repeat(74),'z'.repeat(155)+'/'+'a'.repeat(99),'big'].entries()){
    const v=k==='big'?Buffer.alloc(9*M,139):Buffer.from(k==='a/empty'?'':'data'+i);
    const p=join(f.s,k);mkdir(require('node:path').dirname(p));write(p,v);entries.set(k,v);
  }
  const sizes=[];await go(0,apply(f),{read:n=>sizes.push(n)});
  a.ok(sizes.length>=9&&Math.max(...sizes)<=M);a.deepEqual(unpack(f),entries);
  for(const [k,v] of entries)a.deepEqual(read(join(f.s,k)),v);
  await go(1,apply(f));a.deepEqual(unpack(f),entries);
});
test('1 Ustar | empty archive, absolute, traversal, controls, encoding, split and length rejection',async t=>{
  const f=fixture(t);await go(0,apply(f));a.equal(unpack(f).size,0);
  for(const name of ['/a','C:a','C:/x','\\\\server','../a','a/../b','x\x01','y\x85',Buffer.from([255]),'\ud800'])a.throws(()=>splitPath(name));
  for(const name of ['x'.repeat(101),'é'.repeat(51),'é'.repeat(80)+'/'+'é'.repeat(50),'x'.repeat(150)+'/'+'a'.repeat(149)]){
    const q=fixture(t),p=join(q.s,name);mkdir(require('node:path').dirname(p));write(p,'a');
    await go(2,args(q));await go(2,apply(q));a.ok(!fs.existsSync(args(q)[2]));
  }
});
test('1 Raw invalid UTF-8 skipped',{skip:process.platform==='win32'},async t=>{
  const f=fixture(t);write(Buffer.concat([Buffer.from(f.s+'/'),Buffer.from([255])]),'abc');await go(2,apply(f));
});
test('1 Bounds | defaults, CLI endpoints, exact and over file and total caps',async t=>{
  const f=fixture(t,{a:'1234',b:'12345'});
  a.deepEqual(defaults,{entries:10000,depth:20,elapsed:60000,maxFile:8589934591,maxTotal:10737418240,timeout:3600});
  for(const [key,min,max] of [['--max-total',M,2**40],['--stream-timeout',60,86400]]){
    for(const v of [min,max])await go(0,[...args(f),key,String(v)]);
    for(const v of [min-1,max+1,1.5,'x'])await go(1,[...apply(f),key,String(v),'--output',f.out]);
  }
  const h={limits:{maxFile:4,maxTotal:6}};
  a.equal((await go(2,apply(f),h)).counts.bytes,4);
  for(const k of ['a','b'])write(join(f.s,k),'123');
  a.equal((await go(0,args(f),h)).counts.bytes,6);
  write(join(f.s,'c'),'1');const r=await go(2,[...apply(f),'--output',f.out],h);
  a.deepEqual(JSON.parse(read(f.out)),r);a.equal(r.counts.bytes,6);a.ok(!fs.existsSync(args(f)[2]));
});
test('4 Action | dry snapshots, overlap, independent deadlines and preflight timeout',async t=>{
  const f=fixture(t,{a:'old'}),out=args(f)[2];let n=0;
  await go(0,args(f));a.deepEqual(fs.readdirSync(f.b).sort(),['left','right']);
  await go(1,[...apply(f),'--output',out]);await go(1,[...apply(f),'--output',join(f.s,'bad')]);
  await go(1,[f.s,'--archive',join(f.s,'bad')]);
  const r=await go(0,[...args(f),'--output',f.out]);a.deepEqual(JSON.parse(read(f.out)),r);
  a.deepEqual(fs.readdirSync(f.b).sort(),['left','report','right']);a.deepEqual(fs.readdirSync(f.s),['a']);
  const h={now:()=>n,limits:{elapsed:5,timeout:1}};
  await go(2,apply(f),{...h,probe(){n+=6;}});a.ok(!fs.existsSync(out));
  await go(0,apply(f),{...h,read(){n+=500;}});a.equal(unpack(f).get('a').toString(),'old');
});
test('4 Action | deadline and simulated write failure close descriptor, input changes fail',async t=>{
  for(const mode of ['timeout','write','change']){
    const f=fixture(t,{a:'abc'});let time=0,fd;const send=fs.writeSync;
    try{
      fs.writeSync=(x,...args)=>{fd=x;if(mode==='write')throw Error();return send(x,...args);};
      const r=await go(1,apply(f),{limits:{timeout:1},now:()=>time,read(){
        if(mode==='change')fs.appendFileSync(join(f.s,'a'),'!');time+=mode==='timeout'?1001:0;
      }});
      a.equal(r.counts.completed,0);
    }finally{fs.writeSync=send;}
    a.throws(()=>fs.fstatSync(fd),{code:'EBADF'});
    a.equal(read(join(f.s,'a'),'utf8'),mode==='change'?'abc!':'abc');
  }
});
