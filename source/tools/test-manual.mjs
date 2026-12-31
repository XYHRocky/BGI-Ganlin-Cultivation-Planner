import fs from 'node:fs';
import assert from 'node:assert/strict';
import {validatePlan} from '../settings/plan.js';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const base=fileURLToPath(new URL('../../',import.meta.url));
const read=p=>fs.readFileSync(path.join(base,p),'utf8');
const doc=read('使用说明.md'), fields=JSON.parse(read('source/settings.json'));
const schema=JSON.parse(read('source/settings/plan.schema.json'));
assert.ok(read('README.md').slice(0,200).includes('](使用说明.md)'));
assert.deepEqual(fields,JSON.parse(read('source/settings/fields.json')));
for(const [,p] of doc.matchAll(/\]\(([^)]*)\)/g)){
 if(p.startsWith('https://')||p.startsWith('#'))continue;
 assert.ok(fs.existsSync(path.join(base,p)),p);
}
const selectable=fields.filter(f=>f.type!=='separator');
assert.equal(selectable.length,71);
let n=0;
for(const f of selectable){
 const row=doc.split('\n').find(x=>x.includes('<br>'+f.name+' | '));assert.ok(row,f.name);
 const v=f.default===true?'开启':f.default===false?'关闭':f.default===''?'留空':String(f.default);
 assert.ok(row.includes(' | '+v+' | '),f.name+' default');
 for(const option of f.options??Object.values(f.cascadeOptions||{}).flat()){
  assert.ok(doc.includes(option),f.name+':'+option);n++;
 }
}
for(const name of schema.properties.weekly.properties.available.items.enum)assert.ok(doc.includes(name));
for(const m of doc.matchAll(/~~~json\s+([\s\S]*?)\s*~~~/g))validatePlan(m[1],schema);
validatePlan(read('source/settings/example.json'),schema);
for(const k of ['一键安装.cmd','可选安装AI.cmd','可选桌面配置.cmd','移除桌面配置.cmd','一键创建长期计划配置组.cmd','Rollback.ps1']){
 assert.ok(doc.includes(k)&&fs.existsSync(path.join(base,k)),k);
}
for(const k of ['doctor','list','materials','progress','read','validate','diff','apply','undo-preview','undo'])assert.ok(doc.includes(k)&&read('source/ai/cli.mjs').includes("'"+k+"'"),k);
console.log('PASS manual local links, 71 fields and defaults, '+n+' option entries, all weekly names, schema examples, installer commands, AI command names');
