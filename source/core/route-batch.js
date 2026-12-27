import { collectCraftingMaterialIds } from './crafting.js';
import { buildDisplayShortages, getBaseUnits } from './display-shortages.js';

// 展示、手动目标校验与批次统计共用配方单位。
export const baseUnits = getBaseUnits;

/** 扩展路线所涉及的全部需求（含已有达标的低阶预留量），不只保留最初缺口。 */
export function deriveRouteObjective(route, requirements, recipes) {
  const members=new Set((route.scanMaterialIds??[]).map(String));
  for(const x of route.materials??[]) members.add(String(x.materialId));
  for(const id of [...members]) for(const lower of collectCraftingMaterialIds(new Map([[id,1]]),recipes))members.add(lower);
  const selected=new Map();
  // 查找拥有共同低阶材料的目标，避免高阶或低阶目标漏算。
  for(const [id,count] of Object.entries(requirements??{})) {
    if(Number.isSafeInteger(count)&&count>0&&collectCraftingMaterialIds(new Map([[id,1]]),recipes).some(x=>members.has(x))) selected.set(id,count);
  }
  const scanIds=collectCraftingMaterialIds(selected,recipes);
  if(!scanIds.length)return null;
  return {requirements:selected,scanIds,key: `${route.type}:${[...scanIds].sort().join(',')}`};
}

export function evaluateRouteObjective(objective,inventory,recipes,materials,unreliableIds=[]) {
  if(!objective) return {trusted:false,complete:false,missingUnits:null,shortages:[]};
  const unreliable=new Set(unreliableIds.map(String));
  const trusted=objective.scanIds.every(id=>!unreliable.has(id)&&Number.isSafeInteger(inventory[id])&&inventory[id]>=0);
  const shortages=buildDisplayShortages(objective.requirements,inventory,recipes,materials);
  const missingUnits=trusted?shortages.reduce((total,item)=>total+Math.max(0,item.shortage??0)*baseUnits(item.materialId,recipes),0):null;
  return {trusted,complete:trusted&&missingUnits===0,missingUnits,shortages};
}

export function measureYieldUnits(objective,before,after,recipes) {
  if(!objective||objective.scanIds.some(id=>!Number.isSafeInteger(before[id])||!Number.isSafeInteger(after[id])||after[id]<before[id]))return null;
  return objective.scanIds.reduce((sum,id)=>sum+(after[id]-before[id])*baseUnits(id,recipes),0);
}

/** 历史完整批次样本及旧版整组路线收益，按同材料范围匹配；用最近样本均值估计。 */
export function getHistoricalYields(history,objective,recipes) {
  const samples=[];
  for(const run of (Array.isArray(history) ? history : []).slice(-12)){
    if (!Array.isArray(run?.execution?.routes)) continue;
    for(const record of run?.execution?.routes??[]){
      if(!record || (record.batchObjectiveKey && record.batchObjectiveKey!==objective.key))continue;
      if (Array.isArray(record.batchScans) && record.batchScans.length) {
        if (record.batchObjectiveKey !== objective.key) continue;
        for (const scan of record.batchScans) {
          if (scan?.trusted === true && Number.isSafeInteger(scan.paths) && scan.paths > 0 &&
              Number.isFinite(scan.yieldUnits) && scan.yieldUnits >= 0) samples.push(scan.yieldUnits / scan.paths);
        }
      } else if(record.type&&record.status==='completed'&&record.paths?.length>0){
        if(record.batchScans?.length || !Array.isArray(record.materials))continue;
        const issues = new Set(['inventoryBeforeIssueNames','inventoryAfterIssueNames',
          'inventoryBeforeNotFoundNames','inventoryAfterNotFoundNames'].flatMap(k=>Array.isArray(run.execution[k]) ? run.execution[k] : []));
        const ids=new Set(record.materials.filter(x=>x && !issues.has(x.name)).map(x=>String(x.materialId)));
        if(!objective.scanIds.every(id=>ids.has(id)))continue;
        const count=measureYieldUnits(objective,run.inventoryBefore??{},run.inventoryAfter??{},recipes);
        if(count!=null)samples.push(count/record.paths.length);
      }
    }
  }
  return samples.slice(-12);
}

/** 根据近期产量预估未来的路线条数，越接近目标越短；无产量或未知时只做谨慎小批次，不终止。 */
export function estimateRouteBatch({missingUnits,samples=[],maxBatch=4,remaining=Infinity}) {
  const cap=Number.isSafeInteger(Number(maxBatch))?Math.max(1,Math.min(20,Number(maxBatch))):4;
  if(remaining<=0||missingUnits===0)return {count:0,estimatedRoutes:0,meanYield:null};
  if(!Number.isFinite(missingUnits)||missingUnits<0)return {count:Math.min(1,remaining),estimatedRoutes:null,meanYield:null};
  const usable=samples.filter(x=>Number.isFinite(x)&&x>=0).slice(-8);
  const positive=usable.filter(x=>x>0);
  if(!positive.length){return {count:Math.min(1,remaining),estimatedRoutes:null,meanYield:null};}
  // 不因0收益而降低估计速度或盲目扩大批次；优先用有实际材料增长的样本。
  const mean=positive.reduce((sum,x)=>sum+x,0)/positive.length;
  const estimatedRoutes=Math.max(1,Math.ceil(missingUnits/mean));
  const conservative=Math.max(1,Math.floor(missingUnits/(mean*1.25)));
  return {count:Math.min(cap,remaining,conservative),estimatedRoutes,meanYield:mean};
}