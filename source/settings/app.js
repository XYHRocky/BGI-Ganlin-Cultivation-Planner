import {current,presets,budget,groupSets,connection,taskNames,clashes,applyOrder,readMode} from './r4.js';
import {routeScope,skipProof} from './policy.js';
import {effectiveOptions,exactSubscriptions,routeImportUri} from './policy.js';
import {validatePlan,assertKey,autoHint,pendingHint,strategyIssue,nativeDraft} from './plan.js';
const $=s=>document.querySelector(s), panel=$('#panel'),msg=$('#msg');
let base,settings,fields,schema,plan,mode,dirty=false,progress,view,blocked=false,busy=false,ready=false;

const node=(parent,tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;parent.append(e);return e};
const row=p=>node(p,'div',null,'row'),grid=p=>node(p,'div',null,'fields two');
const box=(p,title)=>{const section=node(p,'section');if(title)node(section,'h2',title);return section};
const detail=(p,title)=>{const d=node(p,'details');node(d,'summary',title);return d};
const say=(text,bad=false)=>{msg.textContent=text;msg.className=bad?'save-status error':'save-status'};
const guard=f=>async(...args)=>{try{await f(...args)}catch(e){say(e.message,true)}};
function button(p,title,f,id){const b=node(p,'button',title);b.onclick=guard(f);if(id)b.id=id;return b}
function change(){dirty=true;say('改动尚未保存');if(ready)overview()}
function canonical(x){return JSON.stringify(x,(_,v)=>v && typeof v==='object' && !Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)}
function field(p,title,obj,key,options,after,kind){
  const flag=kind==='checkbox'||typeof obj[key]==='boolean';
  const label=node(p,'label',title,flag?'check':'field');
  const el=node(label,options?'select':'input');
  el.setAttribute('aria-label',title);
  if(options)for(const opt of options){const [value,text]=Array.isArray(opt)?opt:[opt,opt];el.add(new Option(text,value))}
  else el.type=flag?'checkbox':kind||'text';
  if(flag)el.checked=!!obj[key];else el.value=obj[key]??'';
  el.oninput=()=>{obj[key]=flag?el.checked:typeof obj[key]==='number'?Number(el.value):el.value;change()};
  el.onchange=()=>{el.oninput();after?.()};return el;
}
const options=f=>f.options??(f.cascadeOptions?Object.values(f.cascadeOptions).flat():null);
const def=k=>fields.find(f=>f.name===k);
function control(p,k,label){
  const f=def(k);
  const el=field(p,label??f.label,settings,k,options(f),null,f.type==='checkbox'?'checkbox':null);el.id=k;
  return el;
}
const levels=[20,40,50,60,70,80,90],skip=[0,'不培养'];
const heroSchema=()=>schema.properties.heroes.items.properties;
function hero(h,i,parent){
 const d=fold(parent,'h-'+h.name,(i+1)+' · '+h.name,()=>h.enabled===false?'已暂停':'目标 '+(h.level||'跳过')+(h.ascend?'+':'')+' · 天赋 '+h.talents.map(n=>n||'—').join('/')+' · '+(h.weapon?h.weapon.name+' → '+h.weapon.target:'不培养武器'),'user');
 d.parentElement.parentElement.parentElement.classList.add('hero');
  const r=row(d);
  
  const stats=progress?.scope&&progress.scope.joint&&canonical(JSON.parse(progress.scope.joint))===canonical(plan)&&progress.rev===Number(settings.planRev)&&progress.rows?.find(x=>x.name===h.name);
 const meter=stats?.prepared??{cells:0,color:'gray',label:'待读取'};
 const badge=node(d.parentElement.parentElement.parentElement.querySelector('.fold-text'),'span','','gauge '+meter.color);
 badge.setAttribute('aria-label','材料准备 '+meter.label);
 for(let z=0;z<4;z++)node(badge,'i','',z<meter.cells?'fill':'');
 node(badge,'small',meter.label);
 if(stats){const q=detail(d,'材料缺口');for(const x of stats.items??[])node(q,'p',x.name+' · '+(x.excluded?'不计入':x.have==null?'待读取':'还需 '+Math.ceil(Math.max(0,x.need-x.have-1e-8))));}
   node(r,'span','','spacer');
  h.enabled??=true;field(r,'启用',h,'enabled',null,render);
  for(const [step,text] of [[-1,'上移'],[1,'下移']]){
    const b=button(r,text,()=>{plan.heroes.splice(i+step,0,...plan.heroes.splice(i,1));change();render()});
    b.disabled=!plan.heroes[i+step];b.setAttribute('aria-label',h.name+text);
  }
  button(r,'移除',()=>ask('移除 '+h.name+'？','只更改当前草稿。',()=>{plan.heroes.splice(i,1);change();render()}));
  if(h.enabled===false)return;
  const g=grid(d);
  field(g,'目标等级',h,'level',[skip,...levels],()=>{if(!h.level||h.level===90)delete h.ascend;render()});
  if(h.level&&h.level<90){h.ascend??=false;field(g,'该等级已突破',h,'ascend')}
  const t=node(d,'div','','talents');
  ['普通攻击','元素战技','元素爆发'].forEach((name,j)=>field(t,name,h.talents,j,[skip,1,2,3,4,5,6,7,8,9,10]));
  const w=h.weapon,sel={kind:!w?'不培养':w.name==='当前'?'当前佩戴':'指定武器'};
  const weaponBox=grid(d);
  field(weaponBox,'武器培养',sel,'kind',['不培养','当前佩戴','指定武器'],()=>{
    if(sel.kind==='不培养')delete h.weapon;
    else if(sel.kind==='当前佩戴')h.weapon={name:'当前',target:90};
    else {h.weapon={name:'',current:1,target:90}}
    render();
  });
  if(sel.kind==='指定武器'){chooseWeapon(weaponBox,h);if(w.name)node(d,'small',w.name)}
  if(w){
    const x=grid(d);
    if(w.name!=='当前'){
      field(x,'当前等级',w,'current',null,()=>{if(!levels.slice(0,-1).includes(w.current))delete w.currentAscend;render()},'number');
      if(levels.slice(0,-1).includes(w.current)){w.currentAscend??=false;field(x,'当前已突破',w,'currentAscend')}
    }
    field(x,'武器目标',w,'target',levels,()=>{if(w.target===90)delete w.ascend;render()});
    if(w.target<90){w.ascend??=false;field(x,'目标已突破',w,'ascend')}
    field(x,'共享编号（同名默认共用，不同副本填不同编号）',w,'shared',null,()=>{if(!w.shared)delete w.shared});
  }
}

let catalog=[],desktop=false,dailyPage=false,flows=null,chosen='',flowDirty=false,busyFlow=false;
let library,drafts={},sets=[],savedDaily='',editingFlow=false,advanced=false,snapshots={},legacyArtifact=false,teamMode='沿用当前队伍';
const moduleKeys=['inventoryPreviewOnly','resinEnabled','trainingDomains','gatheringRouteExecutionEnabled','monsterRouteExecutionEnabled','ganlinBudget','ganlinLeyLineCountry','ganlinSkipMissing','dailyFallback','ganlinCondensed','ganlinFragile','ganlinFragileLimit'];
const modeKey=()=>mode==='材料库存'?'material':mode==='仅刷圣遗物'?'artifact':'hero';
function remember(){drafts[modeKey()]=Object.fromEntries(moduleKeys.map(k=>[k,settings[k]]))}
function switchPage(m){
 if(flowDirty)throw Error('请先保存或放弃方案修改');
 remember();dailyPage=m==='daily';settings.dailyAction=dailyPage?'开启或更新长期每日设置（仅保存）':'常规运行';
 const dest=dailyPage?(savedDaily==='material'?'material':'hero'):m;
 mode=dest==='artifact'?'仅刷圣遗物':dest==='material'?'材料库存':drafts.legacy&&!plan.heroes.length?'单角色':'联合养成';
 Object.assign(settings,{inventoryPreviewOnly:false,resinEnabled:true,trainingDomains:true,gatheringRouteExecutionEnabled:dest!=='artifact',monsterRouteExecutionEnabled:dest!=='artifact',ganlinBudget:'200',ganlinLeyLineCountry:'蒙德',ganlinSkipMissing:false,dailyFallback:'保留树脂',ganlinCondensed:false,ganlinFragile:false,ganlinFragileLimit:'2'},drafts[dest]??{});
 if(mode!=='材料库存'&&settings.targetInputMode.startsWith('材料库存'))settings.targetInputMode='读取档案并执行';
 if(!dailyPage&&dest!=='artifact')savedDaily=dest;
 progress=snapshots[dest];opened.clear();advanced=false;editingFlow=false;change();render();scrollTo(0,0);
}
const opened=new Set(),summaries=[];
function icon(p,id){
 const e=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS(e.namespaceURI,'use');
 e.setAttribute('class','icon');e.setAttribute('aria-hidden','true');u.setAttribute('href','#i-'+id);e.append(u);p.append(e);return e;
}
function section(n,title){
 const x=node(panel,'section','','section'),h=node(x,'div','','section-head'),t=node(h,'h3');
 node(t,'span',n,'num');t.append(title);return x;
}
function fold(p,id,title,desc,ico,flag){
 const card=node(p,'article','','card'),top=node(card,'div','','card-top');
 const b=button(top,'',()=>set(!opened.has(id)));b.className='fold';b.id='fold-'+id;
 const badge=node(b,'span','',id.startsWith('h-')?'herosigil':'module-icon');
 if(id.startsWith('h-'))badge.textContent=id.slice(2,3);else icon(badge,ico);
 const t=node(b,'span','','fold-text');node(t,'span',title,'fold-title');const sub=node(t,'span','','fold-desc');
 summaries.push(()=>sub.textContent=typeof desc==='function'?desc():desc);
 icon(b,'caret').classList.add('chev-icon');
 if(flag){
  const lab=node(top,'label','','switch'),c=node(lab,'input');
  c.type='checkbox';c.setAttribute('aria-label',title+'开关');c.checked=!!flag.get();
  c.onchange=()=>{flag.set(c.checked);change();if(c.checked)opened.add(id);render()};
 }
 const wrap=node(card,'div','','expand'),inner=node(node(wrap,'div','','expand-clip'),'div','','card-body');
 function set(on){if(on)opened.add(id);else opened.delete(id);card.dataset.open=String(on);b.setAttribute('aria-expanded',String(on));wrap.inert=!on}
 set(opened.has(id));return inner;
}
function pick(title,items,multi,commit){
 const chosen=new Set();ask(title,'',()=>{if(chosen.size)commit([...chosen])});
 const d=$('#body');d.replaceChildren();const filters=grid(d);
 const v={query:'',cat:'全部'};
 const query=field(filters,'搜索',v,'query');const cat=field(filters,'分类',v,'cat',['全部',...new Set(items.map(x=>x[1]))]);
 const list=node(d,'div','','picklist');
 function draw(){
  list.replaceChildren();$('#ok').textContent='确定 · '+chosen.size;
  for(const [name,group] of items){
   if(v.cat!=='全部'&&v.cat!==group||!name.toLowerCase().includes(v.query.trim().toLowerCase()))continue;
   const b=button(list,name,()=>{if(chosen.has(name))chosen.delete(name);else{if(!multi)chosen.clear();chosen.add(name)}
    for(const item of list.children)item.setAttribute('aria-pressed',String(chosen.has(item.textContent)));$('#ok').textContent='确定 · '+chosen.size});
   b.dataset.icon=name[0];b.setAttribute('aria-label',name);b.setAttribute('aria-pressed',String(chosen.has(name)));
  }
  if(!list.children.length)node(list,'small','没有匹配项');
 }
 for(const el of [query,cat]){el.oninput=()=>{v[el===cat?'cat':'query']=el.value;draw()};el.onchange=null}
 draw();query.focus();
}
function names(key){return Object.entries(def(key).cascadeOptions).flatMap(([k,v])=>v.filter(n=>!n.startsWith('不选择')).map(n=>[n,k]))}
function chooseWeapon(parent,heroes){
 button(parent,'搜索武器',()=>pick('选择武器',names('selectedWeapon'),false,([n])=>{
  if(heroes)heroes.weapon={name:n,current:1,target:90};else settings.selectedWeapon=n;
  change();render();
 }));
}
function hasLeylineStock(){return mode==='材料库存'&&/(?:^|[;；\n])(?:摩拉|大英雄的经验)\s*=/.test(settings.materialInventoryTargets||'')}
function target(){
 const sec=section('01',mode==='材料库存'?'材料目标':mode==='仅刷圣遗物'?'圣遗物目标':'培养目标');
 const head=sec.querySelector('.section-head');
 if(mode==='联合养成'){
  button(head,'＋ 添加角色',()=>pick('添加角色 · 可多选',names('selectedCharacter').filter(([n])=>!plan.heroes.some(h=>h.name===n)),true,ns=>{
   for(const n of ns)plan.heroes.push({name:n,level:90,talents:[6,9,9]});
   opened.add('h-'+ns[0]);change();render();
  }),'add');
  if(!plan.heroes.length)node(sec,'div','添加想培养的角色','notice');
  plan.heroes.forEach((h,i)=>hero(h,i,sec));
 }else if(mode==='材料库存'){
  button(head,'＋ 选择材料',()=>pick('选择库存目标 · 可多选',catalog,true,ns=>{
   const rows=settings.materialInventoryTargets.split(/[;；\n]+/).filter(Boolean);
   for(const n of ns)if(!rows.some(a=>a.split('=')[0].trim()===n))rows.push(n+'='+({摩拉:1000000,大英雄的经验:100}[n]??1));
   settings.materialInventoryTargets=rows.join(';');change();render();
  }),'addMaterial');
  const rows=settings.materialInventoryTargets.split(/[;；\n]+/).filter(Boolean);
  rows.forEach((s,i)=>{
   const m=s.match(/^([^=]+)=(\d+)$/);if(!m)return;
   const line=row(sec),state={n:Number(m[2])};node(line,'span',m[1][0],'sigil');
   const inp=field(line,m[1],state,'n',null,null,'number');inp.min='0';
   inp.oninput=()=>{rows[i]=m[1]+'='+inp.value;$('#materialInventoryTargets').value=settings.materialInventoryTargets=rows.join(';');change()};
   inp.onchange=()=>inp.oninput();
   button(line,'移除',()=>{rows.splice(i,1);settings.materialInventoryTargets=rows.join(';');change();render()});
  });
  if(hasLeylineStock())control(sec,'ganlinLeyLineCountry','地脉花地区');
  control(detail(sec,'批量编辑'),'materialInventoryTargets','库存目标 · 分号分隔，系列按低到高').onchange=()=>render();
 }else if(mode==='仅刷圣遗物'&&!legacyArtifact){
  button(head,'＋ 添加套装',()=>pick('圣遗物套装 · 多选',Object.entries(library.sets).filter(([n])=>!sets.includes(n)).map(([n,v])=>[n,v.domainName]),true,ns=>{sets.push(...ns);change();render()}),'addSet');
  if(!sets.length)node(sec,'div','添加想刷的圣遗物套装','notice');
  sets.forEach((name,i)=>{const r=row(sec);node(r,'span',name[0],'sigil');node(r,'strong',name);node(r,'small',library.sets[name]?.domainName??'未知');node(r,'span','','spacer');
   for(const k of [-1,1])button(r,k<0?'↑':'↓',()=>{sets.splice(i+k,0,...sets.splice(i,1));change();render()}).disabled=!sets[i+k];
   button(r,'移除',()=>{sets.splice(i,1);change();render()});
  });
  if(sets.length)node(sec,'small',sets.length+' 套 · '+groupSets(sets,library.sets).length+' 个秘境，按顺序分配');
 }else{
  const g=grid(sec);control(g,'selectedCharacter');button(g,'搜索角色',()=>pick('选择角色',names('selectedCharacter'),false,([n])=>{settings.selectedCharacter=n;change();render()}));
  if(mode==='仅刷圣遗物')for(const k of ['roleArtifactSource','roleArtifactSet','roleArtifactRunMode'])control(g,k);
  else{
   for(const k of ['autoWeaponMode','autoCharacterTargetLevel','autoNormalAttackTargetLevel','autoElementalSkillTargetLevel','autoElementalBurstTargetLevel','autoWeaponTargetLevel'])control(g,k);
   const d=grid(detail(sec,'指定武器、预刷与进度补录'));
   for(const k of ['selectedWeapon','weaponLevelRange','allowUnowned','overlayProgress'])control(d,k);chooseWeapon(d);
  }
 }
 if(legacyArtifact&&mode==='仅刷圣遗物')button(sec,'切换套装多选',()=>{legacyArtifact=false;change();render()});
}
function runBox(){
 const sec=section('02',dailyPage?'运行方式':'怎么刷'),s=settings;
 if(!dailyPage&&mode!=='仅刷圣遗物'){
  const preset=node(sec,'div','','preset-row');
  for(const [i,name] of presets.slice(0,4).entries()){
   const b=button(preset,name,()=>{s.inventoryPreviewOnly=false;s.resinEnabled=[0,3].includes(i);s.trainingDomains=s.resinEnabled;s.gatheringRouteExecutionEnabled=i===0||i===1;s.monsterRouteExecutionEnabled=i===0||i===2;change();render()});
   const active=!s.inventoryPreviewOnly&&[s.gatheringRouteExecutionEnabled,s.monsterRouteExecutionEnabled,s.resinEnabled].map(Number).join('')===['111','100','010','001'][i];
   b.className='chip'+(active?' active':'');b.setAttribute('aria-pressed',String(active));
  }
 }else node(sec,'small',dailyPage?'按所选方案执行':'按秘境优先级执行');
 if(!s.resinEnabled&&!dailyPage){node(sec,'small','当前模式不消耗树脂');return}
 const bar=node(sec,'div','','resin-panel'),isJoint=mode==='联合养成';
 const getB=()=>isJoint?plan.budget:Number(s.ganlinBudget);
 const item=(name,desc)=>{const a=node(bar,'div','','resin-row'),l=node(a,'div');node(l,'b',name);node(l,'small',desc);return node(a,'div','','resin-control')};
 const r=item('原粹树脂','每日最多使用');
 const update=n=>{if(isJoint)plan.budget=n;else s.ganlinBudget=String(n);change()};
 button(r,'−',()=>{update(Math.max(0,getB()-10));render()}).setAttribute('aria-label','减少10树脂');
 const b=node(r,'input');b.type='number';b.min=0;b.step=10;b.id='budget';b.value=getB();b.setAttribute('aria-label','每日原粹上限');b.oninput=()=>update(b.value===''?NaN:b.valueAsNumber);
 button(r,'＋',()=>{update(budget(getB()+10));render()}).setAttribute('aria-label','增加10树脂');node(r,'small','点');
 const togg=(parent,k,label)=>{const l=node(parent,'label','','switch'),el=node(l,'input');el.type='checkbox';el.id=k;el.setAttribute('aria-label',label);el.checked=!!s[k];el.onchange=()=>{s[k]=el.checked;change();render()};return el};
 togg(item('浓缩树脂','优先使用已有库存'),'ganlinCondensed','优先使用已有浓缩树脂');
 const f=item('脆弱树脂','原粹不足时使用');
 if(s.ganlinFragile){
  node(f,'small','每日最多');const updateFragile=v=>{s.ganlinFragileLimit=String(Math.max(0,Math.min(1000,Math.floor(Number(v)||0))));change()};
  button(f,'−',()=>{updateFragile(Number(s.ganlinFragileLimit)-1);render()}).setAttribute('aria-label','减少1个脆弱');
  const n=node(f,'input');n.type='number';n.min=0;n.max=1000;n.step=1;n.id='ganlinFragileLimit';n.value=s.ganlinFragileLimit;n.setAttribute('aria-label','每日脆弱上限');n.oninput=()=>{s.ganlinFragileLimit=n.value;change()};n.onchange=()=>{updateFragile(n.value);render()};
  button(f,'＋',()=>{updateFragile(Number(s.ganlinFragileLimit)+1);render()}).setAttribute('aria-label','增加1个脆弱');node(f,'small','个');
 }
 togg(f,'ganlinFragile','允许使用脆弱树脂');
 node(sec,'small','三类树脂分别设置，无需折算。目标达成后自动停止。','help');
}

function modules(){
 const x=section('','队伍与任务'),s=settings;
 const teamBox=detail(x,'战斗与采集队伍');
 const battle=node(teamBox,'div','','team-box');
 const state={kind:teamMode};
 field(battle,'战斗队伍',state,'kind',['沿用当前队伍','自定义队伍'],()=>{teamMode=state.kind;if(teamMode==='沿用当前队伍'){s.defaultBattleTeam='';for(const k of ['domain','artifact','monster','boss']){s[k+'TeamName']='';if(k!=='monster')s[k+'CombatStrategyName']=''}s.bossOverridesEnabled=false}render()});
 if(teamMode==='自定义队伍'){
  control(battle,'defaultBattleTeam','游戏内预设队伍名称');
  control(battle,'domainCombatStrategyName','战斗策略 · BGI 名称或相对路径');
  if(desktop)button(battle,'选择本地策略',async()=>{const file=await get('/desktop/strategy');if(file.name){s.domainCombatStrategyName=file.name;s.bossCombatStrategyName=file.name;s.artifactCombatStrategyName=file.name;change();render()}});
  node(battle,'small','绑定 '+(s.defaultBattleTeam||'待填队名')+' · '+(s.domainCombatStrategyName||'BGI 默认'));
 }
 if(mode!=='仅刷圣遗物'){
  const collect=node(teamBox,'div','','team-box');
  const v={mode:s.smartGather?'智能自动配队':s.gatheringTeamName||drafts.customGather?'自定义队伍':'不切换队伍'};
  field(collect,'采集队伍',v,'mode',['不切换队伍','智能自动配队','自定义队伍'],()=>{s.smartGather=v.mode==='智能自动配队';drafts.customGather=v.mode==='自定义队伍';s.gatheringTeamName='';s.confirmGatherTeam='';render()});
  if(v.mode!=='不切换队伍')control(collect,'gatheringTeamName',s.smartGather?'唯一专用采集队':'采集预设队名');
  if(s.smartGather){control(collect,'confirmGatherTeam');node(collect,'small','仅调整此专用队。身份不明或复原失败时停止，请人工核对。','warn')}
 }
 function pair(p,id){
  if(teamMode!=='自定义队伍')return;const g=grid(p);control(g,id+'TeamName').placeholder='继承默认队';
  if(id==='monster'||id==='domain')return;
  const el=control(g,id+'CombatStrategyName');el.placeholder='BGI 已保存的策略名称';
  const tip=node(p,'p','','smart');tip.id=id+'Hint';el.setAttribute('aria-describedby',tip.id);
  summaries.push(()=>tip.textContent=strategyIssue(el.value)||(!el.value.trim()||/自动|^auto:/.test(el.value)?autoHint:'使用指定策略，请核对与此队伍的匹配范围。'));
 }
 if(mode==='仅刷圣遗物'){
  const inner=fold(x,'artifact','圣遗物秘境',()=>s.resinEnabled?'按所选模式与树脂策略执行':'已关闭','gem',flag('resinEnabled'));
  pair(inner,'artifact');return;
 }
 const toggle=k=>({get:()=>s[k]&&!s.inventoryPreviewOnly,set:v=>{s.inventoryPreviewOnly=false;s[k]=v}});
 function flag(k){return {get:()=>s[k],set:v=>s[k]=v}}
 const inherited=k=>s[k+'TeamName']||s.defaultBattleTeam||'沿用当前队伍';
 const a=fold(x,'gather','地方特产采集',()=>s.gatheringTeamName?[(s.smartGather?'智能自动配队':'自定义队伍'),s.gatheringTeamName].join(' · '):'不切换队伍','leaf',toggle('gatheringRouteExecutionEnabled'));
 node(a,'small','有缺口并确认路线后采集。');
 const mon=fold(x,'monster','怪物掉落',()=>inherited('monster')+' · 无缺口跳过','sword',toggle('monsterRouteExecutionEnabled'));
 pair(mon,'monster');node(mon,'small','仅切换预设，不更换战斗队成员。');
 const res=fold(x,'resin','树脂任务',()=>s.resinEnabled&&!s.inventoryPreviewOnly?'按实际余额 · 备用 '+s.dailyFallback:'所有树脂任务均跳过','resin',toggle('resinEnabled'));
 field(res,'备用树脂用途',s,'dailyFallback',options(def('dailyFallback')).map(v=>[v,v.replace('（允许已有浓缩）','')]),render);if(/^(经验花|摩拉花)/.test(s.dailyFallback)&&!hasLeylineStock())control(res,'ganlinLeyLineCountry','地脉花地区');control(res,'dailySunday');node(res,'p','原粹优先；已有浓缩和脆弱须分别授权。地脉花按分项上限；首领缺原粹时单枚补充。','warn');
 const dom=fold(x,'domain','天赋 / 武器秘境',()=>inherited('domain')+' · '+(s.domainCombatStrategyName||'宿主默认策略'),'resin',flag('trainingDomains'));
 pair(dom,'domain');control(dom,'domainRunMode');
 const boss=fold(x,'boss','世界首领',()=>inherited('boss')+' · '+s.bossRunMode,'boss',{get:()=>s.bossRunMode!=='关闭 Boss',set:v=>s.bossRunMode=v?'单次测试 Boss':'关闭 Boss'});
 pair(boss,'boss');control(boss,'bossRunMode');control(boss,'bossOverridesEnabled');control(boss,'bossOverridesText');
 const art=fold(x,'artifact','圣遗物及备用队伍',()=>inherited('artifact'),'gem');pair(art,'artifact');
 if(!dailyPage&&!['联合养成','仅刷圣遗物'].includes(mode))for(const k of ['artifactRunMode','roleArtifactFillEnabled','roleArtifactSource','roleArtifactSet'])control(art,k);
 const wk=fold(x,'weekly','周本材料',()=>plan.weekly?.enabled?'仅规划 · 手动挑战':'默认关闭 · 未实测可能打不过','alert');
 weekly(wk);
}

function dailyControls(){
 const area=section('01','每日养成方案');
 const r=row(area);node(r,'span','日','sigil');node(r,'strong','同步养成目标');
 node(r,'small',mode==='材料库存'?settings.materialInventoryTargets||'未选择材料':plan.heroes.filter(h=>h.enabled!==false).map(h=>h.name).join('、')||settings.selectedCharacter);
 node(r,'span','','spacer');button(r,'编辑目标 ›',()=>switchPage('hero'));
 if(!desktop||!flows){node(area,'p',desktop?'无法读取，请核对方案名称和结构。':'请在桌面入口管理一条龙。','warn');return}
 const sel=field(area,'一条龙方案',{token:chosen},'token',[['','请选择方案'],...flows.items.map(i=>[i.token,i.name])]);
 sel.oninput=null;sel.onchange=()=>{if(flowDirty){sel.value=chosen;say('请先保存或放弃更改',true);return}chosen=sel.value;editingFlow=false;opened.delete('tasks');render()};
 const f=flows.items.find(x=>x.token===chosen);if(!f)return;
 if(f.resume||f.info?.problem){node(area,'p',f.info?.problem||'存在断点，请先在 BGI 处理','warn');return}
 const cmd=row(area),connected=!!f.info?.connected;
 if(connected)node(cmd,'strong','已接入当前每日方案','connected');
 const describe=rows=>rows.map((r,i)=>(i+1)+'. '+(r.enabled?'启用 ':'停用 ')+r.name).join('\n');
 async function submit(action,rows){
  if(busyFlow||chosen!==f.token)return;
  busyFlow=true;panel.inert=true;
  try{
   const res=await fetch('/desktop/flows',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,name:f.name,token:f.token,rows,confirm:true})});
   const value=await res.json();if(!res.ok)throw Error(value.error||'方案已变化，请重开');
   for(const other of flows.items)other.canUndo=false;
   f.previous=f.original;f.rows=value.rows;f.original=structuredClone(f.rows);f.canUndo=value.canUndo;f.info=value.info;
   flowDirty=false;editingFlow=false;render();say('已保存一条龙，原件已备份');
  }finally{busyFlow=false;panel.inert=false}
 }
 const preview=(action,rows)=>ask(f.name+' · '+({connect:'接入',disconnect:'取消接入',save:'保存更改'}[action]),'原顺序\n'+describe(f.original)+'\n新顺序\n'+describe(rows)+'\n仅修改此方案，不启动。',()=>submit(action,rows));
 button(cmd,connected?'取消接入':'一键接入',()=>{
  if(!connected){if(!flows.ready)throw Error('先运行一键创建长期计划配置组，设置独立补委托的地区、队伍和历练点后启用，再重开');preview('connect',connection(f.original))}
  else preview('disconnect',f.original.filter(t=>!taskNames.includes(t.name)).map(t=>({...t,enabled:f.info.restore?.[t.id]?.enabled??t.enabled})));
 }).disabled=flowDirty;
 const list=detail(area,'任务列表 · '+f.rows.filter(t=>t.enabled).length+' / '+f.rows.length);
 list.open=opened.has('tasks');list.ontoggle=()=>{if(list.isConnected)list.open?opened.add('tasks'):opened.delete('tasks')};
 button(list,editingFlow?'完成排序':'编辑顺序',()=>{editingFlow=!editingFlow;opened.add('tasks');render()});
 const modify=()=>{flowDirty=true;opened.add('tasks');render();say('一条龙更改待确认')};
 for(const [i,t] of f.rows.entries()){
  const line=node(list,'div','','flowrow'+(taskNames.includes(t.name)?' smartline':''));
  const c=field(line,t.name,t,'enabled');c.oninput=null;c.onchange=()=>{t.enabled=c.checked;modify()};
  c.disabled=connected&&(clashes.includes(t.name)||t.conflict===true||t.conflictProblem===true);
  if(editingFlow)for(const n of [-1,1]){
   const b=button(line,n<0?'上移':'下移',()=>{f.rows.splice(i+n,0,...f.rows.splice(i,1));modify()});
   b.disabled=!f.rows[i+n];b.setAttribute('aria-label',t.name+b.textContent);
  }
 }
 const actions=row(area);
 if(flowDirty){
  button(actions,'预览并确认一条龙',()=>preview('save',f.rows));
  button(actions,'放弃本次变更',()=>{f.rows=structuredClone(f.original);flowDirty=false;render()});
 }else if(f.canUndo)button(actions,'撤销上次方案变更',()=>ask('恢复 '+f.name,describe(f.previous),()=>submit('undo',f.previous)));
}
function subscribe(p){
 if(!progress?.routes?.scope||canonical(progress.routes.scope)!==canonical(routeScope(settings)))return;
 const opts=exactSubscriptions(progress?.routes?.items??[]);if(!opts.length)return;
 const picks=new Set();
 const d=detail(p,'一键补订阅 · '+opts.length+' 个可选目录');
 node(d,'p','选择官方目录后复制 BGI 原生订阅链接。打开 BGI 时会提示确认导入；若目录已有自定义路线，请取消覆盖。');
 for(const path of opts){const el=field(d,path,{yes:false},'yes');el.oninput=null;el.onchange=()=>{if(el.checked)picks.add(path);else picks.delete(path)}}
 button(d,'确认所选目录',()=>{if(dirty)throw Error('目标已修改，请重新盘点');if(!picks.size)throw Error('请先选择目录');ask('核对官方仓库与目录','来源 '+progress.routes.source+'\n'+[...picks].join('\n')+'\n复制订阅链接后在 BGI 原生确认导入，不自动覆盖。',()=>copy(routeImportUri([...picks])))});
}
function advancedArea(){
 const sec=section('','计划与维护');
 if(['单角色','联合养成'].includes(mode)&&!dailyPage){
  button(sec,mode==='单角色'?'使用联合目标':'使用旧版单角色',()=>{mode=mode==='单角色'?'联合养成':'单角色';drafts.legacy=mode==='单角色';change();render()});
  field(sec,'执行方式',settings,'targetInputMode',['读取档案并执行','预览目标（不执行）']);
 }
 if(mode!=='仅刷圣遗物'){control(sec,'inventoryPreviewOnly','仅生成计划');button(sec,'检测缺失路线',()=>precheck(false))}

 const progressBody=fold(sec,'progress','进度与路线',()=>progress?.time?new Date(progress.time).toLocaleString():'等待本账号盘点','file');
 report(progressBody);if(!dirty&&progress?.rev===Number(settings.planRev))subscribe(progressBody);
 const o=fold(sec,'more','策略与兼容设置','任务优先级、树脂使用、路线 CD、批次和通知','settings');
 const g=grid(o);
 for(const k of ['resinRuleMode','resinTaskPriority1','resinTaskPriority2','resinTaskPriority3','resinTaskPriority4','routeTiming','resinStrategy','estimateDailyResin','nativeInventoryOnly','routeCooldownEnabled','routeCooldownAccount','routeBatchEnabled','routeBatchMax','sendRunSummary','reduceMotion'])control(g,k);
 node(o,'p','新版保存时锁定仅原粹。旧版单次模式中部分选项可能消耗道具。','warn');
 ai(fold(sec,'ai','AI 与维护','指南与方案导入','ai'));
 const auth=box(sec,'运行许可与入口');
 control(auth,'dailyAction','运行入口 · 长期默认关闭').onchange=()=>{dailyPage=settings.dailyAction!=='常规运行';render()};
 control(auth,'executionConfirmed','允许实际执行（保存页面不会启动游戏）');
 if(progress?.ledger?.pending)node(auth,'p',pendingHint,'warn');
 if(progress?.code?.startsWith('strategy_'))node(auth,'p',progress.reason,'warn');
}
function overview(){summaries.forEach(f=>f());document.documentElement.dataset.motion=settings.reduceMotion?'off':'on'}
function render(){
 const prior=document.activeElement,y=window.scrollY;const expanded=[...panel.querySelectorAll('details[open]>summary')].map(x=>x.textContent);
 const focusId=prior?.id,focusLabel=prior?.getAttribute('aria-label');
 const idx=[...document.querySelectorAll('[aria-label]')].filter(x=>x.getAttribute('aria-label')===focusLabel).indexOf(prior);
 summaries.length=0;panel.replaceChildren();
 const active=dailyPage?'daily':mode==='材料库存'?'material':mode==='仅刷圣遗物'?'artifact':'hero';
 for(const b of document.querySelectorAll('.mode')){
  b.dataset.active=String(active===b.dataset.mode);b.setAttribute('aria-pressed',b.dataset.active);
  b.onclick=guard(()=>{
   const m=b.dataset.mode;
   switchPage(m);
  });
 }
 if(dailyPage)dailyControls();else target();runBox();
 const adv=detail(panel,'高级设置');adv.className='advanced';adv.open=advanced;adv.ontoggle=()=>{if(adv.isConnected)advanced=adv.open};
 const pos=panel.children.length;modules();advancedArea();
 while(panel.children.length>pos)adv.append(panel.children[pos]);if(advanced)for(const q of panel.querySelectorAll('details>summary'))if(expanded.includes(q.textContent))q.parentNode.open=true;overview();
 const next=(focusId&&document.getElementById(focusId))||[...document.querySelectorAll('[aria-label]')].filter(x=>x.getAttribute('aria-label')===focusLabel)[idx];
 next?.focus({preventScroll:true});window.scrollTo(0,y)
}
function summary(){
 const {next,plan}=build(),s=effectiveOptions(next),f=flows?.items.find(i=>i.token===chosen);
 for(const k of ['domainTeamName','bossTeamName','gatheringTeamName','monsterTeamName'])if(s[k]===current)s[k]='沿用当前队伍';
 return [dailyPage?'每日方案 · '+(f?.name||'请在 BGI 选择并核对'):'角色一键养成增强版',mode+' · '+s.dailyAction,
 '秘境 '+(s.domainTeamName||'未指定')+' / '+(s.domainCombatStrategyName||'宿主默认')+'，首领 '+(s.bossTeamName||'未指定'),
 '采集 '+(s.gatheringRouteExecutionEnabled?s.gatheringTeamName||'缺队伍':'关闭')+'，怪物 '+(s.monsterRouteExecutionEnabled?s.monsterTeamName||'缺队伍':'关闭'),
 '原粹每日最多 '+(!s.resinEnabled||s.inventoryPreviewOnly?'0':plan?plan.budget:s.ganlinBudget)+' 点，备用 '+s.dailyFallback+(/^(经验花|摩拉花)/.test(s.dailyFallback)?' · '+(s.ganlinLeyLineCountry??'蒙德'):''),
   '已有浓缩 '+(s.resinEnabled&&!s.inventoryPreviewOnly&&s.ganlinCondensed===true?'允许':'不使用')+'；脆弱 '+(s.resinEnabled&&!s.inventoryPreviewOnly&&s.ganlinFragile===true?'每日最多 '+s.ganlinFragileLimit+' 个':'不使用'),
 '运行许可 '+(s.executionConfirmed?'已勾选':'未勾选')+'，周本仅手动',
 f?f.rows.filter(r=>r.enabled).map(r=>r.name).join(' → '):'',
 plan?plan.heroes.map((h,i)=>(i+1)+' · '+h.name+'  '+(h.enabled===false?'暂停':(h.level||'跳过等级')+(h.ascend?'+':'')+' · '+h.talents.map(n=>n||'—').join('/')+(h.weapon?' · '+h.weapon.name+' → '+h.weapon.target:''))).join('\n'):mode==='材料库存'?s.materialInventoryTargets:mode==='仅刷圣遗物'?legacyArtifact?s.roleArtifactSet:sets.join(' → '):[s.selectedCharacter,s.autoCharacterTargetLevel,s.autoNormalAttackTargetLevel,s.autoElementalSkillTargetLevel,s.autoElementalBurstTargetLevel,s.autoWeaponMode,s.selectedWeapon,s.autoWeaponTargetLevel].join(' · ')].join('\n');
}
function weekly(panel){
  const w=plan.weekly??{enabled:false,week:'',available:[],claimed:[],discounts:0,teams:{}};
  const d=box(panel,'周本材料 · 联合养成');
  w.enabled??=false;
  field(d,'启用周本规划（默认关闭）',w,'enabled',null,()=>{if(w.enabled)plan.weekly=w;else delete plan.weekly;render()}).disabled=mode!=='联合养成';
  node(d,'p','部分周本依赖专用队伍和策略，未实测的可能打不过。本版仅规划，所有周本均需手动挑战和领奖。','warn');
  if(!w.enabled)return;
  w.teams??={};w.reserve??=false;
  const g=grid(d);field(g,'服务器本周周一',w,'week',null,null,'date');field(g,'已核实剩余半价次数',w,'discounts',[0,1,2,3]);
  field(d,'为明确可领的周本预留原粹',w,'reserve');
  for(const n of schema.properties.weekly.properties.available.items.enum){
    const x=detail(panel,n+' · 待实测，手动');
    const pick={status:w.claimed.includes(n)?'已领':w.available.includes(n)?'可领':'未知'};
    field(x,'本周状态（手填）',pick,'status',['未知','可领','已领'],()=>{
      for(const k of ['available','claimed'])w[k]=w[k].filter(v=>v!==n);
      if(pick.status!=='未知')w[pick.status==='已领'?'claimed':'available'].push(n)
    });
    const team=w.teams[n]??={};const a=grid(x);field(a,'专用队伍',team,'team');field(a,'战斗策略',team,'strategy');
  }
}
function report(panel){
  const p=progress;
  if(!p){node(box(panel,'等待盘点'),'p','请保存联合目标并在 BGI 完成一次盘点。这里不会启动任务。');return}
  if(p.onlyRoutes){reportRoutes(panel,p);return}
  const top=box(panel,'最近一次盘点');
  node(top,'p',new Date(p.time).toLocaleString()+' · 修订 '+p.rev+' · 原粹上限 '+p.budget);
  if(dirty||p.rev!==Number(settings.planRev)||p.scope&&canonical(p.scope)!==canonical(routeScope(settings)))node(top,'p','旧快照，尚未按最新目标重新盘点','warn');
  node(top,'p',p.reason||'请核对任务结果',p.code?.startsWith('strategy_')?'warn':'');
  if(p.ledger?.pending){
    node(top,'p',pendingHint,'warn');
    node(top,'p','最近一次原粹观测 '+(p.ledger.originalBefore??'未知')+' → '+(p.ledger.originalAfter??'未知'));
  }
  for(const item of p.inventoryChecks??[])node(top,'p',item.name+' · 初检 '+item.legacy+' · 原生 '+item.native,'warn');
  if(p.ledger){node(top,'p',(p.ledger.budgetMode==='separate-v1'?'当日已计入原粹 '+p.ledger.used+' 点 · 浓缩 '+(p.ledger.condensedUsed??0)+' 个':'旧版当日已计入预算 '+p.ledger.used)+' · 未确认挂账 '+(p.ledger.pending??0)+' · 周本预留 '+p.weekly.reserve+'。预算记录不能证明领奖。');if(p.ledger.fragileUsed)node(top,'p','脆弱树脂当日已计入 '+p.ledger.fragileUsed+' 个（其中未确认 '+(p.ledger.fragilePending??0)+'）');}
  if(p.unknown)node(top,'p','未确认库存会暂停整份联合计划的树脂和路线。已确认角色保留独立进度。如需分开处理，可手动停用相关角色后重新盘点。','warn');
  node(top,'p','今日候选 '+(p.today.join(' → ')||'无')+' · 未开放 '+(p.closed.join('、')||'无'));
  for(const r of p.rows){
    const x=box(panel,r.name+' · '+(r.prepared?.label??'待读取'));
    node(x,'p','缺口 '+(r.missing.map(m=>m.name+' ×'+m.count).join('、')||'无已确认缺口')+' · 今日培养预计 '+(r.percent==null?'未知':r.estimate??0)+' 原粹');
    if(r.unknown.length)node(x,'p','未确认 '+r.unknown.join('、'),'warn')
  }
  const week=box(panel,'周本 · '+p.weekly.week+' 起');
  for(const g of p.weekly.groups)node(week,'p',g.name+' · '+g.status+' · '+Object.entries(g.items).map(([n,c])=>n+' ×'+c).join('、')+' · '+(g.runs??'未知')+' 次 / '+(g.cost??'未知')+' 原粹 · 手动');
  reportRoutes(panel,p);
}
function reportRoutes(panel,p){
  const x=box(panel,'路线预检');
  if(p.routes&&(dirty||!p.routes.scope||canonical(p.routes.scope)!==canonical(routeScope(settings))))node(x,'p','旧路线记录，请按当前目标重新盘点后再确认目录','warn');
  node(x,'p',p.routes?'官方目录 '+(p.routes.source?.slice(0,10)||'未加载')+' · '+new Date(p.routes.time).toLocaleString():'等待采集入口盘点');
  for(const r of p.routes?.items??[]){
    node(x,'p',r.name+' · '+r.status+(r.expires?' 至 '+new Date(r.expires).toLocaleString():''));
    if(r.note)node(x,'p',r.note);
    for(const path of r.referencePaths??[])node(x,'small','参考 '+p.routes.reference?.slice(0,10)+' · '+path);
    for(const path of exactSubscriptions([r]))node(x,'small',path);
  }
}
async function copy(s){
  try{await navigator.clipboard.writeText(s);say('已复制')}
  catch{ask('手动复制',s,()=>{})}
}
function ai(panel){
 node(panel,'p','把这份指南丢给你的 AI，跟它聊聊你想怎么养成。');
 const r=row(panel);
 button(r,'获取 AI 指南',async()=>{
  if(desktop){const result=await get('/desktop/guide');say(result.saved?'已导出 AI 指南':'已取消');return}
  const text=await (await fetch('AI-guide.md')).text();ask('AI 指南 · 复制全文',text,()=>copy(text));
 });
 button(r,'导入 AI 方案',()=>{
  ask('导入 AI 方案','',()=>{const value=JSON.parse(input.value);
    const p=readMode(value.heroes?{version:4,mode:'hero',plan:value}:value,library,validatePlan,schema);
    const f=p.mode==='daily'?flows?.items.filter(x=>x.name===p.name):null;
    if(f&&(f.length!==1||f[0].resume||flowDirty||f[0].info?.problem))throw Error('请在每日页先核实唯一方案与接入状态');
    if(p.mode==='daily'&&!f)throw Error('每日候选需在桌面入口核对');
    const transition=f&&!!f[0].info?.connected!==p.connect;
    if(transition&&p.connect&&!flows.ready)throw Error('请先在 BGI 配好三个独立任务，再重开桌面入口');
    const expected=!transition?f?.[0]?.rows:p.connect?connection(f[0].original):f[0].original.filter(t=>!taskNames.includes(t.name)).map(t=>({...t,enabled:f[0].info.restore?.[t.id]?.enabled??t.enabled}));
    const rows=f?applyOrder(expected,p.tasks):null;
    if(transition&&rows.some((r,i)=>r.name!==expected[i].name||r.enabled!==expected[i].enabled))throw Error('接入或取消时不能同时改顺序或启停，请先在每日页单独操作');
    const preview=p.mode==='hero'?p.plan.heroes.map(h=>h.name+' · '+(h.level||'跳过等级')+' · '+h.talents.join('/')+' · '+(h.weapon?.name||'不培养武器')).join('\n'):p.mode==='material'?p.materials.map(m=>m.name+' × '+m.count).join('\n'):p.mode==='artifact'?p.sets.join(' → '):p.name+'\n'+p.tasks.map(t=>(t.enabled?'启用 ':'停用 ')+t.name).join('\n');
    ask('确认导入草稿',preview+(f?'':'\n预算 '+(p.budget??p.plan?.budget??200))+'\n\n'+JSON.stringify(p,null,2),()=>{
     switchPage(p.mode);
     if(f){chosen=f[0].token;opened.add('tasks');if(transition){render();say('请核对方案，手动点击'+(p.connect?'一键接入':'取消接入')+'并确认，尚未写入');return}f[0].rows=rows;flowDirty=true}
     if(p.mode==='hero'){plan=p.plan;plan.budget??=200;mode='联合养成';settings.dailyFallback=plan.fallback??'保留树脂'}
     if(p.mode==='material')settings.materialInventoryTargets=p.materials.map(m=>m.name+'='+m.count).join(';');
     if(p.mode==='artifact'){sets=p.sets;legacyArtifact=false}
     if(['artifact','material'].includes(p.mode))settings.ganlinBudget=String(p.budget??200);
     if(p.resin){settings.ganlinCondensed=p.resin.condensed;settings.ganlinFragile=p.resin.fragile;settings.ganlinFragileLimit=String(p.resin.fragileDailyMax);if(p.resin.leyLineCountry!==undefined)settings.ganlinLeyLineCountry=p.resin.leyLineCountry}
     change();render();
    });
  });
  const input=node($('#body'),'textarea');input.setAttribute('aria-label','计划 JSON');input.placeholder='粘贴方案';input.focus();$('#ok').textContent='预览导入';
 },'importPlan')
}
function precheck(start){
 const {next}=build();
 if(mode==='仅刷圣遗物')return ask('已合并秘境',sets.join('、')+' · 不检查采集路线',()=>{});
 const scope=routeScope(next),routes=progress?.routes;
 if(routes?.scope&&canonical(routes.scope)===canonical(scope)){
  const missing=routes.items.filter(x=>['无可靠匹配','尚未订阅','覆盖路径无效','缺少官方索引'].includes(x.status));
  if(missing.length){
   ask('缺失路线 · 上次盘点',missing.map(x=>x.name+' · '+(x.note||x.status)).join('\n')+'\n再次运行前会重新检查实际库存与订阅。',()=>{drafts.skipProof=skipProof(next,missing.map(x=>x.name));settings.ganlinSkipMissing=true;change();if(start)confirmLaunch()});
   $('#ok').textContent='跳过缺失路线';
   const paths=exactSubscriptions(missing);
   if(paths.length)button($('#body'),'一键补订阅',()=>{$('dialog').close();ask('复制 BGI 原生订阅链接',routes.source+'\n'+paths.join('\n'),()=>copy(routeImportUri(paths)))});
   return;
  }
 }
 if(start)return confirmLaunch();
 ask('按当前目标检测','页面不能直接读取游戏。确定后启用仅生成计划，保存并在 BGI 运行主组进行零支出盘点，再重开核实结果。',()=>{if(flowDirty)throw Error('请先处理每日方案修改');dailyPage=false;settings.dailyAction='常规运行';settings.inventoryPreviewOnly=true;settings.ganlinSkipMissing=false;delete drafts.skipProof;change();render()});
}
function ask(title,text,f){
  $('#ok').textContent='确定';$('#title').textContent=title;$('#body').replaceChildren();node($('#body'),'pre',text);
  $('#ok').onclick=guard(async()=>{$('dialog').close();await f()});$('dialog').showModal()
}
$('#back').onclick=()=>$('dialog').close();
function build(){
  remember();
  const next={...base,...settings,ganlinV4:!legacyArtifact||mode!=='仅刷圣遗物',ganlinCurrent:true};
  next.ganlinBudget=String(budget(mode==='联合养成'?plan.budget:Number(settings.ganlinBudget)));
  if(teamMode==='自定义队伍'&&!['defaultBattleTeam','domainTeamName','monsterTeamName','artifactTeamName','bossTeamName'].some(k=>next[k]?.trim()))throw Error('请填写战斗队名');
  if(drafts.customGather&&!next.gatheringTeamName.trim())throw Error('请填写采集队名');
  if(mode==='仅刷圣遗物'&&!legacyArtifact){groupSets(sets,library.sets);next.ganlinSets=JSON.stringify(sets);next.inventoryPreviewOnly=false}
  else next.ganlinSets='';
  if(mode==='材料库存'&&!settings.materialInventoryTargets.trim())throw Error('请先添加材料');
  next.ganlinDrafts=JSON.stringify({...drafts,resinModel:"separate-v1",sets,plan,savedDaily});
  if(next.ganlinV4)next.resinStrategy='仅原粹';
  effectiveOptions(next);
  if(next.dailyAction.includes('仅保存')&&(mode==='仅刷圣遗物'||next.targetInputMode.includes('预览')))throw Error('长期设置需选择正常培养且非预览');
  for(const k of ['domainCombatStrategyName','artifactCombatStrategyName','bossCombatStrategyName']){
    const issue=strategyIssue(next[k]);
    if(issue && next[k]!==base[k])throw Error('战斗策略 · '+def(k).label+' · '+issue);
  }
  const joint=mode==='联合养成';
  if((mode==='单角色'||joint)&&!['读取档案并执行','预览目标（不执行）'].includes(next.targetInputMode))next.targetInputMode='读取档案并执行';
  if(mode==='材料库存')next.targetInputMode='材料库存目标（跳过角色识别）';
  next.runPurpose=mode==='仅刷圣遗物'?'仅刷角色圣遗物':'正常培养';
  if(joint){
    plan.fallback=settings.dailyFallback;
    validatePlan(plan,schema);
    if(!plan.heroes.some(h=>h.enabled!==false))throw Error('请启用至少一位角色');
    if(settings.resinStrategy==='仅浓缩')throw Error('联合养成需要原粹授权');
  }
  next.planJson=joint?JSON.stringify(plan):'';
  return {next,plan:joint?plan:null};
}
async function get(path,optional=false){
  const res=await fetch(path,{cache:'no-store'});
  if(optional&&res.status===404)return null;
  if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||'读取失败 '+path);
  return res.json();
}
async function close(){if(!(await fetch('/__bgi/close',{method:'POST'})).ok)throw Error('关闭失败，请手动关闭')}
async function save(exit){
  if(busy||blocked||!ready)throw Error('请先解决共享计划冲突');
  if(flowDirty)throw Error('请先单独确认一条龙变更或放弃该改动');
  const {next}=build();
  busy=true;document.querySelector('main').inert=true;document.querySelector('footer').inert=true;
  try{
    const fresh=await get('/__bgi/settings');
    if(canonical(fresh)!==canonical(base))throw Error('设置已变化，请重开，未写入');
    const latest=await get('view-'+next.planKey+'.json',true);
    if(latest&&latest.rev!==Number(next.planRev))throw Error('共享计划已变化，请重新打开');
    const res=await fetch('/__bgi/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});
    if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||'保存失败');
    base=structuredClone(next);Object.assign(settings,next);dirty=false;
    say(next.dailyAction.includes('仅保存')?'草稿已保存，运行一次当前组以同步长期目标':'已保存到当前配置组');
    if(exit)await close()
  }finally{busy=false;document.querySelector('main').inert=false;document.querySelector('footer').inert=false}
}
$('#save').onclick=guard(()=>save(false));
$('#start').onclick=guard(()=>mode==='仅刷圣遗物'?confirmLaunch():precheck(true));
function confirmLaunch(){return ask('保存并启动 · 手动交接','只保存配置，随后请到 BGI 核对并启动。\n\n'+summary()+'\n\n此版本无法保证按名称启动正确的方案。确定只会保存主组，不启动游戏或任务。',async()=>{
 await save(false);
 ask('已保存 · 尚未启动',dailyPage?'请在 BGI 运行主组同步设置，核对一条龙「'+(flows?.items.find(i=>i.token===chosen)?.name||'请手动选择正确方案')+'」的名称、顺序及启用项目，确认后手动启动。':'请在 BGI 调度器核对目标组和任务，确认后手动启动。',()=>{});
})}
$('#preview').onclick=guard(()=>ask('计划预览 · 不执行',summary(),()=>{}));
$('#close').onclick=guard(()=>dirty||flowDirty?ask('放弃未保存改动？','确认后关闭页面。',close):close());
$('#theme').onclick=()=>{const h=document.documentElement;h.dataset.theme=h.dataset.theme==='dark'?'light':'dark'};
$('#help').onclick=()=>ask('使用说明','先设目标和可执行模块，再核对预算、队伍与战斗策略。无缺口会跳过相应材料，备用树脂需单独核对。每次换账号要使用独立主组和 CD 名称。完整说明见安装包「使用说明.md」。',()=>{});
function sync(v){
  plan=structuredClone(v.plan)??{heroes:[],budget:200};plan.budget??=200;
  if(v.plan)mode='联合养成';
  else if(v.legacy){Object.assign(settings,v.legacy);mode=settings.targetInputMode?.startsWith('材料库存')?'材料库存':'单角色'}
  else if(mode==='联合养成')mode='单角色';
  settings.dailyFallback=v.fallback;settings.planRev=String(v.rev);
}
guard(async()=>{
  const context=await get('/__bgi/context',true);
  document.documentElement.dataset.theme=context?.theme??(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
  [base,fields,schema]=await Promise.all([get('/__bgi/settings'),get('fields.json'),get('plan.schema.json')]);
  settings={...Object.fromEntries(fields.filter(f=>f.default!==undefined).map(f=>[f.name,f.default])),...base};
  if(/智能树脂|智能材料/.test(settings.dailyAction)){
    panel.replaceChildren();
    node(panel,'p',settings.dailyAction,'notice');
    node(panel,'p','此独立任务从当前账号长期计划读取目标。请在主组修改目标和队伍，并运行一次「仅保存」同步。','notice');
    const auth=control(panel,'executionConfirmed','允许此独立任务按当前账号的长期计划执行');
    $('#preview').hidden=$('#start').hidden=true;
    $('#save').disabled=false;
    $('#save').onclick=guard(async()=>{
     if(busy)return;
     busy=true;
     try{
      if(canonical(await get('/__bgi/settings'))!==canonical(base))throw Error('设置已变化，请重新打开');
      const next={...base,executionConfirmed:auth.checked};
      const res=await fetch('/__bgi/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});
      if(!res.ok)throw Error('保存未确认');
      base=next;dirty=false;say('已保存独立任务许可');
     }finally{busy=false}
    });
    auth.oninput=auth.onchange=()=>{dirty=true;say('许可尚未保存')};
    say('独立任务 · 仅编辑本任务许可');return;
  }
  def('dailyAction').options=def('dailyAction').options.filter(x=>!x.includes('智能树脂')&&!x.includes('智能材料'));
  settings=nativeDraft(settings,schema);
  settings.planKey=assertKey(settings.planKey||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''));
  mode=settings.planJson?'联合养成':settings.runPurpose==='仅刷角色圣遗物'?'仅刷圣遗物':settings.targetInputMode.startsWith('材料库存')?'材料库存':'单角色';
  if(base.gatheringRouteExecutionEnabled==null&&base.monsterRouteExecutionEnabled==null&&!base.selectedCharacter&&!base.planJson){settings.gatheringRouteExecutionEnabled=true;settings.monsterRouteExecutionEnabled=true}
  library=await get('ganlin.json');drafts=JSON.parse(settings.ganlinDrafts||'{}');sets=JSON.parse(settings.ganlinSets||'null')??drafts.sets??[];
  teamMode=settings.defaultBattleTeam||settings.domainTeamName||settings.bossTeamName||settings.monsterTeamName||settings.artifactTeamName?'自定义队伍':'沿用当前队伍';
  legacyArtifact=mode==='仅刷圣遗物'&&!settings.ganlinSets;
  plan=settings.planJson?validatePlan(settings.planJson,schema):drafts.plan??{heroes:[],budget:200};plan.budget??=200;
  if(mode==='联合养成'&&plan.fallback)settings.dailyFallback=plan.fallback;
  view=await get('view-'+settings.planKey+'.json',true);
  const jointProgress=await get('progress-'+settings.planKey+'.json',true);
  const routes=await get('routes-'+settings.planKey+'.json',true);
  snapshots={hero:jointProgress,material:routes?{onlyRoutes:true,time:routes.time,rev:Number(settings.planRev),routes}:null};
  progress=snapshots[modeKey()];savedDaily=drafts.savedDaily||modeKey();
  if(view&&view.rev>Number(settings.planRev)){
    if((view.plan?JSON.stringify(view.plan):'')===settings.planJson&&view.fallback===settings.dailyFallback&&Object.entries(view.legacy??{}).every(([k,v])=>settings[k]===v))sync(view);
    else {
      blocked=true;const bar=$('#conflict');bar.hidden=false;
      node(bar,'p','共享目标已有修订 '+view.rev+'。请先核对，未自动覆盖草稿。','warn');
      button(bar,'预览共享目标',()=>ask('采用共享版本？',JSON.stringify(view.plan??view.legacy,null,2),()=>{sync(view);blocked=false;bar.hidden=true;change();render()}));
      button(bar,'保留本页草稿',()=>ask('确认将本页作为新草稿？','下一次运行仅保存时更新共享计划。',()=>{settings.planRev=String(view.rev);blocked=false;bar.hidden=true;change();render()}));
    }
  }
  if((!base.selectedCharacter||base.selectedCharacter==='不选择角色')&&!settings.planJson&&mode==='单角色'&&(!base.selectedWeapon||base.selectedWeapon==='不选择武器'))mode='联合养成';
  dailyPage=settings.dailyAction!=='常规运行';
  desktop=location.hostname==='cultivation.invalid'&&context?.desktop===true;
  catalog=await get('catalog.json');
  let problem='';
  if(desktop)try{flows=await get('/desktop/flows');for(const f of flows.items)f.original=structuredClone(f.rows)}catch(e){problem=e.message}
  render();ready=true;$('#save').disabled=$('#start').disabled=false;say(problem||(desktop?'桌面配置 · 请保持 BGI 退出':'本地设置 · 不自动启动'),!!problem);
})();