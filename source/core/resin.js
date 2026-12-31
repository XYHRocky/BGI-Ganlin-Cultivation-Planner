const UNLIMITED_USE_COUNT = 9999;

// 表示领奖的树脂等价值，不表示此时还要额外扣除同等数量的原粹树脂。
export const RESIN_POINTS = Object.freeze({ original20: 20, original40: 40, condensed: 60, transient: 60, fragile: 60 });

/**
 * 将脚本设置转换为 AutoDomainParam 可直接使用的树脂策略。
 * 指定次数使用 9999 作为“本次尽量用完该类型”的上限；BetterGI 在树脂不足时会自行退出。
 */
export function buildDomainResinPolicy(settings) {
  const enabled = {
    // 不合成树脂；默认优先消耗当前已有的浓缩树脂，再使用原粹树脂。
    original: settings.domainUseOriginalResin !== false,
    condensed: settings.domainUseCondensedResin !== false,
    transient: settings.domainUseTransientResin === true,
    fragile: settings.domainUseFragileResin === true,
  };
  const names = {
    original: '原粹树脂',
    condensed: '浓缩树脂',
    transient: '须臾树脂',
    fragile: '脆弱树脂',
  };
  // 按设置页的浓缩 → 原粹 → 须臾 → 脆弱顺序显式传给 BetterGI。
  const priority = ['condensed', 'original', 'transient', 'fragile']
    .filter((key) => enabled[key]).map((key) => names[key]);
  return {
    specifyResinUse: true,
    priority,
    originalResinUseCount: enabled.original ? UNLIMITED_USE_COUNT : 0,
    // 原生任务会继承全局20/40计数，使用通用计数时必须将两个独立计数清零。
    originalResin20UseCount: 0,
    originalResin40UseCount: 0,
    condensedResinUseCount: enabled.condensed ? UNLIMITED_USE_COUNT : 0,
    transientResinUseCount: enabled.transient ? UNLIMITED_USE_COUNT : 0,
    fragileResinUseCount: enabled.fragile ? UNLIMITED_USE_COUNT : 0,
  };
}

/**
 * 将脚本编译出的树脂规则写入 BetterGI 0.66 的自动秘境参数。
 * 显式写入优先级，避免继承全局“自动秘境”配置后改变脚本设置页展示的顺序。
 */
export function applyDomainResinPolicyToParam(param, policy) {
  if (!param?.ResinPriorityList
    || typeof param.ResinPriorityList.Clear !== 'function'
    || typeof param.ResinPriorityList.Add !== 'function') {
    throw new Error('当前 BetterGI 未提供自动秘境树脂优先级接口；请升级 BetterGI 0.66.0 或更高版本');
  }
  param.SpecifyResinUse = policy.specifyResinUse;
  param.ResinPriorityList.Clear();
  for (const name of policy.priority) param.ResinPriorityList.Add(name);
  param.OriginalResinUseCount = policy.originalResinUseCount;
  param.OriginalResin20UseCount = policy.originalResin20UseCount ?? 0;
  param.OriginalResin40UseCount = policy.originalResin40UseCount ?? 0;
  param.CondensedResinUseCount = policy.condensedResinUseCount;
  param.TransientResinUseCount = policy.transientResinUseCount;
  param.FragileResinUseCount = policy.fragileResinUseCount;
}

/**
 * 把点数上限预分配成原生接口分别计数的额度，各项之和不超过总预算。
 * 不知道实际库存与消耗时，不将某一类型未用完的额度再次分给另一类型。
 */
export function limitDomainResinPolicyByPoints(policy, maxResin) {
  if (!Number.isSafeInteger(maxResin) || maxResin < 20 || maxResin % 20 !== 0 || maxResin > 60000) {
    throw new Error('秘境树脂上限必须是20到60000之间的20点整数倍');
  }
  const bounded = { ...policy, priority: [], originalResinUseCount: 0,
    originalResin20UseCount: 0, originalResin40UseCount: 0,
    condensedResinUseCount: 0, transientResinUseCount: 0, fragileResinUseCount: 0 };
  const choices = {
    浓缩树脂: [['condensed', 'condensedResinUseCount', '浓缩']],
    原粹树脂: [['original40', 'originalResin40UseCount', '40点原粹'], ['original20', 'originalResin20UseCount', '20点原粹']],
    须臾树脂: [['transient', 'transientResinUseCount', '须臾']],
    脆弱树脂: [['fragile', 'fragileResinUseCount', '脆弱']],
  };
  const allocations = [];
  let remaining = maxResin;
  let originalRemaining = Number.isSafeInteger(policy.originalPointsLimit) ? policy.originalPointsLimit : Infinity;
  for (const name of new Set(policy.priority)) {
    if (!choices[name]) throw new Error(`未知的秘境树脂类型：“${name}”`);
    let used = false;
    // 0.68/0.69 native maps mixed 20/40 old fields to one default tier; never mix tiers on a strict budget.
    const originalAvailable=Math.floor(Math.min(remaining,originalRemaining)/20)*20;
    const types=policy.strictNativeBudget&&name==='原粹树脂' ? choices[name].filter(([t])=>t===(originalAvailable%40===0?'original40':'original20')) : choices[name];
    for (const [type, field, label] of types) {
      // 顺序只是优先级，不代表授权；还必须检查对应的原次数配置。
      const enabled = type.startsWith('original')
        ? policy.originalResinUseCount > 0 || policy[field] > 0 : policy[field] > 0;
      if (!enabled) continue;
      const pointsPerUse = RESIN_POINTS[type];
      const cap = type === 'condensed' && Number.isSafeInteger(policy.condensedStockLimit) ? policy.condensedStockLimit : type === 'fragile' && Number.isSafeInteger(policy.fragileStockLimit) ? Math.min(policy.fragileStockLimit,policy.fragileResinUseCount) : type.startsWith('original') ? Math.floor(originalRemaining / pointsPerUse) : Infinity;
      const count = Math.min(Math.floor(remaining / pointsPerUse), cap,policy.strictNativeBudget?999:Infinity);
      if (count === 0) continue;
      bounded[field] = count;
      remaining -= count * pointsPerUse;
      if(type.startsWith('original')) originalRemaining -= count * pointsPerUse;
      allocations.push({ type, label, count, pointsPerUse });
      used = true;
    }
    if (used) bounded.priority.push(name);
  }
  if (allocations.length === 0) {
    throw new Error(`所选秘境树脂无法执行${maxResin}点预算；请增加上限或允许使用原粹树脂`);
  }
  return { ...bounded, maxClaims: allocations.reduce((sum, item) => sum + item.count, 0),
    resinBudget: { maxResin, plannedResin: maxResin - remaining, unallocatedResin: remaining, allocations } };
}

// 0.69 exposes the exact unified model. Legacy ley-line count allows other types by default.
// Fail before dispatch unless the native object preserves every count and original tier.
export function configureStrictLeyLineResin(param, donor, policy){
  if(!policy?.strictNativeBudget||typeof donor?.ResolveResinUsage!=='function'||typeof param?.ResolveResinUsage!=='function')throw Error('当前 BGI 不支持地脉花分项树脂限量（需新版原生接口）');
  applyDomainResinPolicyToParam(donor,policy);
  donor.ResolveResinUsage();
  const expected={Original:(policy.originalResin20UseCount??0)+(policy.originalResin40UseCount??0),Condensed:policy.condensedResinUseCount,Transient:0,Fragile:policy.fragileResinUseCount};
  const tier=policy.originalResin20UseCount?'Only20':policy.originalResin40UseCount?'Prefer40':null;
  const name=value=>typeof value?.ToString==='function'?String(value.ToString()):String(value);
  function check(u){
    if(!u||name(u.Mode)!=='PerType'||Object.entries(expected).some(([k,v])=>Number(u.Counts?.[k])!==v)||tier&&name(u.OriginalTier)!==tier)
      throw Error('地脉花限量参数回读不一致，未启动');
  }
  check(donor.ResinUsage);
  param.ResinUsage=donor.ResinUsage;
  param.ResolveResinUsage();
  check(param.ResinUsage);
  param.IsGoToSynthesizer=false;
  param.TargetItems?.Clear();
  return param;
}

// Real 0.69 single-condensed acceptance confirmed these legacy properties are exposed.
// Do not dispatch a strict native claim unless every authorized count reads back.
export function verifyStrictDomainResin(param,policy,maxClaims){
 if(!policy?.strictNativeBudget)return false;
 if(!Number.isSafeInteger(maxClaims)||maxClaims<1||maxClaims>9999)throw Error('严格秘境领奖次数无效');
 param.DomainRoundNum=maxClaims;
 const fields=['OriginalResinUseCount','OriginalResin20UseCount','OriginalResin40UseCount','CondensedResinUseCount','TransientResinUseCount','FragileResinUseCount'];
 const expected=['originalResinUseCount','originalResin20UseCount','originalResin40UseCount','condensedResinUseCount','transientResinUseCount','fragileResinUseCount'];
 if(param.SpecifyResinUse!==true||Number(param.DomainRoundNum)!==maxClaims||fields.some((f,i)=>Number(param[f])!==Number(policy[expected[i]]??0)))throw Error('严格秘境树脂次数回读不符，未调用原生任务');
 if(param.AutoArtifactSalvage!==false)throw Error('禁止自动分解圣遗物');
 return true;
}
