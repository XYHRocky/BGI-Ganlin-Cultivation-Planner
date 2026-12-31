import { hasLeylineAssets, runLegacyLeyLine, readMoraInventory } from './core/leyline-runtime.js';
import { partyAdapter, screenText, routeNeeds, withGatherTeam } from './core/smart-gather.js';
import { effectiveOptions, routeScope, checkModules, blockRoutes } from './settings/policy.js';
import { runDanicaCommunityBoss, isDanicaCommunityBoss } from './community-danica/adapter.js';
import { separateDailyLedger } from './core/resin-ledger.js';
import { readGoals, readJoint, jointSummary, dailyLedger } from './core/joint.js';
import { inspectRoutes } from './core/inspect-routes.js';
import { serverDate } from './core/daily.js';
import { DAILY, runDailyAction } from './core/daily.js';
import { refillOneFragile } from './core/fragile-replenish.js';
import { fallbackTask, parseOriginalResin, readMapResin, runDailyResin } from './core/daily-resin.js';
import { createPlan } from './core/planner.js';
import { createRouteCooldownTracker } from './core/route-cooldown.js';
import { deriveRouteObjective, evaluateRouteObjective, estimateRouteBatch, measureYieldUnits, getHistoricalYields } from './core/route-batch.js';
import { parseMaterialInventoryTargets, augmentManualCatalog, augmentLeylineMaterials } from './core/manual-material-targets.js';
import { extendGuideIdentities, applyCharacterOverlay, selectTravelerTalents, readSupplementalProgress } from './core/character-overlay.js';
import { readRulebook } from './core/rulebook.js';
import { validateCalculationTargets } from './core/requirements.js';
import { scanLegacyFirst, guardNativeCounts } from './core/legacy-bridge.js';
import { applyInventoryScanResult, buildInventoryScanGroups, normalizeInventoryCountMap } from './core/inventory.js';
import { applyMatchedRouteSupport, discoverAutoPathingRoutes } from './core/routes.js';
import {
  buildFailureRunSummary,
  buildNotificationMessages,
  buildRunSummary,
  formatInventoryGainIssues,
  sendNotificationPages,
  shouldSendRunNotifications,
} from './core/report.js';
import { collectExecutionWarningOutcomes } from './core/preflight.js';
import { applyDomainResinPolicyToParam, buildDomainResinPolicy, configureStrictLeyLineResin, verifyStrictDomainResin } from './core/resin.js';
import { compileResinPolicyV2, formatResinPolicyPreview } from './core/resin-policy-v2.js';
import { buildResinQueueRecord, compileResinExecutionQueue, formatResinExecutionLimit, runBoundedResinQueue } from './core/resin-queue.js';
import { normalizeRewardMap } from './core/rewards.js';
import { applyRunRewardEvidence, collectAttemptedMaterialIds } from './core/task-evidence.js';
import { applyBossCompatibility } from './core/boss-compatibility.js';
import { runBossTaskWithSafeExit } from './core/boss-safety.js';
import { buildWeeklyStrategy } from './core/scheduler.js';
import { appendRunHistory, buildRunRecord, findHistoricalInventoryConflicts } from './core/history.js';
import { resolvePlanningWeekday } from './core/server-weekday.js';
import { buildCompletionEstimate } from './core/estimate.js';
import { applyFinalRouteInventoryGains, buildRouteExecutionPlan, runSubscribedRouteFile, prepareLegacyRouteMovement, resolveRouteCompletionEvidence } from './core/route-executor.js';
import { appendArtifactFallbackTask, shouldReadRoleArtifactFallback } from './core/artifact-executor.js';
import { buildRoleArtifactSummary, buildRoleArtifactTask, resolveArtifactGuideRecommendation } from './core/artifact-recommendation.js';
import { switchPartyWithRecovery } from './core/party-switch.js';
import {
  assertExecutionConfirmed,
  normalizeScriptSettings,
  normalizeRoleArtifactSettings,
  resolveRunPurpose,
  validateBossOverrideNames,
} from './core/settings.js';
import { readTrainingGuideArtifactSample } from './guide-reader/index.js';
import { classifyResolvedTargetState } from './core/target-state.js';
import { assertRuntimeCapabilities } from './core/capabilities.js';
import {
  createExecutionOutcome,
  createRunExecution,
  combineRunExecutions,
} from './core/execution-outcome.js';
import { canContinueRoutesAfterResin, classifyBossTaskError, classifyExecutionError, isCancellationError, isUnsafeRouteFailure, isUnsupportedNativeTask, withExecutionContext } from './core/error-classifier.js';
import {
  buildAutomaticProfileTargets,
  buildTargetSummary,
  isAutomaticProfileMode,
  isUnownedProfileError,
  prepareAutomaticProfileRequest,
  readCharacterProfile,
} from './core/character-profile.js';

import { strategyHint, autoHint, strategyIssue, nativeDraft } from './settings/plan.js';

const failureNotificationState = { enabled: false, settings: null, stage: '初始化', targets: [] };

async function readAccountId(){
  const value=typeof genshin.uid==='function'?await genshin.uid():typeof genshin.Uid==='function'?await genshin.Uid():genshin.uid??genshin.Uid;
  const uid=String(value);
  if(!/^[1-9]\d{8,9}$/.test(uid))throw Error('账号未确认');
  return uid;
}
import {current,groupSets,budget,routeScopeItems} from './settings/r4.js';
// R4 套装目标不读取角色，不进入采集、首领或培养链路。
// R4.1 已有浓缩读取：未识别、两次不一致均为未知，绝不合成或购买。
async function readExistingCondensed(expectedUid){
 try{
  const read=async()=>{
   const p=new CountInventoryItemParam();
   p.IconRecognitionMode=ItemIconRecognitionMode.Item;
   p.StopByItemSort=false;
   p.GridScreenName=GridScreenName.PreciousItems;
   p.ItemNames.Add('浓缩树脂');
   const r=normalizeInventoryCountMap(await dispatcher.RunCountInventoryItemTask(p),[{name:'浓缩树脂'}]);
   return Number.isSafeInteger(r['浓缩树脂'])&&r['浓缩树脂']>=0?r['浓缩树脂']:null;
  };
  if(await readAccountId()!==expectedUid)throw Error('账号变化');
  const a=await read(),b=await read();
  await (typeof genshin.returnMainUi==='function'?genshin.returnMainUi():genshin.ReturnMainUi());
  if(await readAccountId()!==expectedUid)throw Error('账号变化');
  return a!==null&&a===b?a:null;
 }catch(e){if(isCancellationError(e)||String(e?.message).includes('账号变化'))throw e;return null}
}
async function readExistingFragile(expectedUid){
 try{
  const read=async()=>{
   const p=new CountInventoryItemParam();
   p.IconRecognitionMode=ItemIconRecognitionMode.Item;
   p.StopByItemSort=false;
   p.GridScreenName=GridScreenName.PreciousItems;
   p.ItemNames.Add('脆弱树脂');
   const r=normalizeInventoryCountMap(await dispatcher.RunCountInventoryItemTask(p),[{name:'脆弱树脂'}]);
   return Number.isSafeInteger(r['脆弱树脂'])&&r['脆弱树脂']>=0?r['脆弱树脂']:null;
  };
  if(await readAccountId()!==expectedUid)throw Error('账号变化');
  const a=await read(),b=await read();
  await (typeof genshin.returnMainUi==='function'?genshin.returnMainUi():genshin.ReturnMainUi());
  if(await readAccountId()!==expectedUid)throw Error('账号变化');
  return a!==null&&a===b?a:null;
 }catch(e){if(isCancellationError(e)||String(e?.message).includes('账号变化'))throw e;return null}
}
async function readLeyLineResource(name,expectedUid){
 try{
  if(await readAccountId()!==expectedUid)throw Error('账号变化');
  let count=null;
  if(name==='摩拉')count=await readMoraInventory();
  else if(name==='大英雄的经验'){
   const read=async()=>{const p=new CountInventoryItemParam();p.IconRecognitionMode=ItemIconRecognitionMode.Item;p.StopByItemSort=false;p.GridScreenName=GridScreenName.CharacterDevelopmentItems;p.ItemNames.Add(name);const r=normalizeInventoryCountMap(await dispatcher.RunCountInventoryItemTask(p),[{name}]);return Number.isSafeInteger(r[name])&&r[name]>=0?r[name]:null};
   const a=await read(),b=await read();if(a!==null&&a===b)count=a;
  }
  await (typeof genshin.returnMainUi==='function'?genshin.returnMainUi():genshin.ReturnMainUi());
  if(await readAccountId()!==expectedUid)throw Error('账号变化');return count;
 }catch(e){if(isCancellationError(e)||String(e?.message).includes('账号变化'))throw e;return null}
}
async function refillBossFragile(expectedUid,expectedOriginal){
 if(await readAccountId()!==expectedUid)throw Error('账号变化');
 if(!['open_resin_supplement_pane_button','fragile_resin_in_supplement_pane'].every(n=>file.IsFile('resin-assets/'+n+'.png')))return {attempted:false};
 const home=()=>typeof genshin.returnMainUi==='function'?genshin.returnMainUi():genshin.ReturnMainUi();
 const words=r=>screenText(...r,captureGameRegion,RecognitionObject,OpenCvSharp.OpenCvSharp.Rect).sort((a,b)=>a.y-b.y||a.x-b.x).map(a=>a.text);
 return refillOneFragile({
  home,wait:sleep,words,click:r=>click(r[0]+Math.floor(r[2]/2),r[1]+Math.floor(r[3]/2)),dismiss:()=>keyPress('ESC'),
  openMap:async()=>{await home();keyPress('M');await sleep(1100);const n=parseOriginalResin(words([960,0,960,130]));return n!==null&&n>=expectedOriginal&&n<40},
  templateClick:(name,r)=>{
   const screen=captureGameRegion();let mat,found;
   try{
    if(Number(screen.Width)!==1920||Number(screen.Height)!==1080)return false;
    mat=file.ReadImageMatSync('resin-assets/'+name+'.png');
    const ro=RecognitionObject.TemplateMatch(mat,...r);ro.Threshold=0.92;ro.MaxMatchCount=2;
    found=screen.FindMulti(ro);
    if(found.Count!==1)return false;
    found[0].Click();return true;
   }finally{if(found)for(let i=0;i<found.Count;i++)found[i].Dispose();mat?.Dispose();screen.Dispose()}
  }
 });
}
async function runSelectedArtifacts(raw) {
 assertExecutionConfirmed(raw);
 const groups=groupSets(JSON.parse(raw.ganlinSets),JSON.parse(file.readTextSync('settings/ganlin.json')).sets,String(getVersion()));
 const setting=normalizeScriptSettings({...raw,runPurpose:'正常培养',resinStrategy:'仅原粹',roleArtifactFillEnabled:false,artifactRunMode:'关闭圣遗物填充',bossRunMode:'关闭 Boss'});
 const uid=await readAccountId(),offset=Number(ServerTime.GetServerTimeZoneOffset());
 const cap=budget(Number(raw.ganlinBudget)),separate=raw.ganlinSeparateResin===true,ledger=(separate?separateDailyLedger:dailyLedger)(file,uid,offset,Date.now(),cap,0);
 const extras=separate&&(raw.ganlinCondensed===true||raw.ganlinFragile===true&&Number(raw.ganlinFragileLimit)>0);
 if(!extras&&(!cap||ledger.remaining()<20)||ledger.pending()||raw.inventoryPreviewOnly||raw.resinEnabled===false){log.info('[套装] 预算不足、待核对或仅预览，未执行');return}
 setting.resinPolicyV2=compileResinPolicyV2(setting);
 const state={initialized:false},domainPolicy=buildDomainResinPolicy(setting);
 for(let i=0;i<groups.length;i++){
  const g=groups[i];
  if(await readAccountId()!==uid||!extras&&ledger.remaining()<20||ledger.pending())break;
  const result=await runDailyResin({plan:{todayQueue:[]},settings:setting,recipes:{},domainPolicy,entries:[],log,ledger,
   fallback:{executionType:'artifactDomain',status:'supported',domainName:g.domainName,dailyFallback:true,materials:[],shortage:0,ganlinDomainsLeft:groups.length-i},
   read:()=>readMapResin({home:()=>typeof genshin.returnMainUi==='function'?genshin.returnMainUi():genshin.ReturnMainUi(),press:keyPress,wait:sleep,capture:captureGameRegion,Rect:OpenCvSharp.OpenCvSharp.Rect,ocr:RecognitionObject.OcrThis,log}),
   readCondensed:()=>readExistingCondensed(uid),
   readFragile:()=>readExistingFragile(uid),
   prepare:prepareDomainParam,execute:async(entry,param)=>{
    if(await readAccountId()!==uid)throw Error('已切换账号，预算保留待查');
    return executeResinQueue([entry],setting,state,param)
   }});
  log.info('[套装] {name} · {status}',g.domainName,result.code);
  if(ledger.pending()||result.status==='failed'||result.code==='no_resin'||result.code==='resin_unreadable')break;
 }
}

async function main(rawSettings = settings, daily = null) {
  const requested=checkModules(rawSettings,daily);
  rawSettings=effectiveOptions(rawSettings);
  if (resolveRunPurpose(rawSettings) === '仅刷角色圣遗物') {
    if(rawSettings.resinEnabled===false){log.info('[计划] 圣遗物未授权树脂，不启动');return;}
    if(rawSettings.ganlinV4&&rawSettings.ganlinSets)return runSelectedArtifacts(rawSettings);
    await runRoleArtifactFarming(rawSettings);
    return;
  }
  const goals=readGoals(rawSettings,file);
  let joint=null;
  if(goals){
    if(!goals.heroes.some(h=>h.enabled!==false))throw Error('本计划没有启用的角色');
    if(rawSettings.resinStrategy==='仅浓缩')throw Error('联合养成仅支持原粹，请先确认授权');
    rawSettings={...rawSettings,resinStrategy:'仅原粹',roleArtifactFillEnabled:false,artifactRunMode:'关闭圣遗物填充',
      dailyFallback:goals.fallback??rawSettings.dailyFallback??'保留树脂',useServerWeekday:true,
      targetInputMode:String(rawSettings.targetInputMode).includes('预览')?'预览目标（不执行）':'读取档案并执行'};
  }
  let scriptSettings;
  try {
    scriptSettings = normalizeScriptSettings(rawSettings);
    scriptSettings.resinPolicyV2 = compileResinPolicyV2(scriptSettings);
    assertExecutionConfirmed(scriptSettings);
  } catch (error) {
    log.error('[配置] {message}', error?.message ?? String(error));
    throw withExecutionContext(error, { code: 'config_invalid', stage: 'preflight' });
  }
  const smartUid=scriptSettings.smartGather&&scriptSettings.gatheringRouteExecutionEnabled&&!scriptSettings.inventoryPreviewOnly?await readAccountId():null;
  if(smartUid&&daily&&smartUid!==String(daily.uid))throw Error('采集账号不一致');
  if(goals && !daily){
    const uid=await readAccountId();
    if(!/^[1-9]\d{8,9}$/.test(uid))throw Error('账号未能确认');
    if(file.IsFile('record/daily-plans.json')){
      const profiles=JSON.parse(file.readTextSync('record/daily-plans.json')).profiles;
      if(Object.entries(profiles).some(([other,p])=>other!==uid && (p.config.routeCooldownAccount===scriptSettings.routeCooldownAccount ||
        scriptSettings.planKey && p.config.planKey===scriptSettings.planKey)))throw Error('配置属于其他账号，请核对绑定码和路线 CD 账户');
      const bound=profiles[uid]?.config;
      if(bound?.planKey && bound.planKey===scriptSettings.planKey && Number(bound.planRev)>Number(scriptSettings.planRev)
        && (bound.planJson!==scriptSettings.planJson || bound.dailyFallback!==scriptSettings.dailyFallback))
        throw Error('共享目标已更新，请打开配置同步，防止执行旧目标');
    }
    daily={uid,stage:'joint'};
  }
  if(scriptSettings.ganlinV4&&!daily)daily={uid:await readAccountId(),stage:'joint'};
  const executionEnabled = true;
  failureNotificationState.settings = scriptSettings;
  failureNotificationState.enabled = shouldSendRunNotifications(scriptSettings);
  checkRuntimeCapabilities(scriptSettings);
  failureNotificationState.targets = [scriptSettings.selectedCharacter, scriptSettings.selectedWeapon]
    .filter((name) => name && !/^不选择/.test(name));
  log.info('[模式] 已确认配置，进入实际执行模式');

  failureNotificationState.stage = '读取培养目标';
  let materials = JSON.parse(file.readTextSync('data/materials.json'));
  const recipes = JSON.parse(file.readTextSync('data/crafting-recipes.json'));
  const sourceCandidates = JSON.parse(file.readTextSync('data/source-candidates.json'));
  const rulebook = readRulebook(JSON.parse(file.readTextSync('data/rulebook.json')));
  const observedPath = daily ? 'record/prefarm-observed-' + daily.uid + '.json' : 'record/prefarm-observed.json';
  let observedCharacters = null;
  const bossCatalog = JSON.parse(file.readTextSync('data/bettergi-boss-catalog.json'));
  const bettergiVersion = typeof getVersion === 'undefined' ? '' : String(getVersion());
  const overlay = JSON.parse(file.readTextSync('data/character-overlay.json'));
  const unsupported = applyCharacterOverlay(overlay, rulebook, materials, sourceCandidates, bossCatalog, bettergiVersion, isDanicaCommunityBoss('嵌合海盘兽', bettergiVersion));
  let history = [];
  try {
    history = JSON.parse(file.readTextSync('record/history.json'));
    if (!Array.isArray(history)) history = [];
  } catch (error) {
    if (isCancellationError(error)) throw error;
    // 首次运行没有历史文件属于正常情况。
  }
  const allHistory = history;
  if (daily) history = history.filter(record => !record.dailyUid || record.dailyUid === daily.uid);
  validateBossOverrideNames(scriptSettings, bossCatalog, materials);
  let targetData;
  let profileRecord = null;
  const guideRecord = null;
  if(goals){
    joint=await readJoint({goals,service:characterDevelopmentTask,rulebook,materials,overlay,
      recovery:{restoreMainUi:()=>genshin.ReturnMainUi(),wait:sleep}});
    targetData={targets:joint.targets,inventory:{}};
    profileRecord=joint;
    failureNotificationState.targets=joint.targetSummary;
    await file.writeText('record/latest-profile.json',JSON.stringify(joint,null,2),false);
    if(scriptSettings.targetInputMode==='自动档案仅预览'){
      for(const line of joint.targetSummary)log.info('[联合预览] {line}',line);
      return;
    }
  } else if (scriptSettings.targetInputMode === '材料库存目标') {
    const aliases = augmentManualCatalog(materials, recipes, sourceCandidates, JSON.parse(file.readTextSync('data/legacy-monster-families.json')), JSON.parse(file.readTextSync('data/route-cooldown-rules.json')));
    if(scriptSettings.ganlinV4&&scriptSettings.ganlinSeparateResin===true)augmentLeylineMaterials(materials);
    const manual = parseMaterialInventoryTargets(scriptSettings.materialInventoryTargets, materials, recipes, sourceCandidates, aliases);
    targetData = { targets: manual.targets, inventory: {} };
    profileRecord = { mode: '材料库存目标', cultivationMode: '按指定库存刷取', previewOnly: false, profile: null,
      targets: manual.targets, targetOutcomes: manual.targetOutcomes, targetSummary: manual.summary };
    failureNotificationState.targets = manual.summary;
    log.info('[材料库存目标] 已跳过角色档案读取；直接按目标库存执行');
    for (const line of manual.summary) log.info('[材料库存目标] {summary}', line);
    await file.writeText('record/latest-profile.json', JSON.stringify(profileRecord, null, 2), false);
  } else if (isAutomaticProfileMode(scriptSettings)) {
    try {
      const selected = scriptSettings.selectedCharacter;
      if (scriptSettings.autoWeaponMode !== '仅培养指定武器' && !rulebook.characters[selected]) {
        if (unsupported[selected]) throw Error('暂不支持该角色：' + unsupported[selected]);
        if (overlay.nonFarmable[selected]) throw Error('奇偶通过千星奇域进度突破，无常规材料刷取任务');
      }
      const request = prepareAutomaticProfileRequest(scriptSettings, rulebook);
      const character = rulebook.characters[request.characterName];
      const supplied = readSupplementalProgress(scriptSettings.overlayProgress, request, character);
      if (supplied) request.requiresProfile = false;
      const service = typeof characterDevelopmentTask === 'undefined' ? null : characterDevelopmentTask;
      let profile = supplied;
      let profileError = null;
      let initialProgress = false;
      if (request.requiresProfile) {
        observedCharacters = loadObservedCharacters(observedPath);
        try {
          const restoreProfileUi = typeof genshin !== 'undefined' && typeof genshin.returnMainUi === 'function'
            ? () => genshin.returnMainUi()
            : typeof genshin !== 'undefined' && typeof genshin.ReturnMainUi === 'function' ? () => genshin.ReturnMainUi() : null;
          profile = await readCharacterProfile(service, request, new Date(), {
            restoreMainUi: restoreProfileUi, wait: typeof sleep === 'function' ? sleep : null,
          });
        } catch (error) {
          if (isCancellationError(error)) throw error;
          if (character?.traveler) throw error;
          if (character?.localAddition) log.warn('[补充角色] 档案不可用，请检查本体头像库，或明确补录当前进度');
          const missingAvatar = character?.localAddition && ['安娜丝塔夏','达妮卡'].includes(request.characterName)
            && /^v?0\.68\.0(?:\.0)?$/.test(bettergiVersion);
          if (!missingAvatar && scriptSettings.allowUnowned === true && observedCharacters[request.characterName] !== true
            && isUnownedProfileError(error, request.characterName)) {
            initialProgress = true;
            log.warn('[预刷] 角色“{name}”档案未确认，按 1/20、天赋 1/1/1 计算；以后每次仍会尝试读取真实档案', request.characterName);
          } else {
            if (request.cultivationMode !== '培养角色和指定武器') throw error;
            profileError = error;
            log.warn('[自动档案] 角色档案读取失败；本次仍继续处理独立的指定武器目标：{message}', error?.message ?? String(error));
          }
        }
      }
      selectTravelerTalents(overlay, character, profile?.elementType, materials);
      if (profile && observedCharacters && observedCharacters[profile.characterName] !== true) {
        observedCharacters[profile.characterName] = true;
        await persistObservedCharacters(observedPath, observedCharacters);
      }
      const generated = buildAutomaticProfileTargets(profile, scriptSettings, rulebook, request, profileError, initialProgress);
      if (supplied) generated.summary.push('当前进度来自手动补录，升级后请同步更新或清空');
      if (character?.traveler) generated.summary.push('旅行者当前元素 ' + profile.elementType);
      failureNotificationState.targets = generated.summary;
      const failedOutcomes = generated.targetOutcomes.filter((outcome) => outcome.status === 'failed');
      if (generated.targets.length === 0 && failedOutcomes.length > 0) {
        throw new Error(`没有可继续处理的培养目标：${failedOutcomes.map((outcome) => outcome.message).join('；')}`);
      }
      targetData = { targets: generated.targets, inventory: {} };
      profileRecord = {
        mode: scriptSettings.targetInputMode,
        cultivationMode: request.cultivationMode,
        previewOnly: request.previewOnly,
        profile,
        ...(initialProgress ? { progressSource: 'initial-prefarm' } : {}),
        targets: generated.targets,
        targetOutcomes: generated.targetOutcomes,
        targetSummary: generated.summary,
        ignoredWeaponReason: generated.ignoredWeaponReason,
      };
      await file.writeText('record/latest-profile.json', JSON.stringify(profileRecord, null, 2), false);
      if (supplied) {
        log.info('[补充角色] 使用手动补录进度：{profile}', JSON.stringify(profile.raw));
      } else if (profile) {
        log.info('[自动档案] 已识别角色“{name}”；原始规范化结果：{profile}', profile.characterName, JSON.stringify(profile.raw));
      } else if (!request.requiresProfile) {
        log.info('[自动档案] 当前为仅培养指定武器，不读取角色档案');
      }
      for (const line of generated.summary) log.info('[自动档案] {summary}', line);
      for (const outcome of failedOutcomes) {
        log.warn('[自动档案] {kind}目标未能生成，但不影响其他有效目标：{message}', outcome.kind, outcome.message);
      }
      log.info('[自动档案] 已保存识别记录：record/latest-profile.json');
      if (request.previewOnly) {
        log.info('[自动档案] 仅预览模式已完成；未读取背包、未执行刷取任务、未发送通知');
        return;
      }
    } catch (error) {
      const code = /未提供 characterDevelopmentTask\.GetCharacter/.test(error?.message ?? '')
        ? 'capability_missing'
        : 'profile_invalid';
      log.error('[自动档案] {message}', error?.message ?? String(error));
      throw withExecutionContext(error, { code, stage: 'profile' });
    }
  } else {
    throw new Error('请选择当前的自动档案培养方式，武器可使用手动指定');
  }
  let targetSummary = profileRecord?.targetSummary ?? buildTargetSummary(targetData.targets ?? []);
  let targetOutcomes = profileRecord?.targetOutcomes ?? [];
  failureNotificationState.stage = '校验培养材料';
  failureNotificationState.targets = targetSummary;
  const calculation = validateCalculationTargets(targetData.targets ?? [], rulebook);
  if (calculation.failures.length > 0) {
    targetData = { ...targetData, targets: calculation.targets };
    targetOutcomes = targetOutcomes.filter((outcome) => outcome.status !== 'pending'
      || !calculation.failures.some((failure) => failure.kind === outcome.kind && failure.name === outcome.name));
    targetOutcomes.push(...calculation.failures);
    targetSummary = targetSummary.map((line) => calculation.failures.some((failure) =>
      line.startsWith(`${failure.kind === 'weapon' ? '武器' : '角色'} ${failure.name}：`)
      || line.startsWith(`指定武器 ${failure.name}：`)) ? line.replace(/：.*$/, '：材料计算失败') : line);
    if (profileRecord) {
      Object.assign(profileRecord, { targets: calculation.targets, targetOutcomes, targetSummary });
      await file.writeText('record/latest-profile.json', JSON.stringify(profileRecord, null, 2), false);
    }
    for (const failure of calculation.failures) {
      log.warn('[目标] “{name}”材料计算失败，跳过该目标并继续其他有效目标：{message}', failure.name, failure.message);
    }
    if (calculation.targets.length === 0) {
      throw new Error(`没有可继续处理的培养目标：${calculation.failures.map((item) => `${item.name}：${item.message}`).join('；')}`);
    }
  }
  const routeOverrides = JSON.parse(file.readTextSync('data/route-overrides.json'));
  const today = resolvePlanningWeekday({
    automatic: scriptSettings.useServerWeekday !== false,
    manualWeekday: scriptSettings.weekday,
    nowMs: Date.now(),
    serverOffsetMs: ServerTime.GetServerTimeZoneOffset(),
  });
  materials = applyBossCompatibility(materials, bossCatalog, bettergiVersion);
  log.info('[初始化] 目标数量：{count}；计划日：{day}（{source}）', (targetData.targets ?? []).length, today,
    scriptSettings.useServerWeekday !== false ? '服务器时间 04:00 刷新规则' : '手动指定');
  for (const target of targetData.targets ?? []) {
    log.info('[目标] {kind}：{name}', target.kind, target.name);
  }
  const resolvedTargetState = classifyResolvedTargetState({
    targets: targetData.targets,
    profileRecord,
    guideRecord,
    targetOutcomes,
  });
  const { allSatisfied: allTargetsSatisfied, suppressExecution } = resolvedTargetState;
  if (allTargetsSatisfied) {
    log.info('[目标] 所选培养目标均已达到，不执行培养任务；主动启用的角色圣遗物填充仍可执行');
  } else if (resolvedTargetState.incomplete) {
    log.warn('[目标] 没有可安全执行的培养目标，且部分目标解析失败；本次不读取背包、不检查路线且不执行兜底任务');
  }

  let inventory = targetData.inventory ?? {};
  let inventoryBeforeIssueNames = [];
  let inventoryChecks=[];
  let inventoryBeforeNotFoundNames = [];
  let historicalInventoryConflicts = [];
  const runWarnings = targetOutcomes.filter((outcome) => outcome.status === 'failed')
    .map((outcome) => createExecutionOutcome({
      taskId: `target:${outcome.kind}:${outcome.name}:${outcome.component}`, taskType: 'target', targetName: outcome.name,
      status: 'skipped', code: 'target_invalid', stage: 'profile', severity: 'warning',
      message: outcome.message,
    }));
  let plan = createPlan({
    levelFirst: scriptSettings.resinPolicyV2.mode !== 'custom',
    targets: targetData.targets ?? [],
    inventory,
    materials,
    recipes,
    rulebook,
    today,
  });
  attachTargetContext(plan, profileRecord, targetSummary, guideRecord, targetOutcomes);

  if (!suppressExecution) {
    failureNotificationState.stage = '执行前读取背包';
    const initialInventoryScan = await scanInventoryMaterials(plan, inventory, materials, '执行前', scriptSettings.nativeInventoryOnly);
    inventory = initialInventoryScan.inventory;
    if(joint)inventoryChecks=initialInventoryScan.checks??[];
    if(joint)for(const id of plan.crafting.scanMaterialIds){
      const m=materials[id];
      if(initialInventoryScan.issueNames.includes(m?.name) || initialInventoryScan.notFoundNames.includes(m?.name))inventory[id]=null;
    }
    if (scriptSettings.targetInputMode === '材料库存目标') {
      const unresolvedNames = new Set([...initialInventoryScan.notFoundNames, ...initialInventoryScan.issueNames]);
      for (const [id, item] of Object.entries(materials)) {
        if ((item.legacySupplemental || item.localAddition) && unresolvedNames.has(item.name) && !(inventory[id] > 0)) {
          inventory[id] = null;
          if (!initialInventoryScan.issueNames.includes(item.name)) initialInventoryScan.issueNames.push(item.name);
          log.warn('[材料库存目标] 旧材料库名称“{name}”未被可靠确认；保留未知，不按0盲刷', item.name);
        }
      }
    }
    inventoryBeforeNotFoundNames = initialInventoryScan.notFoundNames;
    inventoryBeforeIssueNames = [...new Set([
      ...initialInventoryScan.issueNames,
      ...initialInventoryScan.notFoundNames,
    ])];
    historicalInventoryConflicts = findHistoricalInventoryConflicts(
      history,
      initialInventoryScan.notFoundNames.filter(name => !initialInventoryScan.issueNames.includes(name)),
      materials,
      targetSummary,
    );
    if (!joint && historicalInventoryConflicts.length > 0) {
      for (const conflict of historicalInventoryConflicts) {
        const message = `执行前未找到“${conflict.name}”，历史最近确认库存为 ${conflict.lastCount}；本次按 0 继续刷取，可能重复获取`;
        log.warn('[背包] {message}', message);
        runWarnings.push(createExecutionOutcome({
          taskId: `inventory:history-conflict:${conflict.materialId}`,
          taskType: 'inventory',
          targetName: conflict.name,
          status: 'unconfirmed', code: 'inventory_history_conflict', stage: 'inventory', severity: 'warning',
          message,
          evidence: { ...conflict, assumedCount: 0, continuedExecution: true },
        }));
      }
    }
    if (initialInventoryScan.issueNames.length > 0) {
      runWarnings.push(createExecutionOutcome({
        taskId: 'inventory:before', taskType: 'inventory', targetName: '执行前背包读取',
        status: 'unconfirmed', code: 'inventory_scan_failed', stage: 'inventory', severity: 'warning',
        message: `执行前未能确认部分材料：${initialInventoryScan.issueNames.join('、')}`,
        evidence: { phase: 'before', issueNames: initialInventoryScan.issueNames },
      }));
    }

    plan = createPlan({
      levelFirst: scriptSettings.resinPolicyV2.mode !== 'custom',
      targets: targetData.targets ?? [],
      inventory,
      materials,
      recipes,
      rulebook,
      today,
    });
    attachTargetContext(plan, profileRecord, targetSummary, guideRecord, targetOutcomes);
    plan.inventoryUncertainties = historicalInventoryConflicts;
  } else if (!suppressExecution) {
    log.info('[背包] 已关闭自动读取，库存仅使用目标文件中的 inventory 字段');
  }

  const inspectSettings=scriptSettings.ganlinV4?requested:scriptSettings;
  plan.domainOpenings = [];
  if (suppressExecution) {
    plan.routes = { matched: [], missing: [] };
  } else if (scriptSettings.discoverRoutes !== false) {
    try {
      plan.routes = discoverAutoPathingRoutes({
        shortages: routeScopeItems(plan,sourceCandidates,inspectSettings).displayShortages,
        sourceCandidates,
        routeOverrides,
        pathing: {
          readPaths: (path) => Array.from(pathingScript.ReadPathSync(path)),
          isFolder: (path) => pathingScript.IsFolder(path),
          isFile: (path) => pathingScript.IsFile(path),
        },
      });
      for (const item of plan.routes.matched) {
        log.info('[路线] 已匹配 {type}“{name}”：{count} 条；{source}', item.type, item.name, item.paths.length, item.source);
      }
      for (const item of plan.routes.missing) {
        log.warn('[路线] 未匹配 {type}“{name}”：{reason}', item.type, item.name, item.reason);
      }
      applyMatchedRouteSupport(plan, plan.routes);
    } catch (error) {
      if (isCancellationError(error)) throw error;
      plan.routes = { matched: [], missing: [], error: error.message ?? String(error) };
      log.error('[路线] 自动检查已订阅路线失败：{error}', plan.routes.error);
    }
  } else {
    log.info('[路线] 已关闭已订阅路线检查');
  }
  const summarize=()=>jointSummary({joint,goals,rulebook,inventory,materials,recipes,plan,
    table:JSON.parse(file.readTextSync('settings/weekly.json')),
    date:serverDate(Date.now(),Number(ServerTime.GetServerTimeZoneOffset()))});
  const beforeJoint=joint?summarize():null;
  if(joint)plan.inventoryChecks=inventoryChecks;
  const routesCheck=((joint || scriptSettings.planKey || scriptSettings.ganlinV4) && scriptSettings.discoverRoutes!==false)?inspectRoutes({plan:routeScopeItems(plan,sourceCandidates,inspectSettings),materials,sources:sourceCandidates,
    settings:scriptSettings,offset:Number(ServerTime.GetServerTimeZoneOffset()),file,inventory}):null;
  if(routesCheck)for(const r of routesCheck.items)log.info('[路线预检] {item}',JSON.stringify(r));
  if(routesCheck&&!suppressExecution){
    routesCheck.scope=routeScope(rawSettings);
    routesCheck.time=new Date().toISOString();
    if(!joint&&/^[a-f0-9]{16,32}$/.test(scriptSettings.planKey)&&!routesCheck.items.some(x=>x.status==='路线读取失败')){
      await file.writeText('settings/routes-'+scriptSettings.planKey+'.json',JSON.stringify(routesCheck),false);
    }
  }
  const blockedRoutesV4=blockRoutes(inspectSettings,routesCheck);
  if(blockedRoutesV4){
    log.warn('[路线预检] 当前目标存在未核实或缺失路线，停止执行。请重开设置查看缺口并核对订阅。');
    scriptSettings.resinEnabled=false;scriptSettings.routeExecutionEnabled=false;
  }
  if(beforeJoint)for(const w of beforeJoint.weekly.groups)log.info('[周本·手动] {item}',JSON.stringify(w));
  const domainResinPolicy = buildDomainResinPolicy(scriptSettings);
  let resinPolicyV2 = scriptSettings.resinPolicyV2;
  let roleArtifactFill = null;
  if (scriptSettings.roleArtifactFillEnabled === true) {
    // 主动选用角色填充时，不静默回退到旧的手动秘境；旧配置仍保留在用户设置中。
    scriptSettings.artifactDomainEnabled = false;
    if (shouldReadRoleArtifactFallback(plan, scriptSettings, resolvedTargetState)) {
      failureNotificationState.stage = '读取角色圣遗物填充推荐';
      try {
        const prepared = await prepareRoleArtifactEntry({ ...scriptSettings, roleArtifactRunMode: '按树脂规则' });
        Object.assign(scriptSettings, { artifactDomainEnabled: true, artifactTestSingleRun: false,
          artifactDomainName: prepared.task.domainName });
        plan.todayQueue.push(prepared.task);
        roleArtifactFill = { status: 'ready', recommendation: prepared.recommendation,
          domainName: prepared.task.domainName };
        log.info('[圣遗物填充] {character}：{set} → {domain}；本次没有可执行培养树脂任务',
          prepared.recommendation.characterName, prepared.recommendation.setName, prepared.task.domainName);
      } catch (error) {
        // 读不清但已安全返回时只跳过填充；取消或退场状态未知则不继续操作游戏。
        if (isCancellationError(error) || error.code === 'cleanup_failed') throw error;
        const reason = error.message ?? String(error);
        roleArtifactFill = { status: 'skipped', characterName: scriptSettings.selectedCharacter, reason };
        runWarnings.push(createExecutionOutcome({ taskType: 'artifactDomain', targetName: '角色圣遗物填充',
          status: 'skipped', code: 'artifact_recommendation_unavailable', stage: 'preflight', severity: 'warning',
          message: `已跳过角色圣遗物填充：${reason}` }));
        log.warn('[圣遗物填充] 已跳过，培养与路线不受影响：{reason}', reason);
      }
    } else {
      roleArtifactFill = { status: 'deferred', reason: resolvedTargetState.incomplete
        ? '培养目标未可靠解析，不执行兜底任务' : '已有可执行培养树脂任务，材料优先' };
    }
    resinPolicyV2 = compileResinPolicyV2(scriptSettings);
    scriptSettings.resinPolicyV2 = resinPolicyV2;
  } else if (!suppressExecution) {
    appendArtifactFallbackTask(plan, scriptSettings, resinPolicyV2);
  }
  let compiledQueue;
  try {
    compiledQueue = daily || scriptSettings.resinEnabled===false ? { entries: [], omitted: [] } : compileResinExecutionQueue({
      plan,
      settings: scriptSettings,
      policy: resinPolicyV2,
      domainResinPolicy,
    });
  } catch (error) {
    throw withExecutionContext(error, { code: 'config_invalid', stage: 'preflight' });
  }
  if(scriptSettings.trainingDomains===false)compiledQueue.entries=compiledQueue.entries.filter(e=>e.task.executionType!=='domain');
  plan.executionQueue = compiledQueue.entries.map(buildResinQueueRecord);
  plan.executionQueueOmitted = compiledQueue.omitted;
  const executionWarnings = collectExecutionWarningOutcomes(
    daily?.stage === 'gather' ? { ...plan, todayQueue: [] } : plan, scriptSettings);
  runWarnings.push(...executionWarnings);
  for (const warning of executionWarnings) {
    log.warn('[执行前检查] {warning}', warning.message);
  }
  const resinPolicyPreview = formatResinPolicyPreview(resinPolicyV2);
  plan.weeklyStrategy = buildWeeklyStrategy(plan.weeklyPlan, today);
  const discoveredRoutes = plan.routes;
  log.info('[树脂] 默认授权模板（每项实际配置见执行队列）：指定使用={specified}；顺序={priority}；原粹/浓缩/须臾/脆弱上限={original}/{condensed}/{transient}/{fragile}',
    domainResinPolicy.specifyResinUse,
    domainResinPolicy.priority.join('、') || '无',
    domainResinPolicy.originalResinUseCount,
    domainResinPolicy.condensedResinUseCount,
    domainResinPolicy.transientResinUseCount,
    domainResinPolicy.fragileResinUseCount);
  if (daily) log.info('[长期计划] 仅执行当前入口，树脂按当次读数和培养缺口分配，采集顺序由配置组决定');
  else log.info('[树脂规则 V2] 模式={mode}；任务顺序={order}；允许树脂={resins}；路线时机={routeTiming}',
    resinPolicyPreview.mode, resinPolicyPreview.order, resinPolicyPreview.resinTypes, resinPolicyPreview.routeTiming);
  for (const [index, entry] of compiledQueue.entries.entries()) {
    const target = entry.task.bossName ?? entry.task.domainName ?? entry.task.materialName;
    log.info('[执行队列] {index}. {type}“{target}”：{limit}',
      index + 1, entry.category, target, formatResinExecutionLimit(entry));
  }
  for (const omitted of compiledQueue.omitted) {
    const target = omitted.task.bossName ?? omitted.task.domainName ?? omitted.task.materialName;
    log.warn('[执行队列] 暂缓同类任务“{target}”：{reason}', target, omitted.reason);
  }
  plan.domainResinPolicy = domainResinPolicy;
  plan.resinPolicyV2 = resinPolicyV2;
  const inventoryBeforeExecution = { ...inventory };
  const trackedMaterialIds = [...plan.crafting.scanMaterialIds];

  {
    failureNotificationState.stage = '执行刷取任务';
    const partySwitchState = { initialized: false };
    let execution = createRunExecution({
      status: 'skipped',
      code: allTargetsSatisfied ? 'targets_satisfied'
        : resolvedTargetState.incomplete ? 'target_resolution_incomplete' : 'no_candidate',
      stage: 'preflight',
      message: allTargetsSatisfied ? '培养目标已全部完成'
        : resolvedTargetState.incomplete ? '没有可安全执行的培养目标，且部分目标解析失败'
          : daily?.stage === 'gather'
            ? (plan.displayShortages.some(item => ['localSpecialty', 'monster'].includes(sourceCandidates[item.materialId]?.type)
                || /^(100|101)/.test(String(item.materialId)))
              ? '本次采集未执行路线：请查看当前缺口、路线启用、订阅及冷却状态'
              : '当前未发现特产或怪物材料缺口，无需采集')
            : '今日没有已启用的树脂任务',
    });
    if(beforeJoint?.unknown)execution=createRunExecution({status:'unconfirmed',code:'inventory_unconfirmed',stage:'inventory',
      message:'存在未确认库存，仅保留分角色盘点。共享折算和优先级无法完整核对，本轮暂停树脂与路线。'});
    let routeRecords = [];
    const routeBatchContext = { smartUid, requirements: plan.requirements, initialInventory: { ...inventory }, history, initialIssueNames: inventoryBeforeIssueNames, bettergiVersion };
    if(blockedRoutesV4)execution=createRunExecution({status:'skipped',stage:'preflight',code:'route_check',message:'缺失或未知路线，重开设置复核'});
    else if (scriptSettings.inventoryPreviewOnly)execution=createRunExecution({status:'skipped',stage:'preflight',code:'plan_only',message:'仅盘点生成计划，未执行任务'});
    if (!suppressExecution && !beforeJoint?.unknown && resinPolicyV2.routeTiming === 'beforeResin' && scriptSettings.routeExecutionEnabled === true) {
      routeRecords = await executeRoutesSafely(discoveredRoutes, scriptSettings, materials, recipes, partySwitchState, routeBatchContext);
      if (routeRecords.some(isUnsafeRouteFailure)) {
        execution = createRunExecution({
          status: 'failed', code: 'route_prerequisite_failed', stage: 'task',
          message: '树脂任务前的路线执行失败，已停止后续自动任务',
        });
      }
    }
    if (scriptSettings.resinEnabled!==false && (daily?.stage === 'resin'||daily?.stage==='joint') && !resolvedTargetState.incomplete && execution.status!=='failed' && !beforeJoint?.unknown) {
      const fallback = fallbackTask(scriptSettings, today, materials,
        JSON.parse(file.readTextSync('data/bettergi-artifact-domain-catalog.json')), bettergiVersion);
      if (!fallback && scriptSettings.dailyFallback !== '保留树脂') {
        log.warn('[长期计划] 当前版本或开放日不支持所选备用项目，保留剩余树脂');
      }
      execution = await runDailyResin({
        plan, settings: scriptSettings, recipes, domainPolicy: domainResinPolicy,
        entries: compiledQueue.entries, fallback, log,
        ledger:(joint||scriptSettings.ganlinV4)?(scriptSettings.ganlinSeparateResin===true?separateDailyLedger:dailyLedger)(file,daily.uid,Number(ServerTime.GetServerTimeZoneOffset()),Date.now(),goals?.budget??Number(scriptSettings.ganlinBudget??200),beforeJoint?.weekly.reserve??0):null,
        read: () => readMapResin({
          home: () => typeof genshin.returnMainUi === 'function' ? genshin.returnMainUi() : genshin.ReturnMainUi(),
          press: keyPress, wait: sleep, capture: captureGameRegion,
          Rect: OpenCvSharp.OpenCvSharp.Rect, ocr: RecognitionObject.OcrThis, log,
        }),
        readCondensed:()=>readExistingCondensed(daily.uid),
        readFragile:()=>readExistingFragile(daily.uid),
        readResource:name=>readLeyLineResource(name,daily.uid),
         refillBoss:original=>refillBossFragile(daily.uid,original),
        prepare: prepareDomainParam,
        execute: async (entry,param) => {if(await readAccountId()!==daily.uid)throw Error('已切换账号，预算保留待查');return executeResinQueue([entry], scriptSettings, partySwitchState,param)},
      });
      plan.executionQueue = compiledQueue.entries.map(buildResinQueueRecord);
    } else if (!daily && execution.status !== 'failed' && (!suppressExecution || compiledQueue.entries.length > 0)) {
      execution = await executeResinQueue(compiledQueue.entries, scriptSettings, partySwitchState);
    }
    execution.warnings = [...runWarnings, ...(execution.warnings ?? [])];
    plan.execution = execution;
    if (!suppressExecution && !beforeJoint?.unknown && resinPolicyV2.routeTiming === 'afterResin'
      && canContinueRoutesAfterResin(execution)
      && scriptSettings.routeExecutionEnabled === true) {
      routeRecords = await executeRoutesSafely(discoveredRoutes, scriptSettings, materials, recipes, partySwitchState, routeBatchContext);
    } else if (!suppressExecution && resinPolicyV2.routeTiming === 'afterResin'
      && scriptSettings.routeExecutionEnabled === true && !canContinueRoutesAfterResin(execution)) {
      const reason = '前序任务未安全恢复或异常无法可靠分类，后续路线未执行';
      execution.warnings.push(createExecutionOutcome({
        taskId: 'routes:blocked', taskType: 'route', targetName: '后续路线',
        status: 'skipped', code: 'routes_blocked', stage: 'cleanup', severity: 'warning', message: reason,
      }));
      log.warn('[路线执行] {reason}', reason);
    }
    execution.routes = routeRecords;
    // 批次读数作为下降保护下限，收益仍只对比执行前快照。
    inventory = routeBatchContext.latestInventory ?? inventory;
    const canReuseBatch = resinPolicyV2.routeTiming === 'afterResin' || compiledQueue.entries.length === 0;
    const freshIds = canReuseBatch ? routeBatchContext.freshIds : null;
    if (freshIds?.size) log.info('[背包] 复用末批已确认的 {count} 项库存', freshIds.size);
    execution.inventoryBeforeNotFoundNames = inventoryBeforeNotFoundNames;

    const hasExecutionAttempt = execution.status !== 'skipped'
      || (execution.tasks?.length ?? 0) > 0
      || (execution.routes ?? []).some(route => (route.attemptedPaths?.length ?? 0) > 0 || route.status !== 'skipped');
    const safeToReadInventory = canContinueRoutesAfterResin(execution);
    if (hasExecutionAttempt && safeToReadInventory && trackedMaterialIds.length > 0) {
      const finalInventoryScan = await scanInventoryItemIds(
        collectAttemptedMaterialIds(execution, materials, recipes, trackedMaterialIds).filter(id => !freshIds?.has(String(id))),
        inventory,
        materials,
        '全部任务结束后',
        { preserveDecreases: true, notFoundAsUnknown: true, nativeInventoryOnly: scriptSettings.nativeInventoryOnly },
      );
      inventory = applyRunRewardEvidence(execution, {
        inventoryBefore: inventoryBeforeExecution,
        inventoryAfter: finalInventoryScan.inventory,
        trackedMaterialIds,
        materials,
        recipes,
        inventoryBeforeIssueNames,
        inventoryAfterIssueNames: finalInventoryScan.issueNames,
        inventoryAfterDecreasedNames: finalInventoryScan.decreasedNames,
      });
      execution.inventoryAfterNotFoundNames = finalInventoryScan.notFoundNames;
      if (finalInventoryScan.issueNames.length > 0) {
        execution.warnings.push(createExecutionOutcome({
          taskId: 'inventory:after', taskType: 'inventory', targetName: '结束背包复核',
          status: 'unconfirmed', code: 'inventory_scan_failed', stage: 'inventory', severity: 'warning',
          message: `结束库存未确认：${finalInventoryScan.issueNames.join('、')}`,
          evidence: { phase: 'after', issueNames: finalInventoryScan.issueNames },
          endedAt: new Date().toISOString(),
        }));
      }
      const taskFallbackNames = Object.entries(execution.gainSources)
        .filter(([, source]) => source === 'task-recognition')
        .map(([name]) => name);
      if (execution.rewardDiscrepancies.length > 0) {
        for (const item of execution.rewardDiscrepancies) {
          log.warn('[奖励] “{name}”的背包差值为 {inventory}，任务奖励识别为 {task}；按规则采用背包差值',
            item.name, item.inventoryGain, item.taskGain);
        }
      }
      if (execution.routes?.length > 0) {
        execution.routes = applyFinalRouteInventoryGains(
          execution.routes,
          inventoryBeforeExecution,
          inventory,
          {
            unreliableMaterialIds: trackedMaterialIds.filter((materialId) => {
              const name = materials[materialId]?.name ?? String(materialId);
              return inventoryBeforeIssueNames.includes(name) || finalInventoryScan.issueNames.includes(name);
            }),
          },
        );
        for (const route of execution.routes.filter((item) => item.status === 'unconfirmed')) {
          log.warn('[路线执行] “{name}”：{reason}', route.name, route.reason);
        }
      }
      if (taskFallbackNames.length > 0) {
        log.info('[执行] 部分材料的背包差值不可信，已使用 BetterGI 任务奖励确认收益：{rewards}',
          JSON.stringify(Object.fromEntries(taskFallbackNames.map((name) => [name, execution.trackedRewards[name]]))));
      } else if (execution.appliedGains) {
        log.info('[执行] 已按整次运行的背包前后差值确认目标材料收益：{rewards}', JSON.stringify(execution.trackedRewards));
      } else if (hasOnlyArtifactTasks(execution) && !(execution.routes?.length > 0)) {
        log.info('[执行] 圣遗物填充不按目标培养材料的背包差值统计收益');
      } else if (execution.inventoryRecognitionFailed) {
        log.warn('[执行] 本次刷取相关材料的前后数量无法确认：{names}；不将未知数量当作零收益',
          execution.inventoryUnrecognizedNames.join('、'));
      } else if (execution.routes?.length > 0) {
        log.warn('[执行] 全部任务结束后未确认获得目标材料');
      } else {
        log.warn('[执行] 任务未确认获得目标材料；具体失败或跳过原因请查看单项结果');
      }
      for (const notice of formatInventoryGainIssues(execution)) {
        log.warn('[收益识别] {notice}', notice);
      }
    } else if (hasExecutionAttempt && !safeToReadInventory) {
      // 不安全时禁止继续操作游戏；原生任务已返回的奖励仍可离线计入。
      const fallbackInventory = applyRunRewardEvidence(execution, {
        materials, recipes, trackedMaterialIds, inventoryBefore: inventoryBeforeExecution, inventoryAfter: inventory,
        inventoryBeforeIssueNames,
        inventoryAfterIssueNames: trackedMaterialIds.map((id) => materials[id]?.name ?? id),
      });
      inventory = fallbackInventory;
      execution.inventoryChecked = false;
      execution.warnings.push(createExecutionOutcome({
        taskId: 'inventory:blocked', taskType: 'inventory', targetName: '结束背包复核',
        status: 'skipped', code: 'inventory_read_blocked', stage: 'cleanup', severity: 'warning',
        message: '前序任务未安全恢复，未打开背包；仅保留已有任务奖励证据',
      }));
    }

    if (hasExecutionAttempt) {
      materials = applyBossCompatibility(materials, bossCatalog, bettergiVersion,
        execution.tasks.filter((task) => task.taskType === 'boss' && task.code === 'native_unsupported')
          .map((task) => task.targetName));
      plan = createPlan({
        levelFirst: scriptSettings.resinPolicyV2.mode !== 'custom',
        targets: targetData.targets ?? [],
        inventory,
        materials,
        recipes,
        rulebook,
        today,
      });
      attachTargetContext(plan, profileRecord, targetSummary, guideRecord, targetOutcomes);
      plan.routes = discoveredRoutes;
      applyMatchedRouteSupport(plan, discoveredRoutes);
      plan.weeklyStrategy = buildWeeklyStrategy(plan.weeklyPlan, today);
      plan.domainResinPolicy = domainResinPolicy;
      plan.resinPolicyV2 = resinPolicyV2;
      plan.executionQueue = compiledQueue.entries.map(buildResinQueueRecord);
      plan.executionQueueOmitted = compiledQueue.omitted;
      plan.execution = execution;
    }
  }

  if (roleArtifactFill?.status === 'ready') {
    const outcome = plan.execution?.tasks?.find(task => task.taskType === 'artifactDomain'
      && task.targetName === roleArtifactFill.domainName);
    roleArtifactFill.status = outcome?.status ?? 'skipped';
    roleArtifactFill.reason = outcome?.message ?? '前序任务未完成，填充未执行';
  }
  if (roleArtifactFill) plan.roleArtifactFill = roleArtifactFill;
  for (const item of plan.displayShortages) {
    const material = materials[item.materialId];
    if (material?.localAddition && material.status === 'manual') log.info('[补充材料] {name}：{source}', material.name, material.reason);
  }
  log.info('[计算] 已生成 {count} 项实际刷取缺口', plan.displayShortages.length);
  for (const craft of plan.crafting.craftPlan) {
    const name = materials[craft.materialId]?.name ?? craft.materialId;
    const inputs = craft.inputs.map((input) => `${materials[input.id]?.name ?? input.id} ×${input.count * craft.craftCount}`).join('、');
    log.info('[合成计划] {name} ×{count}（预计消耗：{inputs}，仅计算）', name, craft.craftCount, inputs);
  }
  for (const item of plan.displayShortages) {
    const name = item.material?.name ?? item.materialId;
    const owned = item.owned ?? '未确认';
    const shortage = item.shortage ?? '不计算';
    log.info('[材料] {name} | 实际需刷={required} | 当前库存={owned} | 缺口={shortage} | 状态={status} | 原因={reason}',
      name, item.required, owned, shortage, item.status, item.reason ?? '无');
  }
  for (const task of plan.todayQueue) {
    const name = task.materials?.length
      ? task.materials.map((item) => `${item.materialName}×${item.shortage}`).join('、')
      : task.executionType === 'artifactDomain'
        ? `${task.domainName}（圣遗物填充）`
        : materials[task.materialId]?.name ?? task.materialName ?? task.materialId;
    const domainName = task.domainName ?? task.bossName ?? materials[task.materialId]?.domainName;
    log.info('[候选任务] {name} | 类型={type} | 目标={target} | 缺口={shortage} | 状态={status}',
      name, task.executionType, domainName ?? '未配置', task.shortage, task.status);
  }
  log.info('[调度] 今日可执行队列：{queue}', JSON.stringify(plan.todayQueue));
  for (const day of plan.weeklyStrategy) {
    log.info('[周循环] {day}：{tasks}', day.label, day.tasks.map((task) => task.domainName ?? task.materialName).join('、'));
  }
  log.info('[调度] 人工待办：{manual}', JSON.stringify(plan.manualItems));
  const estimateHistory = plan.execution?.routes?.length > 0
    ? [...history, {
      timestamp: new Date().toISOString(),
      execution: plan.execution,
      inventoryBefore: inventoryBeforeExecution,
      inventoryAfter: inventory,
    }]
    : history;
  const estimate = buildCompletionEstimate({ plan, history: estimateHistory, materials, recipes, today,
    dailyResinBudget: scriptSettings.estimateDailyResin,
    routeExecutionEnabled: scriptSettings.routeExecutionEnabled === true,
    gatheringRouteExecutionEnabled: scriptSettings.gatheringRouteExecutionEnabled,
    monsterRouteExecutionEnabled: scriptSettings.monsterRouteExecutionEnabled });
  plan.estimate = estimate;
  log.info('[预估] {message}', Number.isFinite(estimate.days)
    ? `约 ${estimate.days} 天；${estimate.reason}`
    : `暂无法估算；${estimate.reason}`);
  if(joint){
    const ledgerPath='record/joint-budget-'+daily.uid+'.json';
    const ledger=file.IsFile(ledgerPath)?JSON.parse(file.readTextSync(ledgerPath)):null;
    const report={...summarize(),scope:routeScope(rawSettings),ledger:ledger?.date===serverDate(Date.now(),Number(ServerTime.GetServerTimeZoneOffset()))?ledger:null,time:new Date().toISOString(),stage:daily.stage,
      rev:Number(scriptSettings.planRev||0),routes:routesCheck,inventoryChecks,code:plan.execution?.code,
      reason:plan.execution?.message||plan.execution?.code,
      budget:goals.budget??200,queue:plan.executionQueue};
    plan.inventoryChecks=inventoryChecks;
    plan.inventoryUnknown=report.unknown;
    const reportPath='record/joint-progress-'+daily.uid+'.json';
    if(!report.routes && file.IsFile(reportPath)){
      const last=JSON.parse(file.readTextSync(reportPath));
      if(last.rev===report.rev)report.routes=last.routes;
    }
    if(routesCheck)routesCheck.time=report.time;
    await file.writeText(reportPath,JSON.stringify(report),false);
    if(scriptSettings.planKey){
      const {queue,...publicReport}=report;
      await file.writeText('settings/progress-'+scriptSettings.planKey+'.json',JSON.stringify(publicReport),false);
    }
  }
  await file.writeText('record/latest-plan.json', JSON.stringify(plan, null, 2), false);
  const runRecord = buildRunRecord({
    executionEnabled,
    plan,
    inventoryBefore: inventoryBeforeExecution,
    inventoryAfter: inventory,
    execution: plan.execution,
    domainResinPolicy,
    resinPolicyV2,
  });
  if (daily) runRecord.dailyUid = daily.uid;
  const updatedHistory = appendRunHistory(allHistory, runRecord);
  await file.writeText('record/history.json', JSON.stringify(updatedHistory, null, 2), false);
  log.info('[记录] 已保存本次运行记录；历史保留 {count} 条', updatedHistory.length);
  const routeCount = plan.execution?.routes?.length ?? 0;
  const resinTaskCount = plan.execution?.tasks?.length ?? 0;
  const finalResult = !executionEnabled
    ? '本次未执行培养或刷取任务'
    : plan.execution?.status === 'failed'
      ? `本次执行失败：${plan.execution.reason}`
      : resinTaskCount > 0 && routeCount > 0
        ? `本次已调用 ${resinTaskCount} 个树脂任务并执行 ${routeCount} 组路线任务`
        : resinTaskCount > 0
          ? `本次已调用 ${resinTaskCount} 个树脂任务；实际领奖结果以执行证据为准`
          : routeCount > 0
            ? `本次已执行 ${routeCount} 组路线任务`
            : `本次未执行：${plan.execution?.reason || '没有可执行任务'}`;
  log.info('[完成] 已保存计划记录：record/latest-plan.json；{result}', finalResult);
  if (failureNotificationState.enabled) {
    failureNotificationState.stage = '发送运行摘要';
    await sendNotificationSafely(() => buildRunSummary(plan, materials, {
      executionEnabled,
      execution: plan.execution,
      estimateDays: estimate.days,
      estimateReason: estimate.reason,
      estimateDetails: estimate.details,
      recipes,
    }), '运行摘要');
  }
  return plan.execution;
}

/** 独立刷取入口：先确认推荐与执行配置，再复用现有原生秘境执行链路。 */
async function runRoleArtifactFarming(settings) {
  assertExecutionConfirmed(settings);
  failureNotificationState.settings = settings;
  failureNotificationState.enabled = settings.sendRunSummary === true;
  failureNotificationState.stage = '角色圣遗物配置校验';
  failureNotificationState.targets = [settings.selectedCharacter].filter(Boolean);
  checkRuntimeCapabilities(settings, true);
  const { recommendation, task, compiled, scriptSettings } = await prepareRoleArtifactEntry(settings);
  const startedAt = new Date().toISOString();
  const runId = `${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
  const reportPath = `record/artifact-runs/${runId}.json`;
  const record = { schemaVersion: 1, startedAt, runPurpose: '仅刷角色圣遗物',
    recommendation, task, reportPath, execution: null, targetVerified: true,
    recommendationVerified: recommendation.source === '提升指南第一项推荐',
    resinPolicy: compiled.entries[0].config.resinPolicy, maxClaims: compiled.entries[0].maxClaims,
    maxResin: compiled.entries[0].maxResin, resinBudget: compiled.entries[0].resinBudget };
  file.CreateDirectory('record/artifact-runs');
  await file.writeText(reportPath, JSON.stringify(record, null, 2), false);
  log.info('[角色圣遗物] 角色：{character}；套装：{set}；秘境：{domain}；来源：{source}',
    recommendation.characterName, recommendation.setName, task.domainName, recommendation.source);
  log.info('[角色圣遗物] {limit}', formatResinExecutionLimit(compiled.entries[0]));
  failureNotificationState.stage = '执行角色圣遗物秘境';
  record.execution = await executeResinQueue(compiled.entries, scriptSettings, { initialized: false });
  record.endedAt = new Date().toISOString();
  await file.writeText(reportPath, JSON.stringify(record, null, 2), false);
  await file.writeText('record/latest-artifact-run.json', JSON.stringify(record, null, 2), false);
  if ((record.execution.tasks ?? []).some(outcome => outcome.code === 'cancelled')) {
    throw Object.assign(new Error('角色圣遗物刷取已取消'), { code: 'cancelled' });
  }
  log.info('[角色圣遗物] 本次结束：{status}；记录：{path}', record.execution.status, reportPath);
  if (failureNotificationState.enabled) {
    await sendNotificationSafely(() => buildRoleArtifactSummary(record), '圣遗物结束摘要');
  }
}

/** ClearScript宿主类型不保证typeof为function，仅检查类型和实际方法是否存在。 */
function checkRuntimeCapabilities(scriptSettings, artifactOnly = false) {
  const required = {};
  const preview = isAutomaticProfileMode(scriptSettings) && scriptSettings.targetInputMode === '自动档案仅预览';
  if (!artifactOnly && !preview) {
    required.CountInventoryItemParam = typeof CountInventoryItemParam !== 'undefined';
    required['ItemIconRecognitionMode.Item'] = typeof ItemIconRecognitionMode !== 'undefined' && ItemIconRecognitionMode.Item != null;
    required.GridScreenName = typeof GridScreenName !== 'undefined';
    required['dispatcher.RunCountInventoryItemTask'] = typeof dispatcher !== 'undefined' && typeof dispatcher.RunCountInventoryItemTask === 'function';
  }
  if (artifactOnly || !preview && (scriptSettings.domainExecutionEnabled !== false || scriptSettings.artifactDomainEnabled === true || scriptSettings.roleArtifactFillEnabled === true)) {
    required.AutoDomainParam = typeof AutoDomainParam !== 'undefined';
    required['dispatcher.RunAutoDomainTask'] = typeof dispatcher !== 'undefined' && typeof dispatcher.RunAutoDomainTask === 'function';
  }
  if (!artifactOnly && !preview && scriptSettings.bossExecutionEnabled === true) {
    required.AutoBossParam = typeof AutoBossParam !== 'undefined';
    required['dispatcher.RunAutoBossTask'] = typeof dispatcher !== 'undefined' && typeof dispatcher.RunAutoBossTask === 'function';
  }
  if (!artifactOnly && !preview && scriptSettings.discoverRoutes !== false) {
    for (const method of ['ReadPathSync', 'IsFolder', 'IsFile']) {
      required[`pathingScript.${method}`] = typeof pathingScript !== 'undefined' && typeof pathingScript[method] === 'function';
    }
  }
  assertRuntimeCapabilities({ version: typeof getVersion === 'undefined' ? '' : getVersion(), required });
}

/** 独立用途和正常培养共用推荐校验及参数编译，不复用任何旧缓存。 */
async function prepareRoleArtifactEntry(rawSettings) {
  const scriptSettings = normalizeRoleArtifactSettings(rawSettings);
  const identities = JSON.parse(file.readTextSync('guide-reader/data/guide-identities.json'));
  extendGuideIdentities(identities, JSON.parse(file.readTextSync('data/character-overlay.json')));
  if (!Object.hasOwn(identities.characters, scriptSettings.selectedCharacter)) {
    throw new Error('请从角色下拉列表选择有效角色');
  }
  const catalog = JSON.parse(file.readTextSync('data/artifact-set-domains.json'));
  const nativeCatalog = JSON.parse(file.readTextSync('data/bettergi-artifact-domain-catalog.json'));
  const policy = compileResinPolicyV2(scriptSettings);
  const domainResinPolicy = buildDomainResinPolicy(scriptSettings);
  // 使用临时任务只编译队伍/树脂，尚不操作游戏；推荐未知时不能调用任务。
  compileResinExecutionQueue({ plan: { todayQueue: [{ executionType: 'artifactDomain',
    domainName: '待匹配', status: 'supported' }] }, settings: scriptSettings, policy, domainResinPolicy });
  let recommendation;
  if (scriptSettings.roleArtifactSource === '手动指定套装') {
    recommendation = { characterName: scriptSettings.selectedCharacter, setName: scriptSettings.roleArtifactSet,
      source: '手动指定套装', pieces: 4 };
  } else {
    let report;
    try {
      report = await readTrainingGuideArtifactSample(scriptSettings.selectedCharacter, identities);
    } catch (error) {
      if (isCancellationError(error)) throw error;
      throw withExecutionContext(error, { code: 'cleanup_failed', stage: 'cleanup' });
    }
    if (report.cleanup?.status !== 'succeeded') {
      throw withExecutionContext(new Error(report.error?.message ?? '推荐读取未能确认安全返回'),
        { code: 'cleanup_failed', stage: 'cleanup' });
    }
    recommendation = resolveArtifactGuideRecommendation(report, scriptSettings.selectedCharacter, catalog);
  }
  const task = buildRoleArtifactTask(recommendation, catalog, nativeCatalog);
  const compiled = compileResinExecutionQueue({ plan: { todayQueue: [task] },
    settings: scriptSettings, policy, domainResinPolicy });
  if (compiled.entries.length !== 1) throw new Error('角色圣遗物任务未进入执行队列，已停止');
  return { recommendation, task, compiled, scriptSettings };
}

/** 通知失败不能中断培养流程。 */
async function sendNotificationSafely(buildMessage, label) {
  if (!failureNotificationState.enabled) return;
  try {
    const messages = buildNotificationMessages(buildMessage(), {
      label: label === '运行摘要' ? '结束摘要' : label,
    });
    if (messages.length > 1) log.info('[通知] 完整{label}超出单条限制，将分为 {count} 封发送', label, messages.length);
    await sendNotificationPages(messages, {
      send: (message) => notification.Send(message),
      wait: (milliseconds) => sleep(milliseconds),
    });
    log.info('[通知] 已请求 BetterGI 发送{label}，共 {count} 封', label, messages.length);
  } catch (error) {
    log.error('[通知] 发送{label}失败，已继续原流程：{error}', label, error?.message ?? String(error));
  }
}

/** 失败通知自身不能覆盖原始异常。 */
async function sendFailureSummarySafely(error) {
  const scriptSettings = failureNotificationState.settings;
  if (!failureNotificationState.enabled || scriptSettings?.sendRunSummary !== true) return;
  await sendNotificationSafely(() => buildFailureRunSummary({
    stage: failureNotificationState.stage,
    targets: failureNotificationState.targets.length > 0 ? failureNotificationState.targets
      : [],
    reason: error?.message ?? String(error),
  }), '失败摘要');
}

function loadObservedCharacters(path) {
  if (!file.IsFile(path)) return {};
  let observed;
  try {
    observed = JSON.parse(file.readTextSync(path));
  } catch {
    throw new Error('预培养实读记录损坏，拒绝回退到初始进度');
  }
  if (!observed || typeof observed !== 'object' || Array.isArray(observed)) {
    throw new Error('预培养实读记录损坏，拒绝回退到初始进度');
  }
  for (const [name, value] of Object.entries(observed)) {
    if (!name.trim() || ['__proto__', 'constructor', 'prototype'].includes(name) || value !== true) {
      throw new Error('预培养实读记录损坏，拒绝回退到初始进度');
    }
  }
  return observed;
}

async function persistObservedCharacters(path, observedCharacters) {
  const text = JSON.stringify(observedCharacters);
  try {
    await file.writeText(path, text, false);
    if (file.readTextSync(path) !== text) throw new Error('写入后校验不一致');
  } catch (error) {
    throw new Error(`无法保存预培养实读记录，已停止执行：${error?.message ?? String(error)}`);
  }
}

function attachTargetContext(plan, profile, targetSummary, guide = null, targetOutcomes = null) {
  plan.profile = profile;
  plan.targetSummary = targetSummary;
  plan.targetOutcomes = targetOutcomes ?? profile?.targetOutcomes ?? [];
  if (guide) plan.guide = guide;
}


// SetCombatStrategyPath 返回解析路径，不提供存在性证明。只依赖宿主公开的方法。
function prepareDomainParam(entry){
  const {task,config}=entry;
  if(task.executionType==='leyLine'&&config.resinPolicy?.strictNativeBudget){
    if(typeof AutoLeyLineOutcropParam==='undefined'||typeof dispatcher.RunAutoLeyLineOutcropTask!=='function')throw Error('当前 BGI 不支持限量地脉花');
    const ley=new AutoLeyLineOutcropParam(),donor=new AutoDomainParam(0);
    if(typeof donor.ResolveResinUsage!=='function'||typeof ley.ResolveResinUsage!=='function'){
      if(hasLeylineAssets())return {legacyLeyLine:true};
      throw Error('地脉花兼容资源未安装，安全跳过');
    }
    return configureStrictLeyLineResin(ley,donor,config.resinPolicy);
  }
  if(!['domain','artifactDomain'].includes(task.executionType))return null;
  const native=new AutoDomainParam(task.executionType==='domain'&&config.testSingleRun?1:0);
  const name=config.strategyName;
  if(!name){log.warn('[策略预检] {message}',autoHint);return native}
  try{
    const problem=strategyIssue(name);
    if(problem)throw Error(problem);
    const resolved=native.SetCombatStrategyPath(name);
    if(typeof resolved!=='string'||!resolved.trim())throw Error('策略路径为空');
    native.CombatStrategyPath=resolved;
    if(name==='根据队伍自动选择'||/^auto:/i.test(name))log.warn('[策略预检] 使用按队伍自动匹配，实际能否匹配需由 BGI 确认');
    else log.info('[策略预检] 已解析显式策略，尚未验证文件存在或队伍兼容性');
    return native;
  }catch(error){
    if(isCancellationError(error))throw error;
    throw withExecutionContext(Error('显式战斗策略无法解析，本项未切队或进入秘境。'+strategyHint),
      {code:'strategy_invalid',stage:'preflight',evidence:{strategyMode:'explicit'}});
  }
}

function domainFailure(error,task,config,startedAt){
  const original=String(error?.message??error);
  const cancelled=isCancellationError(error);
  const unsupported=!cancelled&&isUnsupportedNativeTask(error,task);
  const unmatched=/未匹配到任何战斗脚本/.test(original);
  const missing=/战斗策略不存在|未找到战斗策略/.test(original);
  if(!cancelled&&!unsupported&&(unmatched||missing)){
    const mode=config.strategyName?'已指定策略':'沿用 BGI 默认设置';
    const why=unmatched?'未匹配到任何战斗脚本':'所选战斗策略不存在';
    return withExecutionContext(Error(why+'（'+mode+'）。'+strategyHint+' 本轮未确认领奖，请勿直接重试。'),
      {code:unmatched?'strategy_unmatched':'strategy_missing',stage:'task',startedAt,
       evidence:{task,strategyMode:config.strategyName?'explicit':'host_default',rewardConfirmed:false}});
  }
  return withExecutionContext(error,{code:cancelled?'cancelled':unsupported?'native_unsupported':'external_task_error',
    stage:'task',evidence:{task},startedAt});
}

async function executeResinQueue(entries, settings, partySwitchState, prepared=null) {
  if (entries.length === 0) {
    const reason = '今日没有已启用的树脂任务';
    log.info('[执行] {reason}，本次不执行', reason);
    return createRunExecution({
      status: 'skipped', code: 'no_candidate', stage: 'preflight',
      message: reason,
    });
  }
  const executions = await runBoundedResinQueue(entries, async (entry, index) => {
    const target = entry.task.bossName ?? entry.task.domainName ?? entry.task.materialName;
    log.info('[执行队列] 开始第 {index}/{total} 项：{target}', index + 1, entries.length, target);
    let execution;
    try {
      if (entry.task.executionType === 'leyLine') {
        execution = await executeDailyLeyLine(entry, settings, prepared,partySwitchState);
      } else if (entry.task.executionType === 'boss') {
        execution = await executeBossTask(entry, partySwitchState);
      } else if (entry.task.executionType === 'artifactDomain') {
        execution = await executeArtifactDomainTask(entry, partySwitchState, prepared??prepareDomainParam(entry));
      } else {
        execution = await executeDomainTask(entry, partySwitchState, prepared??prepareDomainParam(entry));
      }
    } catch (error) {
      const failure = classifyExecutionError(error);
      execution = createRunExecution({ task: entry.task, ...failure });
      if (execution.code === 'native_unsupported') {
        log.warn('[执行队列] BetterGI 暂不支持“{target}”，本轮跳过并尝试其他候选：{error}', target, execution.reason);
      } else {
        log.error('[执行队列] “{target}”未完成：{error}', target, execution.reason);
      }
    }
    const stopReason = entry.maxClaims == null && execution.status === 'completed'
      ? '该任务使用“全部”预算，已把剩余可用树脂交给当前任务'
      : execution.status === 'failed' || execution.status === 'unconfirmed' || execution.code === 'no_resin'
        ? `结果为 ${execution.status}/${execution.code}`
        : '';
    if (stopReason) {
      log.warn('[执行队列] “{target}”后停止后续树脂任务：{reason}', target, stopReason);
    }
    return execution;
  });
  const combined = combineRunExecutions(executions);
  if (combined.status === 'failed' || !canContinueRoutesAfterResin(combined)) {
    const attempted = new Set(combined.tasks.map((task) => `${task.taskType}:${task.targetName}:${task.evidence?.sundaySelectedValue ?? ''}`));
    const blocked = [...new Set(entries.flatMap((entry) => [entry, ...(entry.unsupportedFallbacks ?? [])])
      .filter((entry) => !attempted.has(`${entry.task.executionType}:${entry.task.bossName ?? entry.task.domainName}:${entry.task.sundaySelectedValue ?? ''}`))
      .map((entry) => entry.task.bossName ?? entry.task.domainName))];
    if (blocked.length > 0) combined.warnings.push(createExecutionOutcome({
      taskId: 'resin:blocked', taskType: 'task', targetName: '后续树脂任务',
      status: 'skipped', code: 'resin_queue_stopped', stage: 'task', severity: 'warning',
      message: `因前序任务结果停止，未执行：${blocked.join('、')}`,
    }));
  }
  return combined;
}

async function executeDailyLeyLine(entry, scriptSettings, prepared=null,partySwitchState={initialized:false}) {
  if(prepared?.legacyLeyLine){
    const team=scriptSettings.domainTeamName?.trim()||current;
    if(!await switchTaskParty(team,'地脉花',partySwitchState))return createRunExecution({task:entry.task,status:'skipped',code:'legacy_no_claim',message:'地脉花队伍未确认，未领取'});
    const result=await runLegacyLeyLine(entry,scriptSettings,prepared.authorization);
    return createRunExecution({task:entry.task,status:result.attempted?'unconfirmed':'skipped',code:result.attempted?'reward_unconfirmed':'legacy_no_claim',stage:result.attempted?'reward':'task',message:result.attempted?'地脉花已提交唯一授权领奖，待库存核对':'地脉花未确认：'+result.reason,evidence:{legacyLeyLine:true,attempted:result.attempted,claimChoice:result.choice,reason:result.reason,...(['fight_unconfirmed','blossom_unconfirmed'].includes(result.reason)?{cleanup:{status:'failed',reason:'战斗状态未确认，禁止继续其它路线'}}:{})}});
  }
  if (typeof AutoLeyLineOutcropParam === 'undefined' || typeof dispatcher.RunAutoLeyLineOutcropTask !== 'function') {
    throw new Error('当前 BGI 未提供原生地脉花接口');
  }
  const param = prepared??(entry.config.resinPolicy?.strictNativeBudget?prepareDomainParam(entry):new AutoLeyLineOutcropParam());
  param.LeyLineOutcropType = entry.task.leyLineKind??entry.task.materialName;
  if(scriptSettings.ganlinLeyLineCountry)param.Country=scriptSettings.ganlinLeyLineCountry;
  if(!entry.config.resinPolicy?.strictNativeBudget){
  param.Count = entry.maxClaims;
  param.IsResinExhaustionMode = false;
  param.IsGoToSynthesizer = false;
  param.UseTransientResin = false;
  param.UseFragileResin = false;
  }
  if (scriptSettings.domainTeamName?.trim()&&scriptSettings.domainTeamName!==current) param.Team = scriptSettings.domainTeamName.trim();
  await dispatcher.RunAutoLeyLineOutcropTask(param);
  return createRunExecution({ task: entry.task, status: 'unconfirmed', code: 'reward_unconfirmed',
    stage: 'reward', message: '原生地脉花调用已返回，未确认领奖',
    evidence: { maxClaims: entry.maxClaims, resinBudget: entry.resinBudget } });
}

function disableGuideFallback(param) {
  if (typeof param.TrainingGuideFallbackDomainName !== 'undefined') param.TrainingGuideFallbackDomainName = '';
  if (typeof param.TrainingGuideCalculateRunsEnabled !== 'undefined') param.TrainingGuideCalculateRunsEnabled = false;
  if (param.TargetItems && typeof param.TargetItems.Clear === 'function') param.TargetItems.Clear();
}

async function executeDomainTask(entry, partySwitchState,param) {
  const { task, config } = entry;
  const startedAt = new Date().toISOString();
  log.info('[执行] 准备刷取秘境“{domain}”，材料目标：{materials}', config.domainName,
    config.trackedMaterials.map((item) => `${item.materialName}×${item.shortage}`).join('、'));

  if (config.testSingleRun) {
    log.info('[执行] 培养秘境单次测试已开启：仅使用一次原粹树脂领奖，不使用浓缩、须臾或脆弱树脂');
  } else {
    log.info('[执行] 不合成树脂，按已配置顺序领取奖励：{priority}', config.resinPolicy.priority.join(' → '));
  }

  const switched = await switchTaskParty(config.partyName, '秘境', partySwitchState);
  if (!switched) {
    throw withExecutionContext(new Error(`切换秘境队伍失败：${config.partyName}`), {
      code: 'party_switch_failed', stage: 'party', retryable: true, evidence: { task },
      startedAt,
    });
  }

  param.DomainName = config.domainName;
  if(config.partyName!==current)param.PartyName = config.partyName;
  if (config.sundaySelectedValue) param.SundaySelectedValue = config.sundaySelectedValue;
  applyDomainResinPolicyToParam(param, config.resinPolicy);
  param.AutoArtifactSalvage = false;
  if (config.testSingleRun) param.DomainRoundNum = 1;
  if (entry.daily || config.testSingleRun) disableGuideFallback(param);
  param.RewardRecognitionEnabled = true;
  const nativeResinVerified=verifyStrictDomainResin(param,config.resinPolicy,entry.maxClaims);

  let rawRewards;
  try {
    rawRewards = await dispatcher.RunAutoDomainTask(param);
  } catch (error) {
    throw domainFailure(error,task,config,startedAt);
  }
  const taskRecognizedRewards = normalizeRewardMap(rawRewards);
  logTaskRecognizedRewards('执行', taskRecognizedRewards);
  log.info('[执行] 秘境“{domain}”任务调用结束；已启用 BetterGI 奖励识别，最终收益仍以全部任务结束后的背包复核为准', config.domainName);
  const rewardConfirmed = Object.keys(taskRecognizedRewards).length > 0;
  return createRunExecution({
    task,
    status: rewardConfirmed ? 'completed' : 'unconfirmed',
    code: rewardConfirmed ? 'task_completed' : 'reward_unconfirmed',
    stage: rewardConfirmed ? 'task' : 'reward',
    severity: rewardConfirmed ? 'info' : 'warning',
    message: rewardConfirmed
      ? `培养秘境“${config.domainName}”任务调用结束`
      : `培养秘境“${config.domainName}”未返回奖励识别结果`,
    rewards: taskRecognizedRewards,
    taskRecognizedRewards,
    evidence: { nativeResinVerified, taskRecognizedRewards, maxClaims: entry.maxClaims, maxResin: entry.maxResin,
      resinBudget: entry.resinBudget, category: entry.category },
    startedAt,
    endedAt: new Date().toISOString(),
  });
}

async function executeArtifactDomainTask(entry, partySwitchState,param) {
  const { task, config } = entry;
  const startedAt = new Date().toISOString();
  log.info('[圣遗物] 准备刷取“{domain}”，用途：{purpose}', config.domainName,
    task.roleArtifact ? '所选角色圣遗物' : '培养树脂任务后的填充');
  const switched = await switchTaskParty(config.partyName, '圣遗物秘境', partySwitchState);
  if (!switched) {
    throw withExecutionContext(new Error(`切换圣遗物秘境队伍失败：${config.partyName}`), {
      code: 'party_switch_failed', stage: 'party', retryable: true, evidence: { task },
      startedAt,
    });
  }
  param.DomainName = config.domainName;
  if(config.partyName!==current)param.PartyName = config.partyName;
  applyDomainResinPolicyToParam(param, config.resinPolicy);
  if (entry.daily) disableGuideFallback(param);
  param.AutoArtifactSalvage = config.autoArtifactSalvage;
  param.MaxArtifactStar = config.maxArtifactStar;
  param.RewardRecognitionEnabled = true;
  const nativeResinVerified=verifyStrictDomainResin(param,config.resinPolicy,entry.maxClaims);
  let rawRewards;
  try {
    rawRewards = await dispatcher.RunAutoDomainTask(param);
  } catch (error) {
    throw domainFailure(error,task,config,startedAt);
  }
  const taskRecognizedRewards = normalizeRewardMap(rawRewards);
  logTaskRecognizedRewards('圣遗物', taskRecognizedRewards);
  log.info('[圣遗物] 任务调用结束；已启用 BetterGI 奖励识别，圣遗物收益不纳入培养材料计数');
  const rewardConfirmed = Object.keys(taskRecognizedRewards).length > 0;
  return createRunExecution({
    task,
    status: rewardConfirmed ? 'completed' : 'unconfirmed',
    code: rewardConfirmed ? 'task_completed_untracked' : 'reward_unconfirmed',
    stage: rewardConfirmed ? 'task' : 'reward',
    severity: rewardConfirmed ? 'info' : 'warning',
    message: rewardConfirmed
      ? `圣遗物秘境“${config.domainName}”任务调用结束`
      : `圣遗物秘境“${config.domainName}”未返回奖励识别结果`,
    rewards: taskRecognizedRewards, taskRecognizedRewards,
    evidence: { nativeResinVerified, taskRecognizedRewards, maxClaims: entry.maxClaims, maxResin: entry.maxResin,
      resinBudget: entry.resinBudget, category: entry.category },
    startedAt, endedAt: new Date().toISOString(),
  });
}

async function executeBossTask(entry, partySwitchState) {
  const { task, config } = entry;
  const startedAt = new Date().toISOString();
  log.info('[Boss] 准备刷取“{boss}”，材料目标：{materials}', config.bossName,
    config.trackedMaterials.map((item) => `${item.materialName}×${item.shortage}`).join('、'));
  log.info('[Boss] 按世界等级9的突破材料保底计算需 {needed} 次，本次最多领奖 {limit} 次；仍由 BetterGI 判断树脂是否可用',
    config.shortageRunCount, config.runCount);
  const switched = await switchTaskParty(config.partyName, 'Boss', partySwitchState);
  if (!switched) {
    throw withExecutionContext(new Error(`切换 Boss 队伍失败：${config.partyName}`), {
      code: 'party_switch_failed', stage: 'party', retryable: true, evidence: { task },
      startedAt,
    });
  }
  const param = new AutoBossParam();
  param.BossName = config.bossName;
  if(config.partyName!==current)param.TeamName = config.partyName;
  if (config.strategyName) param.StrategyName = config.strategyName;
  param.SpecifyRunCount = config.specifyRunCount;
  param.RunCount = config.runCount;
  param.UseTransientResin = false;
  param.UseFragileResin = false;
  param.ReviveRetryCount = config.reviveRetryCount;
  param.ReturnToStatueAfterEachRound = false;
  param.RewardRecognitionEnabled = true;
  param.TargetItems?.Clear();
  const cleanupWarnings = [];
  const cleanup = {};
  let rawRewards;
  let communityResult = null;
  try {
    rawRewards = await runBossTaskWithSafeExit({
      runTask: async () => {
        try {
          if (isDanicaCommunityBoss(config.bossName, getVersion())) {
            log.info('[Boss] 达妮卡备用：调用社区 AutoBoss 原版路线、战斗和领奖');
            communityResult = await runDanicaCommunityBoss(config);
            log.info('[Boss] 社区领奖确认次数：{count}，材料数量等待背包复核', communityResult.claimed);
            return {};
          }
          return await dispatcher.RunAutoBossTask(param);
        } catch (error) {
          if (isUnsupportedNativeTask(error, task)) {
            throw withExecutionContext(error, { code: 'native_unsupported', stage: 'task', evidence: { task }, startedAt });
          }
          throw error;
        }
      },
      teleportToStatue: () => genshin.TpToStatueOfTheSeven(),
      logger: log,
      cleanupState: cleanup,
      onCleanupFailure: (error) => cleanupWarnings.push(createExecutionOutcome({
        taskId: task.materialId, taskType: 'boss', targetName: config.bossName,
        status: 'unconfirmed', code: 'cleanup_failed', stage: 'cleanup', severity: 'warning',
        message: error?.message ?? String(error), evidence: { task }, endedAt: new Date().toISOString(),
      })),
    });
  } catch (error) {
    throw classifyBossTaskError(error, task, cleanup, startedAt);
  }
  const taskRecognizedRewards = normalizeRewardMap(rawRewards);
  logTaskRecognizedRewards('Boss', taskRecognizedRewards);
  if (communityResult) log.info('[Boss] 社区领奖界面完成确认，实际材料仍由背包复核；不猜测掉落数量');
  else log.info('[Boss] 任务调用结束；已启用 BetterGI 奖励识别，最终收益仍以全部任务结束后的背包复核为准');
  const rewardConfirmed = Object.keys(taskRecognizedRewards).length > 0 || (communityResult?.claimed ?? 0) > 0;
  return createRunExecution({
    task,
    status: rewardConfirmed ? 'completed' : 'unconfirmed',
    code: communityResult?.insufficientResin ? 'no_resin' : rewardConfirmed ? 'task_completed' : 'reward_unconfirmed',
    stage: rewardConfirmed ? 'task' : 'reward',
    severity: rewardConfirmed ? 'info' : 'warning',
    message: rewardConfirmed
      ? `世界 Boss“${config.bossName}”任务调用结束`
      : `世界 Boss“${config.bossName}”未返回奖励识别结果`,
    rewards: taskRecognizedRewards, taskRecognizedRewards, warnings: cleanupWarnings,
    evidence: { taskRecognizedRewards, maxClaims: entry.maxClaims, maxResin: entry.maxResin,
      resinBudget: entry.resinBudget, category: entry.category, cleanup, communityResult },
    startedAt, endedAt: new Date().toISOString(),
  });
}

async function executeRoutesSafely(routes, settings, materials, recipes, partySwitchState, batchContext) {
  try {
    const routeExecution = await executeMatchedRoutes(routes, settings, materials, recipes, partySwitchState, batchContext);
    batchContext.latestInventory = routeExecution.inventory;
    batchContext.freshIds = routeExecution.freshIds;
    return routeExecution.records;
  } catch (error) {
    if (isCancellationError(error)) throw error;
    const failure = classifyExecutionError(error, { code: 'external_task_error', stage: 'task' });
    const reason = failure.message;
    if (failure.stage === 'preflight' && failure.code === 'config_invalid') {
      log.warn('[路线配置] 尚未执行路线，不影响其他任务和结束背包复核：{reason}', reason);
    } else {
      log.error('[路线执行] 初始化或收尾失败，已停止路线并继续保存报告：{reason}', reason);
    }
    return [{
      ...createExecutionOutcome({
        taskId: 'route:initialization', taskType: 'route', targetName: '路线任务', ...failure,
      }),
      name: '路线任务', type: 'route', reason, paths: [], materials: [], gained: {},
    }];
  }
}

function hasOnlyArtifactTasks(execution) {
  const tasks = execution?.tasks ?? [];
  return tasks.length > 0 && tasks.every((task) => task.taskType === 'artifactDomain');
}

async function executeMatchedRoutes(routes, scriptSettings, materials, recipes, partySwitchState, batchContext = {}) {
  const routePlan = buildRouteExecutionPlan(routes, scriptSettings, recipes);
  const cooldownEnabled = routePlan.length > 0 && scriptSettings.routeCooldownEnabled !== false;
  const cooldown = createRouteCooldownTracker({
    enabled: cooldownEnabled,
    ruleData: cooldownEnabled ? JSON.parse(file.readTextSync('data/route-cooldown-rules.json')) : null,
    account: scriptSettings.routeCooldownAccount,
    serverOffsetMs: cooldownEnabled ? ServerTime.GetServerTimeZoneOffset() : 0,
    exists: (path) => file.IsFile(path),
    read: (path) => file.readTextSync(path),
    write: (path, text) => file.writeText(path, text, false),
    warn: (message) => log.warn('[路线CD] {message}', message),
  });
  if (routePlan.length > 0) {
    // 调度器原生 Pathing 项目会在执行前自动挂载拾取触发器；
    // JS 调用 pathingScript 时需要显式补齐，否则路线能行走但不会可靠拾取材料。
    dispatcher.AddTrigger(new RealtimeTimer('AutoPick'));
    log.info('[路线执行] 已启用 BetterGI 原生自动拾取');
  }
  let currentParty = '';
  const batchEnabled = scriptSettings.routeBatchEnabled !== false;
  let batchInventory = { ...(batchContext.initialInventory ?? {}) };
  const freshIds = new Set();
  const unreliableNames = new Set(batchContext.initialIssueNames ?? []);
  const unreliableIds = new Set(Object.entries(materials).filter(([id, item]) => unreliableNames.has(item.name)).map(([id]) => id));
  const records = [];
  const unavailablePartyReasons = new Map();
  for (const [routeIndex, route] of routePlan.entries()) {
    if (unavailablePartyReasons.has(route.partyName)) {
      const reason = unavailablePartyReasons.get(route.partyName);
      log.warn('[路线执行] 跳过“{name}”：队伍“{party}”本次已确认不可用', route.name, route.partyName);
      records.push(buildSkippedRouteRecord(route, materials, reason));
      continue;
    }
    const readyPaths = [];
    const cooldownSkippedPaths = [];
    for (const path of route.paths) {
      const decision = cooldown.decision(route, path);
      if (decision.ready) readyPaths.push(path);
      else {
        cooldownSkippedPaths.push({ path, nextRefreshAt: decision.nextRefreshAt });
        log.info('[路线CD] 跳过尚未刷新：{path}；预计刷新 {time}', path, new Date(decision.nextRefreshAt).toLocaleString());
      }
    }
    if (!readyPaths.length) {
      records.push({ ...buildSkippedRouteRecord(route, materials, '本组路线均未刷新，保留材料缺口'), cooldownSkippedPaths });
      continue;
    }
    const smart=scriptSettings.smartGather===true&&route.type==='localSpecialty';
    const objective = (batchEnabled||smart) ? deriveRouteObjective(route, batchContext.requirements, recipes) : null;
    let status = evaluateRouteObjective(objective, batchInventory, recipes, materials, [...unreliableIds]);
    if(smart&&!status.trusted){records.push(buildSkippedRouteRecord(route,materials,'库存未确认，不自动配队'));continue}
    if (objective && status.complete) {
      records.push({ ...buildSkippedRouteRecord(route, materials, '材料库存已达目标（含三档折算）'), cooldownSkippedPaths });
      continue;
    }
    const startedAt = new Date().toISOString();
    const routeRecord = { name: route.name, type: route.type, materials: [], paths: [], attemptedPaths: [], nativeUnconfirmedPaths: [], gained: {}, startedAt,
      cooldownSkippedPaths, batchObjectiveKey: objective?.key ?? null, batchScans: [], stoppedAtTarget: false };
    const samples = objective ? getHistoricalYields(batchContext.history, objective, recipes) : [];
    let batchStartInventory = { ...batchInventory };
    let batchStartTrusted = status.trusted;
    let batchCount = 0;
    let batch = objective ? estimateRouteBatch({ missingUnits: status.missingUnits, samples, maxBatch: scriptSettings.routeBatchMax, remaining: readyPaths.length }) : { count: Infinity };
    if (objective) log.info('[批次计划] {name} 缺口低阶等价={missing}；预计还需 {estimated} 条；本批复查间隔 {count} 条', route.name,
      status.missingUnits ?? '未知', batch.estimatedRoutes ?? '待学习', batch.count);
    try {
      if(smart){
        const uid=await readAccountId();
        if(!/^[1-9]\d{8,9}$/.test(uid))throw Error('账号未确认，停止采集');
        batchContext.smartUid??=uid;
        if(batchContext.smartUid!==uid)throw Error('采集账号发生变化');
      }
      if (currentParty !== route.partyName) {
        const switched = await switchTaskParty(route.partyName, route.type === 'localSpecialty' ? '采集' : '怪物材料', partySwitchState);
        if (!switched) {
          const reason = `切换路线队伍失败：${route.partyName}`;
          unavailablePartyReasons.set(route.partyName, reason);
          throw withExecutionContext(new Error(reason), {
            code: 'party_switch_failed', stage: 'party', retryable: true,
            startedAt,
          });
        }
        currentParty = route.partyName;
        log.info('[路线执行] 已切换{type}队伍：{party}', route.type === 'localSpecialty' ? '采集' : '怪物材料', currentParty);
      }
      for (const [pathIndex, routePath] of readyPaths.entries()) {
        const decision = cooldown.decision(route, routePath);
        if (!decision.ready) {
          routeRecord.cooldownSkippedPaths.push({ path: routePath, nextRefreshAt: decision.nextRefreshAt });
          log.info('[路线CD] 跳过尚未刷新：{path}；预计刷新 {time}', routePath, new Date(decision.nextRefreshAt).toLocaleString());
          continue;
        }
        log.info('[路线执行] 开始“{name}”：{path}', route.name, routePath);
        freshIds.clear(); // 后续任一路线都可能带来额外掉落。
        routeRecord.attemptedPaths.push(routePath);
        let nativeRouteResult;
        // 只用公开的小地图定位接口；不读游戏进程内存，不改变路线、角色或材料。
        const readRoutePosition = typeof genshin === 'undefined' ? null : (mapName, method) =>
          method && typeof genshin.getPositionFromMapWithMatchingMethod === 'function' ? genshin.getPositionFromMapWithMatchingMethod(mapName, method)
          : typeof genshin.getPositionFromMap === 'function' ? genshin.getPositionFromMap(mapName)
          : typeof genshin.GetPositionFromMap === 'function' ? genshin.GetPositionFromMap(mapName) : null;
        const readRouteText = typeof pathingScript.readTextSync === 'function'
          ? () => pathingScript.readTextSync(routePath)
          : typeof pathingScript.ReadTextSync === 'function' ? () => pathingScript.ReadTextSync(routePath) : null;
        let movement=null,routeStartedAtMs,routeFinishedAtMs;
        try {
          const runOnce = async () => {
            movement=cooldownEnabled&&readRouteText?await prepareLegacyRouteMovement(readRouteText, readRoutePosition):null;
            if(smart&&await readAccountId()!==batchContext.smartUid)throw Error('账号变化');
            routeStartedAtMs=Date.now();
            const returned=await runSubscribedRouteFile({
            isFile: (path) => pathingScript.IsFile(path),
            runFileFromUser: (path) => pathingScript.RunFileFromUser(path),
          }, routePath);
            routeFinishedAtMs=Date.now();return returned;
          };
          if(smart){
            if(!status.trusted||status.complete||!readRouteText||!pathingScript.IsFile(routePath))throw Error('路线或库存未确认，停止配队');
            const raw=readRouteText(),need=routeNeeds(raw,routePath,route.materials.map(m=>m.name));
            const io=partyAdapter({
              uid:async()=>{const n=await readAccountId();if(n!==batchContext.smartUid)throw Error('账号变化');return n},
              sleep,ocr:(x,y,w,h)=>screenText(x,y,w,h,captureGameRegion,RecognitionObject,OpenCvSharp.OpenCvSharp.Rect),click:(x,y)=>click(x,y),key:k=>keyPress(k),
              home:()=>genshin.ReturnMainUi(),avatars:typeof getAvatars==='function'?()=>getAvatars():typeof genshin.getAvatars==='function'?()=>genshin.getAvatars():null
            },route.partyName);
            nativeRouteResult=await withGatherTeam(io,route.partyName,need,()=>{
              if(readRouteText()!==raw)throw Error('路线配置已改变');
              return runOnce();
            });
          }else nativeRouteResult=await runOnce();
        } catch (error) {
          throw withExecutionContext(error, { code: 'external_task_error', stage: 'task', startedAt });
        }
        // 原版路线完成判断：位置变化，定位失败时按耗时兜底。
        const restoreRouteUi = typeof genshin !== 'undefined' && typeof genshin.returnMainUi === 'function'
          ? () => genshin.returnMainUi()
          : typeof genshin !== 'undefined' && typeof genshin.ReturnMainUi === 'function' ? () => genshin.ReturnMainUi() : null;
        const completionEvidence = await resolveRouteCompletionEvidence(nativeRouteResult, movement, readRoutePosition, typeof sleep === 'function' ? sleep : null, {
          restoreMainUi: restoreRouteUi, cooldownEnabled, startedAtMs: routeStartedAtMs,
          ...(smart?{now:()=>routeFinishedAtMs}:{}),
          allowOpaqueLegacyResult: !smart && /^v?0\.(?:68|69)\.0(?:\.0)?$/.test(String(batchContext.bettergiVersion ?? '')),
          diagnose: detail => { if (cooldownEnabled) log.info('[路线CD诊断] {path}：{detail}', routePath, JSON.stringify(detail)); },
        });
        if (completionEvidence) {
          const cdEntry = await cooldown.complete(route, routePath, Date.now(), completionEvidence);
          routeRecord.paths.push({ path: routePath, completionEvidence, ...(cdEntry ? { completedAt: cdEntry.completedAt, nextRefreshAt: cdEntry.nextRefreshAt } : {}) });
          if (cdEntry) log.info('[路线CD] 已记录 {path}；依据 {evidence}；预计下次刷新 {time}', routePath, completionEvidence.kind, new Date(cdEntry.nextRefreshAt).toLocaleString());
          if (completionEvidence.kind.startsWith('legacy-')) log.info('[路线执行] “{name}”按原版移动/耗时规则记录；并非原生明确完成', route.name);
          else log.info('[路线执行] “{name}”路线文件执行完成；收益将在全部任务结束后统一复核', route.name);
        } else {
          const reason = nativeRouteResult === false ? '原生报告路线未成功' : '原生未提供明确成功结果';
          routeRecord.nativeUnconfirmedPaths.push({ path: routePath, reason });
          log.warn('[路线CD] {path}：{reason}，不记录刷新时间；本轮不立即重跑', routePath, reason);
        }
        if (objective) {
          batchCount++;
          const remaining = readyPaths.slice(pathIndex + 1).filter(p => cooldown.decision(route, p).ready).length;
          // 无剩余路线则交给上游末次全量复查，避免不必要的中途盘点。
          if(smart)batch.count=1;
          if (remaining > 0 && batchCount >= batch.count) {
            const scan = await scanInventoryItemIds(objective.scanIds, batchInventory, materials, '路线批次复查', { preserveDecreases: true, notFoundAsUnknown: true, nativeInventoryOnly: scriptSettings.nativeInventoryOnly });
            batchInventory = scan.inventory;
            const issues = new Set([...(scan.issueNames ?? []), ...(scan.notFoundNames ?? []), ...(scan.decreasedNames ?? [])]);
            for (const id of objective.scanIds) {
              if (issues.has(materials[id]?.name) || !Number.isSafeInteger(batchInventory[id]) || batchInventory[id] < 0) unreliableIds.add(id);
              else { unreliableIds.delete(id); freshIds.add(id); }
            }
            status = evaluateRouteObjective(objective, batchInventory, recipes, materials, [...unreliableIds]);
            if(smart&&!status.trusted)throw Error('复查数量未知，停止智能采集');
            const yieldUnits = batchStartTrusted && status.trusted ? measureYieldUnits(objective, batchStartInventory, batchInventory, recipes) : null;
            routeRecord.batchScans.push({ paths: batchCount, trusted: yieldUnits != null, yieldUnits, remainingUnits: status.missingUnits, at: new Date().toISOString() });
            if (yieldUnits != null) samples.push(yieldUnits / batchCount);
            log.info('[批次复查] {name} 完成 {count} 条；低阶等价新增 {yield}，剩余缺口 {missing}', route.name, batchCount, yieldUnits ?? '未知', status.missingUnits ?? '未知');
            if (status.complete) {
              routeRecord.stoppedAtTarget = true;
              routeRecord.targetSkippedPaths = readyPaths.slice(pathIndex + 1);
              log.info('[批次复查] 材料库存达标（保留所需低阶并折算），跳过后续 {count} 条路线', remaining);
              break;
            }
            batchStartInventory = { ...batchInventory }; batchStartTrusted = status.trusted; batchCount = 0;
            batch = estimateRouteBatch({ missingUnits: status.missingUnits, samples, maxBatch: scriptSettings.routeBatchMax, remaining });
            log.info('[批次计划] {name} 预计还需 {estimated} 条；下一批 {count} 条后复查', route.name, batch.estimatedRoutes ?? '待学习', batch.count);
          }
        }
      }
    } catch (error) {
      if (isCancellationError(error)) throw error;
      const failure = classifyExecutionError(error, { code: 'external_task_error', stage: 'task' });
      Object.assign(routeRecord, createExecutionOutcome({
        taskId: `route:${route.type}:${route.name}`,
        taskType: 'route',
        targetName: route.name,
        ...failure,
        endedAt: new Date().toISOString(),
      }));
      routeRecord.reason = failure.message;
      log.error('[路线执行] “{name}”执行失败：{reason}', route.name, routeRecord.reason);
    }
    // 展示缺口可能仅剩低阶余数，实际掉落仍可能是同系列高阶。
    routeRecord.materials = (objective?.scanIds ?? route.scanMaterialIds).map((materialId) => ({
      materialId,
      name: materials[materialId]?.name ?? materialId,
      shortage: route.materials.find((item) => item.materialId === materialId)?.shortage ?? 0,
      gained: 0,
    }));
    routeRecord.gained = Object.fromEntries(routeRecord.materials.map((item) => [item.name, item.gained]));
    if (routeRecord.status !== 'failed') {
      Object.assign(routeRecord, createExecutionOutcome({
        taskId: `route:${route.type}:${route.name}`,
        taskType: 'route',
        targetName: route.name,
        status: 'unconfirmed',
        code: 'reward_unconfirmed',
        stage: 'reward',
        severity: 'warning',
        message: '等待全部任务结束后的统一背包复核',
        evidence: { paths: routeRecord.paths.map((item) => item.path) },
        startedAt,
      }));
      routeRecord.reason = '等待全部任务结束后的统一背包复核';
    }
    records.push(routeRecord);
    if (isUnsafeRouteFailure(routeRecord)) {
      const blockedRoutes = routePlan.slice(routeIndex + 1).map((item) => item.name);
      routeRecord.evidence.blockedRoutes = blockedRoutes;
      if (blockedRoutes.length > 0) routeRecord.reason += `；安全原因未执行：${blockedRoutes.join('、')}`;
      log.warn('[路线执行] 路线异常无法确认已恢复，停止剩余路线；不继续操作游戏');
      break;
    }
  }
  return { records, inventory: batchInventory, freshIds };
}

function buildSkippedRouteRecord(route, materials, reason) {
  const routeMaterials = route.scanMaterialIds.map((materialId) => ({
    materialId,
    name: materials[materialId]?.name ?? materialId,
    shortage: route.materials.find((item) => item.materialId === materialId)?.shortage ?? 0,
    gained: 0,
  }));
  return {
    ...createExecutionOutcome({
      taskId: `route:${route.type}:${route.name}`,
      taskType: 'route',
      targetName: route.name,
      status: 'failed',
      code: 'party_switch_failed',
      stage: 'party',
      severity: 'fatal',
      retryable: true,
      message: reason,
      endedAt: new Date().toISOString(),
    }),
    name: route.name,
    type: route.type,
    reason,
    paths: [],
    materials: routeMaterials,
    gained: Object.fromEntries(routeMaterials.map((item) => [item.name, 0])),
  };
}

async function switchTaskParty(partyName, taskLabel, partySwitchState) {
  if(partyName===current){
    if(partySwitchState.ganlinChanged)throw Error('此前已切换预设，请指定后续队伍或分开运行');
    return true;
  }
  partySwitchState.ganlinChanged=true;
  return switchPartyWithRecovery({
    partyName,
    taskLabel,
    state: partySwitchState,
    switchParty: (name) => genshin.SwitchParty(name),
    teleportToStatue: () => genshin.TpToStatueOfTheSeven(),
    logger: log,
  });
}

async function scanInventoryMaterials(plan, inventory, materials, phase, nativeInventoryOnly) {
  return scanInventoryItemIds(plan.crafting.scanMaterialIds, inventory, materials, phase, { nativeInventoryOnly });
}

function logTaskRecognizedRewards(scope, rewards) {
  if (Object.keys(rewards).length > 0) {
    log.info('[{scope}] BetterGI 累计奖励识别结果：{rewards}', scope, JSON.stringify(rewards));
  } else {
    if (scope === '圣遗物') log.info('[圣遗物] BetterGI未返回奖励，领奖未确认；不读取圣遗物背包或推断套装质量');
    else log.info('[{scope}] BetterGI 未返回奖励；这不代表已领奖，最终按相关背包差值复核', scope);
  }
}

async function scanInventoryItemIds(materialIds, inventory, materials, phase, options = {}) {
  const resourceIds=Array.from(materialIds,String).filter(id=>materials[id]?.leyLineKind);
  const scanGroups = buildInventoryScanGroups(new Set(Array.from(materialIds, String).filter(id=>!materials[id]?.leyLineKind)), materials);
  const checks=[];
  const scanCount = Object.values(scanGroups).reduce((total, items) => total + items.length, 0);
  let updatedInventory = inventory;
  const issueNames = new Set();
  const decreasedNames = new Set();
  const notFoundNames = new Set();
  log.info('[背包] {phase}读取 {count} 个本次目标材料及可合成低阶材料', phase, scanCount);
  if(resourceIds.length){
   updatedInventory={...inventory};const uid=await readAccountId();
   for(const id of resourceIds){const name=materials[id].name,n=await readLeyLineResource(name,uid);if(n===null){delete updatedInventory[id];issueNames.add(name);log.warn('[地脉库存] {name} 数量未确认，跳过任务',name)}else{updatedInventory[id]=n;log.info('[地脉库存] {name} {count}',name,n)}}
  }
  if (scanCount === 0) return { inventory:updatedInventory, issueNames:[...issueNames], notFoundNames: [], decreasedNames: [] };
  const items = Object.values(scanGroups).flat();
  const names = new Set();
  for (const { name } of items) {
    if (names.has(name)) issueNames.add(name);
    names.add(name);
  }
  for(const name of issueNames)checks.push({name,legacy:'同名冲突',native:'未请求'});
  if (issueNames.size) log.warn('[背包] 同名材料无法唯一映射，保留未知：{names}', [...issueNames].join('、'));
  const primary = await scanLegacyFirst(items.filter(item => !issueNames.has(item.name)), inventory,
    (options.nativeInventoryOnly ?? settings.nativeInventoryOnly) === true, log, phase);
  if (primary.accepted.length) {
    updatedInventory = applyInventoryScanResult(updatedInventory, primary.accepted, primary.counts, options).inventory;
  }
  const reviewGroups = Object.entries(scanGroups)
    .map(([tab, group]) => [tab, group.filter(item => primary.reasons.has(item.name))])
    .filter(([, group]) => group.length);
  const automaticItems = reviewGroups.flatMap(([, group]) => group);
  const scanJobs = automaticItems.length > 0
    ? [{ tabName: '自动分页', scanItems: automaticItems, automatic: true }]
    : [];
  for (let index = 0; index < scanJobs.length; index += 1) {
    const { tabName, scanItems, automatic } = scanJobs[index];
    try {
      const param = new CountInventoryItemParam();
      param.IconRecognitionMode = ItemIconRecognitionMode.Item;
      param.StopByItemSort = false;
      if (!automatic) {
        param.GridScreenName = tabName === 'CharacterDevelopmentItems'
          ? GridScreenName.CharacterDevelopmentItems
          : GridScreenName.Materials;
      }
      for (const item of scanItems) param.ItemNames.Add(item.name);
      log.info('[背包] {phase}{method}：{names}', phase,
        automatic ? '按物品所属页面自动读取' : `读取“${tabName}”页`,
        scanItems.map((item) => item.name).join('、'));
      let counts,partial=false;
      try {
        counts = normalizeInventoryCountMap(await dispatcher.RunCountInventoryItemTask(param), scanItems);
      } catch (error) {
        if (isCancellationError(error) || !error?.partialCounts) throw error;
        counts = error.partialCounts;
        partial=true;
      }
      const raw={...counts};
      guardNativeCounts(counts, scanItems, primary.reasons, materials);
      for(const {name,materialId} of scanItems){
        const value=raw[name];
        const native=value===undefined?'字典缺项':value===-2?(partial?'数量无效或未识别':'数量未识别（-2）'):
          value===-1?'未找到（-1）':counts[name]===-2?'零值与识别证据冲突':value<updatedInventory[materialId]?'低于已确认数量':null;
        if(native)checks.push({id:String(materialId),name,legacy:primary.reasons.get(name),native,tab:tabName});
      }
      const applied = applyInventoryScanResult(updatedInventory, scanItems, counts, { ...options, preserveDecreases: true });
      updatedInventory = applied.inventory;
      for (const name of applied.notFoundNames) notFoundNames.add(name);
      if (applied.failedNames.length > 0) {
        for (const name of applied.failedNames) issueNames.add(name);
        log.warn('[背包] {phase}以下材料的原生数量未确认或 OCR 失败，保留原值，不用于收益统计：{names}',
          phase, applied.failedNames.join('、'));
      }
      if (applied.unrecognizedNames.length > 0) {
        for (const name of applied.unrecognizedNames) issueNames.add(name);
        log.warn('[背包] {phase}未找到或未识别以下材料，可能无库存、图标未匹配或页面切换失败；保留原值，不据此判断零收益：{names}',
          phase, applied.unrecognizedNames.join('、'));
      }
      if (applied.decreasedNames.length > 0) {
        for (const name of applied.decreasedNames) decreasedNames.add(name);
        for (const name of applied.decreasedNames) issueNames.add(name);
        log.warn('[背包] {phase}以下材料返回值低于执行前；本脚本不会消耗培养材料，已保留原库存：{names}',
          phase, applied.decreasedNames.join('、'));
      }
    } catch (error) {
      if (isCancellationError(error)) throw error;
      if (automatic) {
        log.warn('[背包] {phase}自动分页失败，改用原有分栏扫描：{error}', phase, error.message ?? String(error));
        scanJobs.push(...reviewGroups.map(([name, items]) => ({ tabName: name, scanItems: items, automatic: false })));
        continue;
      }
      for (const item of scanItems){
        issueNames.add(item.name);
        checks.push({id:String(item.materialId),name:item.name,legacy:primary.reasons.get(item.name),native:'分页读取异常',tab:tabName});
      }
      log.error('[背包] {phase}读取“{tab}”页失败，相关材料将保留原值：{error}。请检查背包界面、BetterGI 版本；若是数量文字异常，再确认 OCR V6',
        phase, tabName, error.message ?? String(error));
    }
  }
  return { inventory: updatedInventory, checks, issueNames: [...issueNames], notFoundNames: [...notFoundNames], decreasedNames: [...decreasedNames] };
}

try {
  const regular=!settings.dailyAction||settings.dailyAction===DAILY.off;
  const draft=(regular||settings.dailyAction===DAILY.save) && settings.planJson?.trim() && !settings.planJson.trim().startsWith('{')
    ?nativeDraft(settings,JSON.parse(file.readTextSync('settings/plan.schema.json'))):settings;
  if(regular)await main(draft);
  else await runDailyAction(draft, {
    file, log, run: main, getUid: () => typeof genshin.uid === 'function' ? genshin.uid() : typeof genshin.Uid === 'function' ? genshin.Uid() : genshin.uid??genshin.Uid,
    getOffset: () => ServerTime.GetServerTimeZoneOffset(),
    now: () => Date.now(),
  });
} catch (error) {
  if (!isCancellationError(error)) await sendFailureSummarySafely(error);
  throw error;
}
