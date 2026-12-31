import fs from 'node:fs';
import path from 'node:path';
import {publicPlan} from '../settings/plan.js';
const root=path.resolve(process.argv[2]);
const p=path.join(root,'record/daily-plans.json');
if(fs.existsSync(p)){
 const data=JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
 for(const [uid,e] of Object.entries(data.profiles)){
   if(!e.config?.planKey||!/^[1-9]\d{8,9}$/.test(uid))continue;
   const v=publicPlan(e);
   fs.writeFileSync(path.join(root,'settings/view-'+v.key+'.json'),JSON.stringify(v));
   const snapshot=path.join(root,'record/joint-progress-'+uid+'.json');
   if(fs.existsSync(snapshot)){
     const {time,stage,rows,weekly,closed,today,routes,rev,ledger,budget,unknown,inventoryChecks,code,reason}=JSON.parse(fs.readFileSync(snapshot,'utf8'));
     fs.writeFileSync(path.join(root,'settings/progress-'+v.key+'.json'),JSON.stringify({time,stage,rows,weekly,closed,today,routes,rev,ledger,budget,unknown,inventoryChecks,code,reason}));
   }
 }
}