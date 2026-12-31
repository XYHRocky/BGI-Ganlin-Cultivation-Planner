// 只读官方目录元数据，仅输出精确同名路径。无路线正文、作者配置或用户文件。
import fs from 'node:fs';
import path from 'node:path';
const [root,src]=process.argv.slice(2);
let index={paths:{}};
for(const repo of ['bettergi-scripts-list','bettergi-scripts-list-git']){
  const p=path.join(root,'Repos',repo,'repo.json');
  if(!fs.existsSync(p))continue;
  let raw;try{raw=JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))}catch{continue}
  if(!/^https:\/\/github\.com\/babalae\/bettergi-scripts-list\//.test(raw.url)||!/^[a-f0-9]{40}$/.test(raw.build?.sourceCommit))continue;
  if(!Array.isArray(raw.indexes))continue;
  const groups=raw.indexes.find(x=>x.name==='pathing')?.children??[];
  const dirs=n=>(n.children??[]).filter(x=>x.type==='directory'&&!/[\\/:?#\x00-\x1f]/.test(x.name)&&!x.name.includes('..'));
  const add=(dir,prefix)=>{
    const sub=dirs(dir),files=dir.children?.some(f=>f.type==='file'&&f.name.endsWith('.json'));
    const candidates=files?[prefix+dir.name]:sub.map(d=>prefix+dir.name+'/'+d.name);
    if(candidates.length)(index.paths[dir.name]??=[]).push(...candidates);
  };
  for(const g of groups){
    if(g.name==='地方特产')for(const nation of dirs(g))for(const item of dirs(nation))add(item,'pathing/地方特产/'+nation.name+'/');
    if(g.name==='敌人与魔物')for(const item of dirs(g))add(item,'pathing/敌人与魔物/');
  }
  if(!index.time||index.time<String(raw.time))index={paths:index.paths,commit:raw.build.sourceCommit,time:/^\d{14}$/.test(raw.time)?raw.time:''};break;
}
index.reference=JSON.parse(fs.readFileSync(path.join(src,'data','official-directory-snapshot.json'),'utf8'));
fs.writeFileSync(path.join(src,'data','route-index.json'),JSON.stringify(index));
