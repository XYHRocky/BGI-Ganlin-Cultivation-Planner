// R3 私有评审。意图解析与配队流程改编自冰城 2.8.2，见 ICE-NOTICE.md。
import { RouteIntent } from './ice-intent.js';
import { gatherData } from './gather-data.js';
const {elements,alias,materials}=gatherData;
const has=n=>typeof n==='string'&&Object.hasOwn(elements,n);
const aliases=Object.keys(alias).sort((a,b)=>b.length-a.length);
function roles(t){
 const out=[];
 for(let i=0;i<t.length;){
  const token=aliases.find(k=>t.startsWith(k,i));
  if(!token){i++;continue}
  out.push(alias[token]);i+=token.length;
 }
 return [...new Set(out)];
}
function requireOk(ok,why){if(!ok)throw Error('采集配队 · '+why)}
export function routeNeeds(raw,path='',names=[]){
 const obj=JSON.parse(String(raw).replace(/^\uFEFF/,''));
 requireOk(Array.isArray(obj?.positions)&&obj.positions.length,'路线内容缺失');
 const pick=t=>Object.hasOwn(alias,t)?alias[t]:'';
 const desc=String(obj.info?.description||'');
 const info=RouteIntent.parseRoute(obj,{canonicalOf:pick,collectRoles:roles});
 const all=[],preferred=[...info.softRoles];
 const add=(group,first=false)=>{
  requireOk(group.length&&group.every(r=>has(r)||/^@[风火水冰雷草岩]$/.test(r)),'要求不明确');
  all.push({any:[...new Set(group)],first});
 };
 for(const p of obj.positions){
  requireOk(p&&typeof p==='object','路线点异常');
  const act=p.action||'';
  requireOk(!act||typeof act==='string'&&Object.hasOwn(RouteIntent.KNOWN_ACTIONS,act),'未识别动作 '+act);
  if(act==='combat_script'){
   const cmds=String(p.action_params||'').split(/[;；\n]+/).map(x=>x.trim()).filter(Boolean);
   requireOk(cmds.length,'空策略');
   for(const cmd of cmds){
    const tokens=cmd.split(/\s+/)[0].split(/[/,，、]/);
    for(const t of tokens)add([pick(t)]);
   }
  }
 }
 for(const n of info.scriptRoles)add([n]);
 for(const e of info.elements)add(['@'+e]);
 for(const s of info.descHard)add(s.chain);
 const hard=/(刚需|必须|必带|需携带|需要携带|需带|要求队伍|要求角色|只认|绑定|只能|固定带|需要带)/;
 for(const source of [desc,String(path).split(/[\\/]/).at(-1).replace(/\.json$/i,'')]){
  for(const part of source.split(/[。！？；;\n，,]+/)){
   if(!hard.test(part)||/非必须|不需要|无需/.test(part))continue;
   const el=[...part.matchAll(/([风火水冰雷草岩])(?:系|元素)/g)].map(m=>'@'+m[1]);
   const members=roles(part);
   requireOk(!/(或|\/)/.test(part)||!/[和与及+、]/.test(part),'混合条件请人工核对');
   requireOk(!/(一号位|[1-4]号位|[一二三四]号位|首位|弓箭|大剑|长柄|法器|双风)/.test(part),'指定位置或武器请人工核对');
   requireOk(members.length+el.length>0,'存在无法识别的硬性说明');
   const rest=aliases.reduce((a,k)=>a.split(k).join(''),part.replace(hard,'')).replace(/[风火水冰雷草岩](系|元素)/g,'').replace(/队伍|角色|携带|需要|必须|刚需|必带|可替换|可换|带|用|和|或|与|及|任一|其中一个|同时|为|有|的|[:：、＋+\-\/（）()\s]/g,'');
   requireOk(!rest,'硬性说明包含未知条件');
   if(el.length){requireOk(!members.length||!/(或|\/)/.test(part),'混合元素候选不明确');if(/或|\//.test(part))add(el);else el.forEach(x=>add([x]))}
   if(source!==desc||members.some(n=>!info.descHard.some(s=>s.chain.includes(n)))){
    if(members.length&&/或|\//.test(part))add(members);else members.forEach(n=>add([n]));
   }
  }
 }
 for(const name of names){
  const m=Object.hasOwn(materials,name)?materials[name]:null;
  if(!m)continue;
  const candidates=m.roles||[];
  if(m.optional){preferred.push(...candidates);continue}
  if(m.element)add([...m.element].map(e=>'@'+e));
  if(candidates.length)add(candidates,!!m.pinFirst);
 }
 return {all,preferred};
}
const valid=a=>Array.isArray(a)&&a.length===4&&a.every(has)&&new Set(a).size===4;
const match=(n,r)=>r[0]==='@'?elements[n]===r[1]:n===r;
const met=(a,g)=>a.some((n,i)=>(!g.first||i===0)&&g.any.some(r=>match(n,r)));
export function verified(a,need){return valid(a)&&need.all.every(g=>met(a,g))}
export function chooseParty(start,owned,need){
 requireOk(valid(start),'无法确认原四人');
 const pool=[...new Set(owned)].filter(n=>has(n)&&!start.includes(n));
 pool.sort((a,b)=>Number(need.preferred.includes(b))-Number(need.preferred.includes(a)));
 // 只替换必要的槽位，不拆队，不交换已在队的角色。按缺失条件搜索，限制组合总数。
 let best=null,cost=5,steps=0;
 const seen=new Set();
 function dfs(a,changes){
  if(changes>=cost||++steps>12000)return;
  const key=a.join('|');if(seen.has(key))return;seen.add(key);
  const missing=need.all.find(g=>!met(a,g));
  if(!missing){if(verified(a,need)){best=a;cost=changes}return}
  for(const n of pool){
   if(a.includes(n)||!missing.any.some(r=>match(n,r)))continue;
   for(const i of missing.first?[0]:[3,2,1,0]){
    if(a[i]!==start[i])continue;
    const b=a.slice();b[i]=n;dfs(b,changes+1);
   }
  }
 }
 dfs(start,0);return best;
}
export function ownedCache(){
 let item=null;
 return {set(uid,names,now){
  requireOk(/^[1-9]\d{8,9}$/.test(uid)&&names.every(has),'持有证据无效');
  item={uid,names:[...new Set(names)],time:now};
 },get(uid,now){
  requireOk(item&&uid===item.uid&&now>=item.time&&now-item.time<60000,'账号发生变化或持有信息过期');
  return item.names.slice();
 }};
}
const same=(a,b)=>valid(a)&&a.every((x,i)=>x===b[i]);
export async function withGatherTeam(io,team,need,run){
 const uid=String(await io.uid());requireOk(/^[1-9]\d{8,9}$/.test(uid)&&team,'账号或队伍不明');
 const account=async()=>requireOk(String(await io.uid())===uid,'账号已变更');
 const inspect=async()=>{
  await account();const s=await io.inspect();await account();
  requireOk(s.team===team&&valid(s.names),'采集队名或四人不符');return s.names.slice();
 };
 let start,current,changed=false,failed;const requested=new Map();
 try{
  start=await inspect();current=start.slice();
  if(io.beforeChange)await io.beforeChange(start);
  let target=start;
  if(!verified(start,need)){
   const cache=ownedCache(),available=await io.owned();
   await account();cache.set(uid,available,io.now());
   target=chooseParty(start,cache.get(uid,io.now()),need);
   requireOk(target,'可核实的已持有角色不能满足所有条件');
   for(let i=0;i<4;i++)if(target[i]!==current[i]){
    requireOk(same(await inspect(),current),'配队中途变更');
    cache.get(uid,io.now());await account();changed=true;requested.set(i,target[i]);
    await io.replace(i,current[i],target[i],team,uid);
    current[i]=target[i];requireOk(same(await inspect(),current),'换人后复核失败');
   }
  }
  const final=await inspect();requireOk(same(final,target)&&verified(final,need),'实况不符合路线全部条件');
  await io.close();await account();
  requireOk(same(await io.active(),final),'出场四人未确认');await account();
  return await run();
 }catch(e){failed=e;throw e}
 finally{
  try{
   if(changed){
    const live=await inspect();
    for(let i=3;i>=0;i--)if(live[i]!==start[i]){
     requireOk(requested.get(i)===live[i]&&!live.includes(start[i])&&same(await inspect(),live),'队伍变化，不能安全恢复');
     await account();await io.replace(i,live[i],start[i],team,uid);live[i]=start[i];
    }
    requireOk(same(await inspect(),start),'未能复原专用队');
   }
   await io.close();
  }catch(e){
   if(failed&&/cancel|取消/i.test(String(failed)))throw failed;
   throw Error('采集队退出或回滚未确认，停止并人工核对：'+String(e.message||e));
  }
 }
}

// 冰城 party_auto.js 的槽位布局、详情 OCR、列表名字和按钮判断。仅允许看得清的完整队伍。
export function partyAdapter(api,team){
 const {uid,sleep,ocr,click,key,home,avatars}=api;
 const slots=[460,792,1130,1462];
 const one=(arr,why)=>{requireOk(arr.length===1,why);return arr[0]};
 const labels=(...r)=>ocr(...r).map(i=>i.text);
 const main=()=>{
  const texts=labels(0,860,1920,220);
  return texts.includes('快速编队')&&texts.includes('当前队伍')&&texts.filter(x=>x===team).length===1;
 };
 const exact=()=>requireOk(main(),'不是已出战的专用采集队');
 const button=(text)=>one(ocr(0,880,1400,200).filter(i=>i.text===text),'无法确认'+text);
 const detail=()=>one(labels(1250,840,670,140).filter(has),'角色详情不明确');
 const open=async()=>{
  if(!main()){
   await home();await sleep(500);key('l');
   for(let i=0;i<16&&!main();i++)await sleep(500);
  }
  exact();
 };
 const read=async i=>{
  exact();click(slots[i],538);await sleep(950);button('换下');
  const n=detail();await sleep(150);requireOk(detail()===n,'角色详情不稳定');return n;
 };
 const back=async()=>{click(1848,46);await sleep(800);exact()};
 const list=()=>ocr(105,120,600,750).filter(i=>has(i.text));
 return {
  uid,now:()=>Date.now(),close:home,
  async beforeChange(original){
   if(avatars){await home();requireOk(same(await this.active(),original),'实际出场与专用队不符')}
  },
  async active(){
   if(!avatars){
    // 无头像 API 时再次打开当前队。不能确认已出战标记或四个槽位就拒绝。
    const observed=await this.inspect();exact();await home();return observed.names;
   }
   const a=await avatars();requireOk(a&&a.length===4,'宿主无法确认当前出场阵容');
   return Array.from(a,x=>typeof x==='string'?x:x?.name??x?.Name)},
  async inspect(){await open();const names=[];for(let i=0;i<4;i++){names.push(await read(i));await back()}return {team,names}},
  async owned(){await read(0);const found=list().map(i=>i.text);await back();return found},
  async replace(i,from,to,expected,id){
   requireOk(team===expected&&await read(i)===from,'槽位已变');
   const hit=one(list().filter(x=>x.text===to),'可见列表没有唯一目标角色');
   click(hit.x+10,hit.y+10);await sleep(600);
   requireOk(detail()===to&&String(await uid())===id,'所选角色或账号不符');
   const pt=button('更换');requireOk(detail()===to,'更换前复核失败');
   click(pt.x+18,pt.y+12);await sleep(1100);exact();
  }
 };
}
export function screenText(x,y,w,h,capture,recognizer,Rect){
 const region=capture();
 let crop,items;
 const release=object=>{if(typeof object?.dispose==='function')object.dispose();else object?.Dispose?.()};
 try{
  requireOk((region.width??region.Width)===1920&&(region.height??region.Height)===1080,'仅支持 1920×1080 队伍界面');
  let dx=0,dy=0;
  if(typeof region.findMulti==='function'&&typeof recognizer.ocr==='function'){
   items=region.findMulti(recognizer.ocr(x,y,w,h));
  }else{
   crop=region.DeriveCrop(new Rect(x,y,w,h));items=crop.FindMulti(recognizer.OcrThis);dx=x;dy=y;
  }
  const count=items?.count??items?.Count,out=[];
  requireOk(Number.isInteger(count)&&count>=0&&count<1000,'OCR 不可用');
  for(let i=0;i<count;i++){
   const a=items[i],text=String(a.text??a.Text??'').trim(),left=Number(a.x??a.X)+dx,top=Number(a.y??a.Y)+dy;
   if(text&&left>=x&&left<x+w&&top>=y&&top<y+h)out.push({text,x:left,y:top});
  }
  return out;
 }finally{release(crop);release(region)}
}
