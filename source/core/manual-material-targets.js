import { baseUnits } from './route-batch.js';

/** 精确名称=目标库存；怪物组名=绿,蓝,紫（依原生配方识别等级）。重复目标拒绝猜测。 */
export function parseMaterialInventoryTargets(text, materials, recipes, sourceCandidates, legacyAliases = {}) {
  const nameIds=new Map(), aliases=new Map();
  for(const [id,material] of Object.entries(materials)){
    if(!material?.name)continue;
    if(!nameIds.has(material.name))nameIds.set(material.name,[]);
    nameIds.get(material.name).push(id);
  }
  for(const [id,candidate] of Object.entries(sourceCandidates??{})){
    if(candidate?.type!=='monster'||!materials[id])continue;
    for(const name of candidate.routeNames??[]){if(!aliases.has(name))aliases.set(name,new Set());aliases.get(name).add(id);}
  }
  const requirements=new Map(), summary=[];
  const put=(id,count)=>{
    if(!materials[id]||materials[id].status==='excluded')throw new Error(`材料不在支持的养成库存范围：${materials[id]?.name??id}`);
    if(requirements.has(id))throw new Error(`重复指定库存目标：${materials[id].name}`);
    requirements.set(id,count);
  };
  for(const segment of String(text??'').split(/[;；\r\n]+/).map(s=>s.trim()).filter(Boolean)){
    const match=segment.match(/^(.+?)\s*[=＝:：]\s*(\d+(?:\s*[,，]\s*\d+){0,2})$/);
    if(!match)throw new Error(`材料目标格式错误：${segment}；示例 微光角菌=105;纳塔龙众=0,18,36`);
    const name=match[1].trim(), counts=match[2].split(/[,，]/).map(s=>Number(s.trim()));
    if(counts.some(n=>!Number.isSafeInteger(n)||n<0||n>(name==='摩拉'?2147483647:999999)))throw new Error(`材料目标数量无效：${name}`);
    if(counts.length===1){
      const found=nameIds.get(name)??[];
      if(found.length!==1)throw new Error(`材料名称未收录或不唯一：${name}`);
      put(found[0],counts[0]);
      summary.push(`${name} → 库存 ${counts[0]}`);
    }else if(counts.length===3){
      const ids=[...(Object.hasOwn(legacyAliases,name) ? (legacyAliases[name]??[]) : (aliases.get(name)??[]))].sort((a,b)=>baseUnits(a,recipes)-baseUnits(b,recipes));
      if(ids.length!==3||!ids.every((id,i)=>baseUnits(id,recipes)===[1,3,9][i])||!ids.slice(1).every((id,i)=>String(recipes[id]?.inputs?.[0]?.id)===ids[i]))throw new Error(`怪物系列不存在、不完整或有歧义：${name}；请改用具体材料名称逐项输入`);
      ids.forEach((id,i)=>put(id,counts[i])); summary.push(`${name} → ${ids.map((id,i)=>`${materials[id].name} ${counts[i]}`).join(' / ')}`);
    }else throw new Error('三品质目标须填写三个数字：低、中、高');
  }
  const requested=[...requirements].filter(([,count])=>count>0).map(([materialId,count])=>({materialId,count}));
  if(!requested.length)throw new Error('请填写至少一个大于0的库存目标');
  return {targets:[{kind:'material',id:'material:manual-stock',name:'自定义材料库存',requirements:requested}],summary,targetOutcomes:[{kind:'material',name:'自定义材料库存',component:'inventory',status:'pending',message:'按用户指定库存统计，不读取角色档案'}]};
}

/** 对角色库尚未收录但旧材料库已有名称的材料提供仅本地内部ID。与角色目标共用背包扫描入口。 */
export function augmentManualCatalog(materials, recipes, sourceCandidates, legacy, cooldownRules) {
  if(legacy?.schemaVersion!==1||!Array.isArray(legacy.families)||!cooldownRules?.rules?.localSpecialty)throw new Error('旧材料映射库无效');
  const byName=new Map();
  for(const [id,item] of Object.entries(materials))if(item?.name){if(!byName.has(item.name))byName.set(item.name,[]);byName.get(item.name).push(id);}
  let localSeq=101900000, monsterSeq=112900000;
  const ensure=(name,type,routeNames)=>{
    const existing=byName.get(name)??[];
    if(existing.length>1)return null;
    if(existing.length===1)return existing[0];
    let id;
    do{id=String(type==='localSpecialty'?localSeq++:monsterSeq++);}while(materials[id]);
    materials[id]={name,status:'manual',executionType:'none',legacySupplemental:true,reason:'旧材料库补充；要求背包识别确认后才能执行'};
    sourceCandidates[id]={materialId:id,name,type,routeNames};
    byName.set(name,[id]);return id;
  };
  const aliases={};
  for(const group of legacy.families){
    const names=String(group.name).split('/').map(s=>s.trim()).filter(Boolean);
    if(!names.length||!Array.isArray(group.materials)||group.materials.length!==3||new Set(group.materials).size!==3)continue;
    const ids=group.materials.map(name=>ensure(name,'monster',names));
    if(ids.some(x=>!x)||new Set(ids).size!==3)continue;
    if(ids.slice(1).some((id,i)=>recipes[id]&&(recipes[id].resultCount!==1||recipes[id].inputs?.length!==1||String(recipes[id].inputs[0].id)!==ids[i]||recipes[id].inputs[0].count!==3)))continue;
    for(let i=1;i<3;i++)if(!recipes[ids[i]])recipes[ids[i]]={resultCount:1,inputs:[{id:ids[i-1],count:3}]};
    if(!ids.every((id,i)=>baseUnits(id,recipes)===[1,3,9][i]))continue;
    for(const name of [...names,group.name]){if(!Object.hasOwn(aliases,name))aliases[name]=ids;else if(JSON.stringify(aliases[name])!==JSON.stringify(ids))aliases[name]=null;}
  }
  for(const name of Object.keys(cooldownRules.rules.localSpecialty)) {
    if(/^\d+h狗粮$/.test(name))continue;
    ensure(name,'localSpecialty',[name]);
  }
  return aliases;
}
export function augmentLeylineMaterials(materials){
 for(const [id,name,kind] of [['202','摩拉','藏金之花'],['104003','大英雄的经验','启示之花']]){
  if(materials[id]&&materials[id].name!==name)throw Error('地脉花材料 ID 冲突');
  materials[id]={name,status:'supported',executionType:'leyLine',leyLineKind:kind,priority:1};
 }
}
