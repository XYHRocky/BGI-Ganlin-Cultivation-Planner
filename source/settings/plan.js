// BGI、设置窗口与本地工具使用同一份合同。人物顺序即优先级。
export function validatePlan(input, schema) {
  const plan = typeof input === 'string' ? JSON.parse(input) : input;
  function visit(x, s, at) {
    const fail = why => { throw Error(at + ' ' + why); };
    if (s.enum) {
      if (!s.enum.includes(x)) fail('不在可用选项中');
    } else if (s.type === 'object') {
      if (!x || typeof x !== 'object' || Array.isArray(x)) fail('必须是对象');
      for (const k of s.required??[]) if (!Object.hasOwn(x,k)) fail('缺少 '+k);
      for (const [k,v] of Object.entries(x)) {
        if (!Object.hasOwn(s.properties,k)) fail('未知字段 '+k);
        visit(v,s.properties[k],at+'.'+k);
      }
    } else if (s.type === 'array') {
      if (!Array.isArray(x) || x.length<s.minItems || x.length>s.maxItems || s.uniqueItems && new Set(x).size!==x.length) fail('列表长度或重复项错误');
      x.forEach((v,i)=>visit(v,s.items,at+'['+i+']'));
    } else if (s.type === 'integer') {
      if (!Number.isSafeInteger(x) || x<s.minimum || x>s.maximum) fail('请输入整数 '+s.minimum+' 至 '+s.maximum);
    } else if (typeof x!==s.type || s.pattern && !new RegExp(s.pattern).test(x)) fail('格式错误');
  }
  visit(plan,schema,'计划');
  const seen=new Set();
  for(const h of plan.heroes) {
    if (seen.has(h.name)) throw Error('角色重复 '+h.name);
    seen.add(h.name);
    if (h.ascend && (!h.level || h.level===90)) throw Error(h.name+' 该等级不可突破');
    if (h.enabled!==false && !h.level && !h.talents.some(Boolean) && !h.weapon) throw Error(h.name+' 未选择培养项目');
    const w=h.weapon;
    if (!w) continue;
    if (w.target===90 && w.ascend || w.currentAscend && ![20,40,50,60,70,80].includes(w.current)) throw Error('武器突破标记无效');
    if (w.name==='当前' ? w.current!=null || w.currentAscend : !w.current || w.current>w.target || w.current===w.target && w.currentAscend && !w.ascend) throw Error('请核对武器当前与目标等级');
  }
  if(plan.weekly){
    const w=plan.weekly, d=new Date(w.week+'T00:00:00Z');
    if(d.getUTCDay()!==1 || d.toISOString().slice(0,10)!==w.week || w.available.some(n=>w.claimed.includes(n))) throw Error('周本须填写周一日期，可领和已领不能重叠');
  }
  return plan;
}
export function assertKey(key) {
  if(typeof key!=='string'||!/^[a-f0-9]{16,32}$/.test(key)) throw Error('计划绑定码无效，请在完整养成组首次保存');
  return key;
}
export function publicPlan(entry){
  const {planKey,planRev,planJson,dailyFallback}=entry.config;
  const legacy=planJson?undefined:Object.fromEntries(['targetInputMode','selectedCharacter','autoCharacterTargetLevel','autoNormalAttackTargetLevel','autoElementalSkillTargetLevel','autoElementalBurstTargetLevel','autoWeaponMode','autoWeaponTargetLevel','selectedWeapon','weaponLevelRange'].filter(k=>entry.config[k]!=null).map(k=>[k,entry.config[k]]));
  return {key:assertKey(planKey),rev:Number(planRev),legacy,plan:planJson ? JSON.parse(planJson) : null,fallback:dailyFallback,enabled:entry.enabled};
}

export const strategyHint='请到「队伍与树脂」核对对应队伍和战斗策略。使用 BGI 已保存的策略名称，或检查全局策略与自动匹配范围。';
export const autoHint='未指定策略时沿用 BGI 默认设置。按队伍自动匹配可能找不到脚本，建议先核对队伍和已有策略。';
export const pendingHint='原粹有未核实挂账，当日暂停联合树脂任务。先核对同一账号的前后余额、领奖及任务记录。缺少证据不要重试、改账或提高上限。下个服务器日重新盘点。';
export function strategyIssue(value){
  if(value==null||value==='')return '';
  if(typeof value!=='string')return '策略名称必须是文本';
  const name=value.trim().replace(/^(auto:|keymouse:)/i,'');
  if(!name||/[<>:"|?*\x00-\x1f]/.test(name)||name.split(/[/\\]/).some(x=>!x||x==='.'||x==='..'||/[. ]$/.test(x)))
    return '请填写 BGI 内的策略名称或相对子目录，不能使用绝对路径、上级目录或无效字符';
  return '';
}

// 旧宿主只有 WPF 普通文本框。简写与 HTML 共用 planJson，不增加第二份目标。
// 只在读取原生配置组草稿时调用，CLI、导入和共享记录仍使用严格 JSON。
export function nativeDraft(raw,schema){
  const source=String(raw.planJson??'').trim();
  if(!source||source.startsWith('{'))return raw;
  if(source.length>4096)throw Error('联合目标简写过长，请使用完整计划');
  if(raw.targetInputMode?.startsWith('材料库存')||raw.runPurpose==='仅刷角色圣遗物')
    throw Error('库存或独立圣遗物模式请清空联合目标，未执行');
  const parts=source.split(/[;；\n]/u).map(s=>s.trim());
  if(!parts.at(-1))parts.pop();
  const heroes=[];
  let budget=0,explicit=false;
  for(const [i,s] of parts.entries()){
    const cap=/^原粹\s*(\d+)$/u.exec(s);
    if(cap){
      if(explicit)throw Error('联合目标只能填写一次原粹上限');
      explicit=true;budget=Number(cap[1]);continue;
    }
    const m=/^(\S+)\s+(0|20|40|50|60|70|80|90)([+＋]?)(?:\s+(0|[1-9]|10)[/／](0|[1-9]|10)[/／](0|[1-9]|10))?$/u.exec(s);
    if(!m)throw Error('联合目标第 '+(i+1)+' 项格式错误。示例 北斗 80+ 6/9/9；欧洛伦 90；原粹0');
    const hero={name:m[1],level:Number(m[2]),talents:m.slice(4,7).map(x=>Number(x??0))};
    if(m[3])hero.ascend=true;
    heroes.push(hero);
  }
  const plan=validatePlan({heroes,budget,fallback:raw.dailyFallback||'保留树脂'},schema);
  return {...raw,planJson:JSON.stringify(plan)};
}
