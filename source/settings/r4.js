export const leyLineCountries=["蒙德","璃月","稻妻","须弥","枫丹","纳塔","挪德卡莱","至冬"];
// 共享校验。配置、执行器与本地 AI 的边界相同。
export const presets=['智能养成','只采集','只打怪','仅树脂','仅生成计划'];
export const modes=['hero','material','artifact','daily'];
export const current='[甘霖·沿用当前队伍]';
export function budget(n=200){
 if(!Number.isSafeInteger(n)||n<0)throw Error('预算需为非负安全整数');
 return n;
}
export function prepared(items){
 const live=items.filter(x=>!x.excluded);
 const unknown={cells:0,color:'gray',label:'待读取'};
 if(!live.length||live.some(x=>!Number.isFinite(x.have)||!Number.isFinite(x.need)||x.need<=0||x.have<0||!(x.weight>0)))return unknown;
 const all=live.every(x=>x.have>=x.need);
 const ratio=live.reduce((s,x)=>s+Math.min(1,x.have/x.need)*x.weight,0)/live.reduce((s,x)=>s+x.weight,0);
 const cells=Math.round(4*ratio);
 return {cells,color:all?'green':cells===1?'red':cells===2?'orange':cells?'yellow':'empty',label:all?'已备齐':cells+' 格 · 仍有缺口'};
}
export function cost(m,count,tiers){
 const t=m?.executionType;
 // 只做相对权重。摩拉、经验以一轮花的典型产出折算，避免基础货币淹没限量材料。
 if(m?.name==='摩拉')return Math.max(1,count/60000*20);
 if(/经验书|大英雄的经验|冒险家的经验|流浪者的经验/.test(m?.name))return Math.max(1,count/5*20);
 return count*(t==='boss'?40:t==='domain'?20:t==='weeklyBoss'||m?.weeklyBoss?60:1)*Math.min(27,3**tiers);
}
export function groupSets(names,sets,version){
 if(!Array.isArray(names)||!names.length||new Set(names).size!==names.length)throw Error('请选择至少一套且不要重复');
 const result=new Map();
 for(const name of names){
  const m=Object.hasOwn(sets,name)?sets[name]:null;
  if(!m?.supported||!m.domainName)throw Error('没有可验证秘境的套装 '+name);
  if(m.domainName==='影蚀的遗伤'&&version&&!/^v?0\.69\.0(?:\.0)?$/.test(version))throw Error('影蚀的遗伤需要 0.69');
  if(!result.has(m.domainName))result.set(m.domainName,[]);
  result.get(m.domainName).push(name);
 }
 return [...result].map(([domainName,sets])=>({domainName,sets}));
}
export function readMode(input,db,validate,schema){
 const p=typeof input==='string'?JSON.parse(input):input;
 if(!p||typeof p!=='object'||Array.isArray(p)||!modes.includes(p.mode)||p.version!==4)throw Error('需要第 4 版四模式方案');
 const valid={hero:['plan'],material:['materials','budget'],artifact:['sets','budget'],daily:['name','connect','tasks']}[p.mode];
 const clean=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error('有不允许的字段')};
 clean(p,['mode','version',...valid,...(p.mode==='daily'?[]:['resin'])]);
 if(p.resin!==undefined){clean(p.resin,['condensed','fragile','fragileDailyMax','leyLineCountry']);if(p.resin.leyLineCountry!==undefined&&!leyLineCountries.includes(p.resin.leyLineCountry))throw Error('未知地脉花地区');if(typeof p.resin.condensed!=='boolean'||typeof p.resin.fragile!=='boolean'||!Number.isSafeInteger(p.resin.fragileDailyMax)||p.resin.fragileDailyMax<0||p.resin.fragileDailyMax>1000)throw Error('树脂授权格式错误，须明确开关和每日脆弱数量')}
 if(p.mode==='hero'){validate(p.plan,schema);if(!p.plan.heroes.some(h=>h.enabled!==false))throw Error('至少启用一个角色')}
 if(p.mode==='material'){
  if(!Array.isArray(p.materials)||!p.materials.length)throw Error('请添加材料');
  const seen=new Set();
  for(const m of p.materials){
   clean(m,['name','count']);
   if(!db.materials.includes(m.name)||seen.has(m.name)||!Number.isSafeInteger(m.count)||m.count<1||m.count>(m.name==='摩拉'?2147483647:999999))throw Error('材料名或数量无效，或重复');
   seen.add(m.name);
  }
 }
 if(p.mode==='artifact')groupSets(p.sets,db.sets);
 if(['artifact','material'].includes(p.mode))budget(p.budget);
 if(p.mode==='daily'){
  if(typeof p.name!=='string'||!p.name.trim()||p.name.trim()!==p.name||typeof p.connect!=='boolean'||!Array.isArray(p.tasks)||!p.tasks.length)throw Error('请给出现有唯一方案和完整任务列表');
  const seen=new Set();
  for(const t of p.tasks){clean(t,['name','enabled']);if(typeof t.enabled!=='boolean'||typeof t.name!=='string'||!t.name.trim()||seen.has(t.name))throw Error('任务重复或状态错误');seen.add(t.name)}
 }
 return p;
}
export function routeScopeItems(plan,sources,s){
 if(!s.ganlinV4)return plan;
 const allow=id=>{const t=sources[id]?.type;return t==='monster'?s.monsterRouteExecutionEnabled:t==='localSpecialty'?s.gatheringRouteExecutionEnabled:false};
 return {...plan,displayShortages:plan.displayShortages.filter(i=>allow(i.materialId)),requirements:Object.fromEntries(Object.entries(plan.requirements).filter(([id])=>allow(id)))};
}
export const taskNames=['甘霖养成规划助手｜智能树脂与养成','甘霖养成规划助手｜智能补委托','甘霖养成规划助手｜智能材料采集'];
export const clashes=['合成树脂','自动秘境','自动首领讨伐','自动地脉花','自动幽境危战','角色养成增强版｜智能树脂与每日补委托','角色养成增强版｜智能材料采集','每日-历练点不足补委托','自动每日委托','测试-0.9.6智能树脂','测试-0.9.6智能材料采集'];
export function connection(rows){
 if(rows.some(r=>taskNames.includes(r.name)||r.conflictProblem&&r.enabled))throw Error('检测到重复、部分接入或包含其他任务的混合组，请先在 BGI 拆分或停用冲突组');
 const a=rows.map(r=>({...r,enabled:clashes.includes(r.name)||r.conflict===true?false:r.enabled}));
 const pos=a.findIndex(t=>t.name==='领取每日奖励');
 if(pos<0||a.filter(t=>t.name==='领取每日奖励').length!==1)throw Error('请先在 BGI 保留唯一的领取每日奖励任务');
 const group=taskNames.map(name=>({id:'',name,enabled:true}));
 a.splice(pos,0,group[0],group[1]);a.splice(pos+3,0,group[2]);return a;
}
export function applyOrder(rows,requested){
 if(rows.length!==requested.length||new Set(rows.map(r=>r.name)).size!==rows.length)throw Error('任务名称重复或遗漏');
 return requested.map(t=>{const r=rows.find(r=>r.name===t.name);if(!r)throw Error('无同名任务 '+t.name);return {...r,enabled:t.enabled}});
}
