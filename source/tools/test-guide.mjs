import fs from 'node:fs';
import assert from 'node:assert/strict';
import {command} from '../ai/cli.mjs';
const guide=fs.readFileSync(new URL('../settings/AI-guide.md',import.meta.url),'utf8');
const ex=[...guide.matchAll(/~~~json\s+([\s\S]*?)\s*~~~/g)].map(m=>JSON.parse(m[1]));
assert.equal(ex.length,6);
for(const plan of ex.slice(0,4)){
 for(const op of ['candidate','validate']){
 const result=command(op,{plan});assert.equal(result.stored,false);assert.equal(result.canLaunch,false);assert.deepEqual(result.proposal,plan);
 assert.throws(()=>command(op,{plan:{...plan,run:true}}));
 }
 console.log('PASS guide and CLI '+plan.mode);
}
assert.deepEqual(command('mode-schema'),ex[4]);assert.deepEqual(command('schema'),ex[5]);
