import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
for(const [theme,width,height,desktop] of [['light',760,640,true],['dark',480,360,false],['dark',1100,790,true]]){
 const host=desktop?'cultivation.invalid':'bgi.invalid',tag=width>900?'wide':theme;
 const page=await browser.newPage({viewport:{width,height}});page.setDefaultTimeout(3000);
 const root=process.env.DAILY_RUNTIME,errors=[],bad=[],calls=[];
 const settingsByTask=[{preserved:'keep',executionConfirmed:false,dailyAction:'常规运行'},{selectedCharacter:'北斗',other:'intact'}];
 let task=0,posts=0,flowPosts=0,projection=null,snapshot=null,close=0;
 const rows=[{id:'resin',name:'自动秘境',enabled:true},{id:'q',name:'领取邮件',enabled:true},{id:'w',name:'领取每日奖励',enabled:true}];
 page.on('pageerror',e=>{errors.push(String(e));console.log('PAGEERROR',e.message)});
 page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('404'))console.log(m.text().slice(0,145))});
 await page.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),p=u.pathname;calls.push(p);
  if(u.hostname!==host){bad.push(p);return r.abort()}
  if(p==='/__bgi/context')return r.fulfill({json:{theme,desktop}});
  if(p==='/__bgi/close'){close++;return r.fulfill({json:{}})}
  if(p==='/__bgi/settings'){if(req.method()==='POST'){settingsByTask[task]=req.postDataJSON();posts++}return r.fulfill({json:settingsByTask[task]})}
  if(desktop&&p==='/desktop/flows'){
   if(req.method()==='POST'){flowPosts++;return r.fulfill({json:{rows:req.postDataJSON().rows,canUndo:true}})}
   return r.fulfill({json:{ready:true,items:[{name:'隔离方案',token:'fixture',rows},{name:'方案二',token:'other',rows:[...rows].reverse()}],resin:'已核对组',gather:'已核对组'}})
  }
  if(/^\/view-/.test(p)&&projection)return r.fulfill({json:projection});
  if(/^\/progress-/.test(p)&&snapshot)return r.fulfill({json:snapshot});
  if(!/^\/(ganyu.png|ganlin.json|r4.js|index.html|style.css|app.js|policy.js|fields.json|catalog.json|plan.schema.json|plan.js|example.json)$/.test(p))return r.fulfill({status:404,body:''});
  return r.fulfill({path:path.join(root,'settings',p.slice(1))})
 });
 const click=sel=>page.locator(sel).click(),by=t=>page.getByRole('button',{name:t,exact:true}).click();
 const shot=async name=>{await page.waitForTimeout(270);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name);await page.screenshot({path:name+'-'+tag+'.png'})};
 const reload=async()=>{await page.reload();await page.waitForSelector('#save:enabled')};
 const save=async()=>{await click('#save');await page.waitForFunction(()=>document.querySelector('#msg').textContent.includes('已保存'))};
 await page.goto('https://'+host+'/index.html');await page.waitForSelector('#save:enabled').catch(async e=>{console.log(await page.locator("#msg").textContent());throw e});
 assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
 await shot('empty');await click('#add');await shot('selector');assert.ok(await page.locator('#ok').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));await page.getByLabel('搜索',{exact:true}).fill('北斗');await by('北斗');
 await page.getByLabel('搜索',{exact:true}).fill('欧洛伦');await by('欧洛伦');await click('#ok');
 await page.waitForTimeout(220);await page.locator('#fold-h-欧洛伦').click();await page.getByLabel('欧洛伦上移').click();
 await page.locator('#fold-h-北斗').click();
 const openAdvanced=async()=>{if(!await page.locator('.advanced').evaluate(n=>n.open))await click('details.advanced>summary')};
 const mode=async m=>{await click('[data-mode="'+m+'"]');assert.equal(await page.locator('.advanced').evaluate(n=>n.open),false)};
 const firstHero=page.locator('.hero').first();
 assert.deepEqual(await firstHero.locator('.talents select').evaluateAll(e=>e.map(i=>i.value)),['6','9','9']);
 await firstHero.getByLabel('普通攻击').selectOption('1');
 await firstHero.getByLabel('武器培养').selectOption('指定武器');
 await firstHero.getByRole('button',{name:'搜索武器'}).click();await page.getByLabel('搜索',{exact:true}).fill('西风猎弓');await by('西风猎弓');await click('#ok');
 await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await shot('ui');
 await page.locator('#budget').fill('-1');await click('#save');assert.equal(posts,0);
 await page.locator('#budget').fill('350');await by('增加10树脂');await by('只采集');await openAdvanced();
 await page.getByText('战斗与采集队伍',{exact:true}).click();
 await page.getByLabel('采集队伍',{exact:true}).selectOption('智能自动配队');
 await page.locator('#gatheringTeamName').fill('采集专用');await click('#save');assert.equal(posts,0);await shot('error');
 await page.locator('#confirmGatherTeam').fill('采集专用');
 await page.getByLabel('战斗队伍',{exact:true}).selectOption('自定义队伍');
 await page.locator('#defaultBattleTeam').fill('测试主队');
 await page.locator('#domainCombatStrategyName').fill('../越界');await click('#save');assert.equal(posts,0);
 await page.locator('#domainCombatStrategyName').fill('本地策略');await shot('strategy');
 await click('#fold-weekly');assert.equal(await page.getByLabel(/启用周本/).isChecked(),false);
 await click('#fold-more');await page.locator('#reduceMotion').check();assert.equal(await page.locator('html').getAttribute('data-motion'),'off');
 await save();const draft=settingsByTask[0],joint=JSON.parse(draft.planJson);assert.equal(joint.budget,360);assert.equal(joint.heroes[0].weapon.name,'西风猎弓');assert.equal(draft.preserved,'keep');
 writeFileSync('fixture-web-'+theme+'.json',JSON.stringify(draft));
 await reload();await mode('material');await click('#addMaterial');await page.getByLabel('搜索',{exact:true}).fill('钩钩果');await by('钩钩果');await click('#ok');await by('只打怪');await save();
 await mode('artifact');await click('#addSet');await by('肇史之遗');await by('遥天奉翠华引');await click('#ok');await shot('artifact');await save();
 await reload();assert.deepEqual(JSON.parse(settingsByTask[0].ganlinSets),['肇史之遗','遥天奉翠华引']);
 await mode('material');assert.equal(await page.locator('#materialInventoryTargets').inputValue(),'钩钩果=1');
 await mode('hero');assert.equal(await page.locator('.hero').count(),2);assert.equal(await page.locator('#budget').inputValue(),'360');
 await mode('daily');if(desktop){
  await page.getByLabel('一条龙方案').selectOption('other');await page.getByLabel('一条龙方案').selectOption('fixture');assert.equal(flowPosts,0);
  await by('一键接入');await shot('flow');await click('#back');assert.equal(flowPosts,0);
  await page.getByText(/任务列表 ·/).click();await by('编辑顺序');await page.getByLabel('领取邮件下移').click();await by('预览并确认一条龙');await click('#ok');await page.waitForFunction(()=>document.querySelector('#msg').textContent.includes('已保存一条龙'));assert.equal(flowPosts,1);
 }
 await mode('hero');await openAdvanced();await click('#fold-ai');
 const postCount=posts;
 for(const value of [{heroes:[]},{version:4,mode:'material',materials:[{name:'钩钩果',count:8}],budget:0},{version:4,mode:'artifact',sets:['肇史之遗'],budget:20},{version:4,mode:'hero',plan:joint}]){
  await click('#importPlan');await page.locator('textarea').fill(JSON.stringify(value));await click('#ok');if(value.version){await page.waitForSelector('dialog[open]');await click('#ok');await openAdvanced();if(await page.locator('#fold-ai').getAttribute('aria-expanded')==='false')await click('#fold-ai')}
 }
 assert.equal(posts,postCount);await click('#start');await shot('confirmation');await click('#ok');await page.waitForFunction(()=>document.querySelector('#title').textContent.includes('尚未启动'));await click('#ok');
 assert.equal(posts,postCount+1);
 snapshot={time:new Date().toISOString(),scope:{joint:settingsByTask[0].planJson},rev:0,rows:[{name:'欧洛伦',prepared:{color:'yellow',cells:4,label:'仍有缺口'},unknown:[],missing:[]}],today:[],closed:[],weekly:{week:'2026-12-28',groups:[],reserve:0}};
 await reload();await shot('progress');
 settingsByTask[0].elsewhere=true;await click('#save');await page.waitForFunction(()=>document.querySelector('#msg').textContent.includes('设置已变化'));assert.equal(posts,postCount+1);
 task=1;snapshot=null;projection=null;await reload();await openAdvanced();await page.getByText('战斗与采集队伍',{exact:true}).click();await page.getByLabel('战斗队伍',{exact:true}).selectOption('自定义队伍');await page.locator('#defaultBattleTeam').fill('超长队伍名称测试'.repeat(10));await shot('long');await save();assert.equal(settingsByTask[1].other,'intact');
 settingsByTask.push({executionConfirmed:false,dailyAction:'角色养成增强版｜智能材料采集',custom:'keep'});task=2;await reload();
 await page.locator('#executionConfirmed').check();await save();assert.deepEqual(settingsByTask[2],{executionConfirmed:true,dailyAction:'角色养成增强版｜智能材料采集',custom:'keep'});
 await click('#close');await page.waitForTimeout(100);assert.equal(close,1);
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.equal(calls.includes('/desktop/flows'),desktop);assert.ok(!calls.some(p=>/start|launch/i.test(p)));
 console.log('PASS',theme,width,height,desktop?'desktop':'native scope','modes, search, order, weapon, modules, confirmation, strategy, weekly, reduced motion, material, save/reopen, unknown, stale, tasks, close, zero launch');
 await page.close();
}
}finally{await browser.close()}
