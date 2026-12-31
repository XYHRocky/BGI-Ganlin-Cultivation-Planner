import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
const MAX_ARCHIVE=300*1024*1024;
const TIMEOUT=1800000;
const blobSha=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
export function validatePins(pinned){
 const names=new Set();
 if(!/^[0-9a-f]{40}$/.test(pinned.commit)||!Array.isArray(pinned.files)) throw Error('Invalid pinned manifest');
 for(const f of pinned.files){
  if(typeof f.path!=='string'||f.path.split('/').some(p=>!p||p==='.'||p==='..'||p.includes('\\')||p.includes(':'))||names.has(f.path)||!/^[0-9a-f]{40}$/.test(f.sha)||!Number.isSafeInteger(f.size)||f.size<0||f.size>10*1024*1024)throw Error('Invalid pinned dependency path');
  names.add(f.path);
 }
 return names;
}
const good=(buf,f)=>buf?.length===f.size&&blobSha(buf)===f.sha;
const safePath=(root,rel)=>{
 const target=path.resolve(root,rel);
 if(!target.startsWith(path.resolve(root)+path.sep))throw Error('Path escape');
 return target;
};
export async function verifiedLocal(root,pinned){
 const result=new Map();
 if(!root)return result;
 for(const f of pinned.files){
  const p=safePath(root,f.path);
  try{const st=await fs.stat(p);if(st.isFile()&&st.size===f.size){const bytes=await fs.readFile(p);if(good(bytes,f))result.set(f.path,bytes);}}catch{}
 }
 return result;
}
export function verifyArchive(zip,pinned,marker){
 const names=validatePins(pinned);
 if(zip.length<22||zip.length>MAX_ARCHIVE)throw Error('Unexpected ZIP size');
 let end=zip.length-22;while(end>=Math.max(0,zip.length-65557)&&zip.readUInt32LE(end)!==0x06054b50)end--;
 if(end<Math.max(0,zip.length-65557))throw Error('Invalid ZIP directory');
 const count=zip.readUInt16LE(end+10),length=zip.readUInt32LE(end+12),start=zip.readUInt32LE(end+16);
 if(start+length>end||count===65535)throw Error('Unsupported ZIP directory');
 let pos=start;const entries=new Map();
 for(let i=0;i<count;i++){
  if(pos+46>end||zip.readUInt32LE(pos)!==0x02014b50)throw Error('Invalid ZIP entry');
  const n=zip.readUInt16LE(pos+28),e=zip.readUInt16LE(pos+30),c=zip.readUInt16LE(pos+32);
  if(pos+46+n+e+c>end)throw Error('Truncated ZIP entry');
  const name=zip.toString('utf8',pos+46,pos+46+n),at=name.indexOf(marker);
  if(at>=0){const relative=name.slice(at+marker.length);if(names.has(relative)){if(entries.has(relative))throw Error('Duplicate dependency path');entries.set(relative,{offset:zip.readUInt32LE(pos+42),compressed:zip.readUInt32LE(pos+20),size:zip.readUInt32LE(pos+24),method:zip.readUInt16LE(pos+10)});}}
  pos+=46+n+e+c;
 }
 if(entries.size!==pinned.files.length)throw Error('Archive missing expected files');
 const verified=new Map();
 for(const f of pinned.files){
  const d=entries.get(f.path);
  if(d.size!==f.size||d.offset+30>start||zip.readUInt32LE(d.offset)!==0x04034b50)throw Error('Invalid file entry '+f.path);
  const first=d.offset+30+zip.readUInt16LE(d.offset+26)+zip.readUInt16LE(d.offset+28);
  if(first+d.compressed>start)throw Error('Truncated entry');
  const compressed=zip.subarray(first,first+d.compressed);
  const buf=d.method===8?inflateRawSync(compressed,{maxOutputLength:Math.max(1,d.size)}):d.method===0?compressed:null;
  if(!good(buf,f))throw Error('Pinned file integrity mismatch '+f.path);
  verified.set(f.path,buf);
 }
 return verified;
}
async function readBounded(file,max=MAX_ARCHIVE){
 const st=await fs.stat(file);if(!st.isFile()||st.size>max)throw Error('File exceeds expected size');
 return fs.readFile(file);
}
async function cacheFile(root,rel,bytes){
 if(!root)return;
 try{const target=safePath(root,rel);await fs.mkdir(path.dirname(target),{recursive:true});const temp=target+'.partial-'+randomUUID();
 await fs.writeFile(temp,bytes,{flag:'wx'});try{await fs.rename(temp,target)}finally{await fs.rm(temp,{force:true}).catch(()=>{})}}
 catch(e){console.log('缓存写入失败（本次继续）：'+e.message)}
}
async function defaultFetch(url,file){
 // Windows native downloads are deliberately silent; stderr is captured and reported as diagnostics.
 if(process.platform==='win32'){
  const call=spawnSync('curl.exe',['--fail','--location','--silent','--show-error','--retry','1','--retry-delay','2','--connect-timeout','30','--max-time','1800','--speed-time','120','--speed-limit','1','--max-filesize',String(MAX_ARCHIVE),'--output',file,url],{stdio:['ignore','pipe','pipe'],windowsHide:true,timeout:2*TIMEOUT+60000});
  if(!call.error){if(call.status!==0)throw Error('curl failed '+call.status+': '+String(call.stderr||'').trim());return}
  if(call.error.code!=='ENOENT')throw call.error;
 }
 const r=await fetch(url,{headers:{'User-Agent':'Ganlin-Installer/1.0'},signal:AbortSignal.timeout(TIMEOUT)});
 if(!r.ok||!r.body)throw Error('HTTP '+r.status);
 const expected=Number(r.headers.get('content-length')||0);if(expected>MAX_ARCHIVE)throw Error('Archive too large');
 let count=0;const fh=await fs.open(file,'w');
 try{for await(const data of r.body){count+=data.length;if(count>MAX_ARCHIVE)throw Error('Archive too large');await fh.writeFile(data)}}finally{await fh.close()}
}
async function defaultRaw(url,f,signal){
 const response=await fetch(url,{headers:{'User-Agent':'Ganlin-Installer/1.0'},signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
 if(!response.ok||!response.body)throw Error('HTTP '+response.status);
 const chunks=[];let count=0;
 for await(const bytes of response.body){count+=bytes.length;if(count>f.size)throw Error('unexpected file size');chunks.push(bytes)}
 return Buffer.concat(chunks);
}
export async function downloadPinned({dest,pinned,marker,offlineDir,offlineName,cacheRoot,localRoots=[],urls,fetchArchive=defaultFetch,fetchRaw=defaultRaw,allowRaw=true}){
 validatePins(pinned);
 const cache=cacheRoot??(process.env.LOCALAPPDATA?path.join(process.env.LOCALAPPDATA,'GanlinCultivationPlanner','dependency-cache',pinned.commit):null);
 let result=new Map();let cachedCount=0;
 // Reuse verified data only; the official repository and manual folder are preferred.
 for(const root of [...localRoots,cache]){
  if(!root)continue;
  const files=await verifiedLocal(root,pinned);if(root===cache)cachedCount=files.size;
  for(const [key,value] of files)if(!result.has(key))result.set(key,value);
 }
 let lastError;
 if(result.size!==pinned.files.length){
  if(offlineDir&&offlineName){
   try{const p=path.join(offlineDir,offlineName);result=verifyArchive(await readBounded(p),pinned,marker);console.log('离线归档校验通过：'+offlineName)}
   catch(e){if(e.code!=='ENOENT'){lastError=e;console.log('离线归档不可用，尝试联网：'+e.message)}}
  }
 }
 // Verify within each source try, so HTTP 200 with HTML, truncation or a wrong ZIP does not block later sources.
 async function tryArchives(){
 if(result.size!==pinned.files.length){
  for(const url of urls){
   const archive=path.join(path.dirname(dest),'ganlin-dep-'+randomUUID()+'.zip');
   try{console.log('获取固定提交归档：'+url);await fetchArchive(url,archive);result=verifyArchive(await readBounded(archive),pinned,marker);break}
   catch(e){lastError=e;console.log('归档或校验失败，切换备用源：'+e.message)}
   finally{await fs.rm(archive,{force:true}).catch(()=>{})}
  }
 }
 }
 // Download only the still missing pinned files when a large repo archive cannot be obtained.
 async function tryRaw(){
 if(result.size!==pinned.files.length&&allowRaw){
  console.log('整仓下载失败，改为逐项获取缺失文件；已验证的本地内容可复用。');
  const pending=pinned.files.filter(f=>!result.has(f.path));const abort=new AbortController();const timer=setTimeout(()=>abort.abort(Error('逐文件下载超时')),TIMEOUT);let error;
  try{
   const worker=async()=>{
    while(pending.length&&!abort.signal.aborted){
     const f=pending.shift();const relative=marker.split('/').filter(Boolean).concat(f.path.split('/')).map(encodeURIComponent).join('/');
     try{
      const bytes=await fetchRaw('https://raw.githubusercontent.com/babalae/bettergi-scripts-list/'+pinned.commit+'/'+relative,f,abort.signal);
      if(!good(bytes,f))throw Error('Pinned file integrity mismatch '+f.path);
      result.set(f.path,bytes);await cacheFile(cache,f.path,bytes);
      if(result.size%100===0||result.size===pinned.files.length)console.log('已验证 '+result.size+'/'+pinned.files.length);
     }catch(e){error??=e;abort.abort(e)}
    }
   };
   await Promise.all(Array.from({length:Math.min(4,pending.length)},worker));if(error)lastError=error;
  }finally{clearTimeout(timer)}
 }
 }
 // Persisted partial file cache indicates a prior file-by-file run; finish it first.
 const hadPartialCache=cachedCount>0&&cachedCount<pinned.files.length;
 if(hadPartialCache)await tryRaw();
 if(result.size!==pinned.files.length)await tryArchives();
 if(result.size!==pinned.files.length&&!hadPartialCache)await tryRaw();
 if(result.size!==pinned.files.length){
  throw Error('已验证 '+result.size+'/'+pinned.files.length+' 文件，缺少兼容依赖。请先在 BGI 官方仓库更新/订阅相应脚本，或将官方归档放入 dependencies/offline/ 后重试。已记录真实失败：'+(lastError?.message||'download incomplete'));
 }
 for(const f of pinned.files){
  const bytes=result.get(f.path);if(!good(bytes,f))throw Error('Pinned file integrity mismatch '+f.path);
  const target=safePath(dest,f.path);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);
  // Storing only verified files, not the enormous complete repository ZIP.
  await cacheFile(cache,f.path,bytes);
 }
 console.log('固定版本依赖全部核验通过：'+result.size+' 文件。');
}
