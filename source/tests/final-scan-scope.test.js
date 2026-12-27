import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {collectAttemptedMaterialIds} from '../core/task-evidence.js';
test('final physical scan excludes disabled boss and includes related material tiers',()=>{
 const materials={'1':{name:'劫波莲'},'2':{name:'褪色红绸'},'3':{name:'镶边红绸'},'4':{name:'织金红绸'},'5':{name:'藏雷野实',executionType:'boss',bossName:'掣电树'}};
 const recipes={'3':{inputs:[{id:'2',count:3}]},'4':{inputs:[{id:'3',count:3}]}};
 const execution={tasks:[{status:'skipped',taskType:'boss',targetName:'掣电树'}],routes:[{status:'unconfirmed',attemptedPaths:['r1'],materials:[{materialId:'1'}]},{status:'unconfirmed',attemptedPaths:['r2'],materials:[{materialId:'4'}]}]};
 assert.deepEqual(collectAttemptedMaterialIds(execution,materials,recipes,Object.keys(materials)).sort(),['1','2','3','4']);
 const main=readFileSync(new URL('../main.js',import.meta.url),'utf8');assert.match(main,/collectAttemptedMaterialIds\(execution, materials, recipes, trackedMaterialIds\)\.filter/);assert.match(main,/if \(scanCount === 0\) return/);
});