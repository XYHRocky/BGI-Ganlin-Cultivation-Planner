import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const commit='b9a2a61919eeef28bdb1e92c125e7b10252e6837';
const tree='5fded4e2d6474395bef234abcfe51e4743c7857b';
const dest=path.resolve(process.argv[2]||'');
if(process.argv.length!==3||!path.isAbsolute(process.argv[2]))throw Error('Provide an absolute staging directory');
const headers={'User-Agent':'BGI-Community-LocalInstaller/0.9.1'};
async function get(url){let error;for(let i=0;i<3;i++){try{const r=await fetch(url,{headers,signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('HTTP '+r.status);return Buffer.from(await r.arrayBuffer());}catch(e){error=e;await new Promise(r=>setTimeout(r,(i+1)*700));}}throw error;}
const data=JSON.parse(await get('https://api.github.com/repos/babalae/bettergi-scripts-list/git/trees/'+tree+'?recursive=1'));
if(data.sha!==tree||data.truncated)throw Error('Repository tree mismatch');
const exact=new Set(['manifest.json','main.js','assets/材料.txt','assets/养成道具.txt','assets/Bagpack.png','assets/XP.png','assets/Materials.png','assets/CultivationItems.png','assets/Food.png','assets/Monster-Materials.txt','materialsCD/采集.txt','materialsCD/掉落.txt','materialsCD/怪物.txt','lib/backStats.js','lib/ocr.js','lib/region.js','lib/colorDetection.js','lib/file.js']);
const files=data.tree.filter(x=>x.type==='blob'&&(exact.has(x.path)||(/^assets\/(regions|images)\//.test(x.path)&&x.path.endsWith('.png'))));
if(files.length<700||[...exact].some(p=>!files.some(x=>x.path===p)))throw Error('Incomplete dependency file list');
if(files.some(x=>x.path.split('/').some(p=>!p||p==='.'||p==='..'||p.includes('\\'))||x.size>10*1024*1024))throw Error('Unexpected repository path');
let next=0,done=0;const base='https://raw.githubusercontent.com/babalae/bettergi-scripts-list/'+commit+'/repo/js/'+encodeURIComponent('背包材料统计')+'/';
await Promise.all(Array.from({length:8},async()=>{while(next<files.length){const f=files[next++];const target=path.resolve(dest,f.path);if(!target.startsWith(dest+path.sep))throw Error('Invalid path');
 const bytes=await get(base+f.path.split('/').map(encodeURIComponent).join('/'));
 const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');if(sha!==f.sha||bytes.length!==f.size)throw Error('Integrity check failed: '+f.path);
 await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);if(++done%50===0||done===files.length)console.log('下载并核验 '+done+'/'+files.length);
}}));
console.log('Official dependency verified. Local-only files; never included in release zip.');

