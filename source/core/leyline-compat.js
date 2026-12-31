/** Independent adapter for legacy BGI hosts. Uses only installed BGI data/templates,
 * native map/pathing/battle calls, and explicit single-claim visual authorization.
 * No network, memory access, global config changes, or fallback to an unapproved resin. */
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const finitePoint=p=>p&&Number.isFinite(Number(p.x))&&Number.isFinite(Number(p.y));
const norm=s=>String(s??'').replace(/[\s：:]/g,'');
const center=r=>({x:r.x+r.width/2,y:r.y+r.height/2});
const within=(a,b,n)=>dist(a,b)<=n;
const kinds=['原粹树脂','浓缩树脂','脆弱树脂','须臾树脂','原石'];
export const leylineAssetNames=['LeyLineOutcropData.json','icon/Blossom_of_Revelation.png','icon/Blossom_of_Wealth.png','icon/map_setting_button.bmp','1920x1080/original_resin.png','1920x1080/condensed_resin.png','1920x1080/fragile_resin.png'];
/** Prefer a single native path. If unavailable, use a bounded chain through
 * the installed official ley-line graph. Only movement paths are eligible. */
export function resolveLeyLineRoute(db,point,country,readRoute){
 if(!finitePoint(point)||!Array.isArray(db?.blossoms)||!Array.isArray(db?.edges)||!Array.isArray(db?.teleports))return null;
 const near=db.blossoms.filter(n=>finitePoint(n.position)&&String(n.region).startsWith(country)).map(n=>({n,d:dist(n.position,point)})).sort((a,b)=>a.d-b.d);
 if(!near.length||near[0].d>35||near[1]&&near[1].d-near[0].d<12)return null;
 const target=near[0].n,byId=new Map(db.blossoms.filter(n=>String(n.region).startsWith(country)).map(n=>[n.id,n]));
 const incoming=new Map();for(const e of db.edges){if(!incoming.has(e.target))incoming.set(e.target,[]);incoming.get(e.target).push(e)}
 const memo=new Map();
 function movement(p){const a=String(p.action??'').trim(),args=String(p.action_params??'').trim();return finitePoint(p)&&['path','teleport','target','orientation'].includes(p.type)&&(a===''&&!args||a==='stop_flying'&&(!args||/^\d{1,4}(?:\.\d+)?$/.test(args)&&Number(args)<=3000)||a==='up_down_grab_leaf'&&['','down'].includes(args))}
 function readEdge(e){if(memo.has(e))return memo.get(e);let result=null;
  try{const node=byId.get(e.target),rel=String(e.route??'').replace(/^assets\//,'');if(!node||!/^pathing\/[^\\/:*?"<>|]+\.json$/u.test(rel)||rel.includes('..'))return null;
   const route=readRoute(rel),ps=route?.positions;
   if(!Array.isArray(ps)||ps.length<2||ps.length>500||!ps.every(movement)||!within(ps.at(-1),node.position,25))return null;
   const direct=ps[0].type==='teleport';if(!direct&&(!byId.has(e.source)||!within(ps[0],byId.get(e.source).position,120)||ps.some(p=>p.type==='teleport')))return null;
   result={rel,route,direct,n:ps.length};return result;
  }catch{return null}finally{memo.set(e,result)}
 }
 const queue=[{id:target.id,parts:[],seen:new Set([target.id])}],solutions=[];
 while(queue.length&&queue.length<2000){const q=queue.shift();if(q.parts.length>=6)continue;
  for(const edge of incoming.get(q.id)??[]){const p=readEdge(edge);if(!p)continue;const parts=[p,...q.parts],n=parts.reduce((a,x)=>a+x.n,0);if(n>800)continue;
   if(p.direct){solutions.push({rel:parts.map(x=>x.rel).join('|'),paths:parts.map(x=>x.rel),route:parts[0].route,target:target.position,id:target.id,n});continue}
   if(!q.seen.has(edge.source)){queue.push({id:edge.source,parts,seen:new Set([...q.seen,edge.source])})}
  }
  if(solutions.length&&queue.every(x=>x.parts.length>=Math.min(...solutions.map(r=>r.paths.length))))break;
 }
 return solutions.sort((a,b)=>a.paths.length-b.paths.length||a.n-b.n||a.rel.localeCompare(b.rel))[0]??null;
}
export function mapIconPosition(image,centerMap,zoom,width=1920,height=1080){
 if(!finitePoint(centerMap)||!Number.isFinite(zoom)||zoom<=0||width!==1920||height!==1080)return null;
 const c=center(image),scale=2.361;
 return {x:Number(centerMap.x)+(960-c.x)*zoom/scale,y:Number(centerMap.y)+(540-c.y)*zoom/scale};
}
export function isLeyLineRewardScreen(rows){
 if(!Array.isArray(rows))return false;
 const top=rows.filter(r=>r.y<540).map(r=>norm(r.text));
 return top.includes('激活地脉之花')||top.includes('选择激活方式')||(top.includes('地脉之花')&&top.some(t=>t==='请选择激活方式'||t==='激活地脉之花以收取秘宝'||t==='激活地脉之花以收取秘宝。'));
}
export function selectLeyLineReward(rows,authorization,icons={}){
 if(!Array.isArray(rows)||!authorization||!['original20','original40','condensed','fragile'].includes(authorization.type))return null;
 if(!isLeyLineRewardScreen(rows))return null;
 const buttons=rows.filter(r=>norm(r.text)==='使用'&&center(r).x>950&&center(r).y>160&&center(r).y<1000);
 const wanted=authorization.type.startsWith('original')?'原粹树脂':authorization.type==='condensed'?'浓缩树脂':'脆弱树脂';
 const candidates=[];
 for(const button of buttons){
  const by=center(button).y;
  const line=rows.filter(r=>r!==button&&center(r).x<center(button).x-20&&Math.abs(center(r).y-by)<=44).sort((a,b)=>a.x-b.x);
  const typeLabels=line.filter(r=>kinds.some(k=>norm(r.text).includes(k)));
  if(typeLabels.length!==1||!norm(typeLabels[0].text).includes(wanted)||kinds.some(k=>k!==wanted&&norm(typeLabels[0].text).includes(k)))continue;
  const tag=norm(typeLabels[0].text);
  if(/补充|购买|恢复|原石/.test(tag))continue;
  let cost=0;
  if(wanted==='原粹树脂'){
   const m=/^(?:使用|消耗)?(20|40)(?:个|点)?原粹树脂$/u.exec(tag)||/^原粹树脂[×x]?(20|40)$/u.exec(tag);
   if(!m)continue;
   cost=Number(m[1]);if(cost!==authorization.points)continue;
  }else{
   // The item must be uniquely named, with the installed matching item icon on its row.
   // A plain type label is sufficient only when the icon and exact Use button corroborate it.
   if(!new RegExp('^(?:(?:使用|消耗)?1(?:个|枚)?'+wanted+'|'+wanted+'(?:[×x]1)?)(?:[，,]获取3次产出)?$','u').test(tag))continue;
   const matches=icons[wanted]??[];
   if(matches.filter(i=>Math.abs(center(i).y-by)<=55&&center(i).x<center(button).x).length!==1)continue;
   cost=60;
  }
  candidates.push({type:authorization.type,cost,x:Math.round(center(button).x),y:Math.round(by),label:wanted});
 }
 return candidates.length===1?candidates[0]:null;
}
export function sameRewardChoice(a,b){return !!a&&!!b&&a.type===b.type&&a.cost===b.cost&&a.label===b.label&&within(a,b,8)}
export async function runAuthorizedLeyLine({authorization,io,dryRun=false}){
 if(!authorization||!['original20','original40','condensed','fragile'].includes(authorization.type)||({original20:20,original40:40,condensed:60,fragile:60})[authorization.type]!==authorization.points)throw Error('地脉花授权无效');
 let attempted=false;
 try{
  const route=await io.findRoute();if(!route)return {status:'skipped',reason:'route_unconfirmed',attempted};
  if(dryRun)return {status:'route_found',route:route.rel,attempted};
  await io.followRoute(route);
  if(!await io.isFightActive?.()){
   if(!await io.confirmOutcrop())return {status:'skipped',reason:'outcrop_unconfirmed',attempted};
   await io.openOutcrop();
   if(!await io.confirmFight())return {status:'skipped',reason:'fight_unconfirmed',attempted};
  }
  await io.fight();
  if(!await io.confirmBlossom())return {status:'skipped',reason:'blossom_unconfirmed',attempted};
  await io.openBlossom();
  const a=await io.rewardSnapshot(),first=selectLeyLineReward(a.rows,authorization,a.icons);
  if(!first)return {status:'skipped',reason:'reward_type_unconfirmed',attempted};
  await io.wait(350);
  const b=await io.rewardSnapshot(),second=selectLeyLineReward(b.rows,authorization,b.icons);
  if(!sameRewardChoice(first,second))return {status:'skipped',reason:'reward_option_changed',attempted};
  attempted=true;await io.clickReward(second); // Exactly one irreversible click. Never retry.
  await io.wait(1500);
  const after=await io.rewardSnapshot();
  const stillOpen=isLeyLineRewardScreen(after.rows);
  if(stillOpen)return {status:'unconfirmed',reason:'reward_unconfirmed',attempted,choice:second};
  return {status:'unconfirmed',reason:'reward_page_closed',attempted,choice:second};
 }finally{await io.home()}
}
