import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {inflateRawSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
const dest=path.resolve(process.argv[2]||'');
if(process.argv.length!==3||!path.isAbsolute(process.argv[2]))throw Error('Provide an absolute staging directory');
const pinned=JSON.parse(await fs.readFile(new URL('./legacy-pinned-files.json',import.meta.url),'utf8'));
const commit='b9a2a61919eeef28bdb1e92c125e7b10252e6837';
if(pinned.commit!==commit||pinned.tree!=='5fded4e2d6474395bef234abcfe51e4743c7857b'||pinned.files.length!==764)throw Error('Pinned dependency manifest mismatch');
const names=new Set();
for(const f of pinned.files){
 if(typeof f.path!=='string'||f.path.split('/').some(p=>!p||p==='.'||p==='..'||p.includes('\\')||p.includes(':'))||names.has(f.path)||!/^[0-9a-f]{40}$/.test(f.sha)||!Number.isSafeInteger(f.size)||f.size<0||f.size>10*1024*1024)throw Error('Invalid pinned dependency path');
 names.add(f.path);
}
const archive=path.join(path.dirname(dest),'official-legacy-commit.zip');
const urls=[
 'https://codeload.github.com/babalae/bettergi-scripts-list/zip/'+commit,
 'https://api.github.com/repos/babalae/bettergi-scripts-list/zipball/'+commit
];
let ready=false,lastError;
for(const url of urls){
 console.log('获取官方固定提交归档：'+url);
 try{
  if(process.platform==='win32'){
   const call=spawnSync('curl.exe',['--fail','--location','--silent','--show-error','--retry','1','--retry-delay','2','--connect-timeout','30','--max-time','1800','--speed-time','120','--speed-limit','1','--output',archive,url],{stdio:['ignore','pipe','pipe'],windowsHide:true});
   if(call.error?.code==='ENOENT'){
    const r=await fetch(url,{headers:{'User-Agent':'BGI-Community-Installer/0.9.5'},signal:AbortSignal.timeout(1800000)});
    if(!r.ok)throw Error('HTTP '+r.status);
    await fs.writeFile(archive,Buffer.from(await r.arrayBuffer()));
   }else if(call.status!==0)throw Error('curl failed '+call.status+': '+String(call.stderr||call.error||'').trim());
  }else{
   const r=await fetch(url,{headers:{'User-Agent':'BGI-Community-Installer/0.9.5'},signal:AbortSignal.timeout(1800000)});
   if(!r.ok)throw Error('HTTP '+r.status);
   await fs.writeFile(archive,Buffer.from(await r.arrayBuffer()));
  }
  ready=true;break;
 }catch(e){lastError=e;console.log("当前下载源失败，尝试备用源："+e.message);}
}
if(!ready)throw lastError||Error('Download failed');
const zip=await fs.readFile(archive);
if(zip.length<22||zip.length>300*1024*1024)throw Error('Unexpected ZIP size');
let end=zip.length-22;while(end>=Math.max(0,zip.length-65557)&&zip.readUInt32LE(end)!==0x06054b50)end--;
if(end<Math.max(0,zip.length-65557))throw Error('Invalid ZIP directory');
const count=zip.readUInt16LE(end+10),length=zip.readUInt32LE(end+12),start=zip.readUInt32LE(end+16);
if(start+length>end||count===65535)throw Error('Unsupported ZIP directory');
let pos=start;
const entries=new Map(), marker='/repo/js/背包材料统计/';
for(let i=0;i<count;i++){
 if(pos+46>zip.length||zip.readUInt32LE(pos)!==0x02014b50)throw Error('Invalid ZIP entry');
 const n=zip.readUInt16LE(pos+28),e=zip.readUInt16LE(pos+30),c=zip.readUInt16LE(pos+32);
 if(pos+46+n+e+c>zip.length)throw Error('Truncated ZIP entry');
 const name=zip.toString('utf8',pos+46,pos+46+n),at=name.indexOf(marker);
 if(at>=0){
  const relative=name.slice(at+marker.length);
  if(names.has(relative)){
   if(entries.has(relative))throw Error('duplicate dependency path');
   entries.set(relative,{offset:zip.readUInt32LE(pos+42),compressed:zip.readUInt32LE(pos+20),size:zip.readUInt32LE(pos+24),method:zip.readUInt16LE(pos+10)});
  }
 }
 pos+=46+n+e+c;
}
if(entries.size!==pinned.files.length)throw Error('Archive missing expected files');
let done=0;
for(const f of pinned.files){
 const d=entries.get(f.path);
 if(d.size!==f.size||d.offset+30>zip.length||zip.readUInt32LE(d.offset)!==0x04034b50)throw Error('Invalid file entry '+f.path);
 const first=d.offset+30+zip.readUInt16LE(d.offset+26)+zip.readUInt16LE(d.offset+28);
 if(first+d.compressed>zip.length)throw Error('Truncated entry');
 const compressed=zip.subarray(first,first+d.compressed);
 const buf=d.method===8?inflateRawSync(compressed,{maxOutputLength:Math.max(1,d.size)}):d.method===0?compressed:null;
 if(!buf||buf.length!==f.size||createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex')!==f.sha)throw Error('Pinned file integrity mismatch '+f.path);
 const target=path.resolve(dest,f.path);
 if(!target.startsWith(dest+path.sep))throw Error('Path escape');
 await fs.mkdir(path.dirname(target),{recursive:true});
 await fs.writeFile(target,buf);
 if(++done%100===0||done===pinned.files.length)console.log('官方归档文件核验 '+done+'/'+pinned.files.length);
}
console.log('Official fixed commit archive verified. Local-only dependency files.');
