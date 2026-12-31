import { effectiveOptions } from '../settings/policy.js';
import { validatePlan, assertKey, publicPlan } from '../settings/plan.js';
import { assertExecutionConfirmed, normalizeScriptSettings } from './settings.js';
import { compileResinPolicyV2 } from './resin-policy-v2.js';
import { isCancellationError } from './error-classifier.js';

export const DAILY = Object.freeze({
  off: '常规运行', save: '开启或更新长期每日设置（仅保存）', disable: '停用本账号长期计划',
  resin: '角色养成增强版｜智能树脂与每日补委托', gather: '角色养成增强版｜智能材料采集',
});
const PROFILES = 'record/daily-plans.json';

export function serverDate(now, offset) {
  if (!Number.isFinite(offset)) throw new Error('无法确认服务器时区');
  return new Date(now + offset - 4 * 3600000).toISOString().slice(0, 10);
}

function load(file, path, initial) {
  if (!file.IsFile(path)) return initial;
  const data = JSON.parse(file.readTextSync(path));
  if (!data || data.version !== 1) throw new Error('长期计划记录版本异常，未覆盖');
  return data;
}

async function save(file, path, value) {
  const data = JSON.stringify(value, null, 2);
  await file.writeText(path, data, false);
  if (file.readTextSync(path) !== data) throw new Error('长期计划记录写入校验失败');
}

// 只保存设置页的目标和执行参数，绝不保存角色识别结果、库存、树脂余量或执行确认到共享目标。
function snapshot(raw, file, profiles, uid) {
  const fields = JSON.parse(file.readTextSync('settings.json'));
  const config = {};
  for (const field of fields) {
    if (field.type === 'separator' || ['dailyAction','executionConfirmed','overlayProgress'].includes(field.name)) continue;
    config[field.name] = raw[field.name] ?? field.default;
  }
  if (config.runPurpose !== '正常培养' || config.targetInputMode === '预览目标（不执行）') {
    throw new Error('请在正常培养下选择读取档案并执行或材料库存目标，预览不能保存为长期任务');
  }
  if (config.resinStrategy === '仅浓缩') throw new Error('长期培养仅使用原粹，请先在秘境树脂选项中允许原粹');
  if(config.planJson?.trim()){
    const plan=validatePlan(config.planJson,JSON.parse(file.readTextSync('settings/plan.schema.json')));
    if(!plan.heroes.some(h=>h.enabled!==false))throw Error('未启用角色');
    if(plan.fallback)config.dailyFallback=plan.fallback;
    config.targetInputMode='读取档案并执行';
  } else if (config.targetInputMode.startsWith('材料库存')) {
    if (!String(config.materialInventoryTargets ?? '').trim()) throw new Error('请填写材料库存目标');
  } else {
    if (config.autoWeaponMode !== '仅培养指定武器' && (!config.selectedCharacter || config.selectedCharacter === '不选择角色')) {
      throw new Error('请选择长期培养角色');
    }
    if (config.autoWeaponMode.includes('指定武器') && (!config.selectedWeapon || config.selectedWeapon === '不选择武器')) {
      throw new Error('请选择指定武器');
    }
  }
  effectiveOptions(config);
  const account = String(config.routeCooldownAccount ?? '').trim() || '默认账号';
  // 首次直接延用既有 CD 标签。另一账号不复用已绑定的标签。
  const used = Object.entries(profiles).some(([other, p]) => other !== uid && p.config.routeCooldownAccount === account);
  if (used) throw new Error('路线CD账户名称已绑定其他账号，请填写本账号原有的独立名称');
  config.routeCooldownAccount = account;
  config.resinStrategy = '仅原粹';
  config.roleArtifactFillEnabled = false;
  config.artifactRunMode = '关闭圣遗物填充';
  config.allowUnowned = false;
  compileResinPolicyV2(normalizeScriptSettings(config));
  return config;
}

function stageResult(execution) {
  const items = [...(execution.tasks ?? []), ...(execution.routes ?? []), ...(execution.warnings ?? [])];
  const failure = items.find(i => i.code === 'cancelled' || i.code === 'cleanup_failed' || i.status === 'failed');
  if (failure) return { status: failure.code === 'cancelled' ? 'interrupted' : 'failed', code: failure.code };
  const unknown = items.find(i => i.status === 'unconfirmed');
  if (unknown) return { status: 'unconfirmed', code: unknown.code };
  if (execution.routes?.some(r => r.status === 'completed')) return { status: 'completed', code: 'routes_completed' };
  return { status: execution.status, code: execution.code };
}

// 一次进程只执行一个配置组项目。委托和凯瑟琳完全由后续的独立项目负责。
export async function runDailyAction(raw, { file, getUid, getOffset, log, run, now = Date.now }) {
  const action = raw.dailyAction;
  if (!Object.values(DAILY).includes(action)) throw new Error('未知的长期计划入口');
  if (action !== DAILY.disable) assertExecutionConfirmed(raw);
  const uid = String(await getUid()).trim();
  if (!/^[1-9]\d{8,9}$/.test(uid)) throw new Error('当前账号 UID 未能确认，不读取其他账号计划');
  if(file.IsFile(PROFILES+'.lock'))throw Error('计划工具正在写入或上次交接中断，暂不读取共享计划');
  const plans = load(file, PROFILES, { version: 1, profiles: {} });
  const active = plans.profiles[uid];
  if (action === DAILY.save) {
    const config = snapshot(raw, file, plans.profiles, uid);
    const old=active?.config;
    if(config.planKey || old?.planKey){
      const key=assertKey(config.planKey);
      if(old?.planKey && key!==old.planKey || Object.entries(plans.profiles).some(([k,p])=>k!==uid&&p.config.planKey===key))
        throw Error('绑定码不属于当前账号，请为每个账号使用独立的完整配置组');
      const rev=Number(old?.planRev||0);
      if(Number(config.planRev)!==rev)throw Error('检测到较新的共享计划，请重开设置、同步后再保存');
      config.planRev=String(rev+1);
    }
    plans.profiles[uid] = { enabled: true, config };
    await save(file, PROFILES, plans);
    if(config.planKey)await save(file,'settings/view-'+config.planKey+'.json',publicPlan(plans.profiles[uid]));
    log.warn('[长期计划] 已开启并保存。请关闭已有重复的体力消耗计划。原一条龙未修改，本次不执行刷取');
    return;
  }
  if (action === DAILY.disable) {
    if (active) {
      active.enabled = false;
      if(active.config.planKey)active.config.planRev=String(Number(active.config.planRev)+1);
      await save(file, PROFILES, plans);
      if(active.config.planKey)await save(file,'settings/view-'+assertKey(active.config.planKey)+'.json',publicPlan(active));
    }
    log.info('[长期计划] 已停用。独立的委托脚本由配置组单独控制');
    return;
  }
  if (active?.enabled !== true) {
    log.info('[长期计划] 本账号尚未开启，跳过该项目');
    return;
  }

  const stage = action === DAILY.resin ? 'resin' : 'gather';
  const date = serverDate(now(), Number(getOffset()));
  const path = 'record/daily-state-' + uid + '.json';
  const state = load(file, path, { version: 1, uid, stages: {} });
  if (state.uid !== uid) throw new Error('长期计划账号记录不匹配');
  for (const [key, previous] of Object.entries(state.stages)) {
    if (previous.status === 'running') {
      state.lastIssue = { stage: key, date: state.date, status: 'interrupted', code: 'unfinished' };
      previous.status = 'interrupted';
      log.warn('[长期计划] 检测到上次中断，本次重读实际状态');
    }
  }
  if (state.date !== date) state.stages = {};
  state.date = date;
  state.stages[stage] = { status: 'running' };
  await save(file, path, state);
  try {
    const gather = stage === 'gather';
    const config = { ...active.config, executionConfirmed: raw.executionConfirmed,
      useServerWeekday: true, allowUnowned: false, overlayProgress: '', resinStrategy: '仅原粹',
      artifactRunMode: '关闭圣遗物填充', roleArtifactFillEnabled: false,
      discoverRoutes: gather || !!active.config.ganlinV4, domainExecutionEnabled: !gather,
      ...(gather ? { bossRunMode: '关闭 Boss' } :
        { gatheringRouteExecutionEnabled: false, monsterRouteExecutionEnabled: false }),
    };
    const execution = await run(config, { stage, uid, date, ...(active.config.ganlinV4?{routeFlags:{gatheringRouteExecutionEnabled:active.config.gatheringRouteExecutionEnabled,monsterRouteExecutionEnabled:active.config.monsterRouteExecutionEnabled}}:{}) });
    state.stages[stage] = stageResult(execution);
    if (state.stages[stage].status === 'interrupted') throw Object.assign(new Error('操作已取消'), { code: 'cancelled' });
    if (!gather) log.info('[长期计划] 树脂阶段已结束。补委托由配置组下一项（若启用）核对，凯瑟琳奖励未确认');
  } catch (error) {
    state.stages[stage] = { status: isCancellationError(error) ? 'interrupted' : 'failed',
      code: error?.code ?? 'error', message: String(error?.message ?? error).slice(0, 160) };
    throw error;
  } finally {
    const result = state.stages[stage];
    if (['failed','interrupted','unconfirmed'].includes(result.status)) state.lastIssue = { stage, date, ...result };
    await save(file, path, state);
  }
}
