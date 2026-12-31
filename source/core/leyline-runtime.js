import {leylineAssetNames,resolveLeyLineRoute,mapIconPosition,runAuthorizedLeyLine} from './leyline-compat.js';
const root='leyline-assets/';
export const leylineCountries=['蒙德','璃月','稻妻','须弥','枫丹','纳塔','挪德卡莱','至冬'];
export function hasLeylineAssets(){return typeof file!=='undefined'&&leylineAssetNames.every(n=>file.IsFile(root+n))}
const home=()=>typeof genshin.returnMainUi==='function'?genshin.returnMainUi():genshin.ReturnMainUi(),wait=ms=>sleep(ms);
const rect=(x,y,w,h)=>new OpenCvSharp.OpenCvSharp.Rect(x,y,w,h);
const full=s=>Number(s.Width??s.width)===1920&&Number(s.Height??s.height)===1080;
function readRows(roi=[0,0,1920,1080]){
 const screen=captureGameRegion();let crop,hits;
 try{
  if(!full(screen))return [];
  crop=screen.DeriveCrop(rect(...roi));hits=crop.FindMulti(RecognitionObject.OcrThis);
  const out=[];for(let i=0;i<hits.Count;i++){const a=hits[i];try{out.push({text:String(a.Text??a.text??''),x:Number(a.X??a.x)+roi[0],y:Number(a.Y??a.y)+roi[1],width:Number(a.Width??a.width),height:Number(a.Height??a.height)})}finally{a.Dispose()}}
  return out.filter(r=>r.text&&[r.x,r.y,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0);
 }finally{crop?.Dispose();screen.Dispose()}
}
function readIcons(name,r=[0,100,1920,880],threshold=.92,base=root){
 const screen=captureGameRegion();let mat,hits;
 try{
  if(!full(screen)||!file.IsFile(base+name))return [];
  mat=file.ReadImageMatSync(base+name);const ro=RecognitionObject.TemplateMatch(mat,...r);ro.Threshold=threshold;ro.MaxMatchCount=8;hits=screen.FindMulti(ro);
  const out=[];for(let i=0;i<hits.Count;i++){const a=hits[i];try{out.push({x:Number(a.X??a.x),y:Number(a.Y??a.y),width:Number(a.Width??a.width??mat.Width),height:Number(a.Height??a.height??mat.Height)})}finally{a.Dispose()}}
  return out.filter(r=>[r.x,r.y,r.width,r.height].every(Number.isFinite));
 }finally{mat?.Dispose();screen.Dispose()}
}
function readMapCenter(){const v=typeof genshin.getPositionFromBigMap==='function'?genshin.getPositionFromBigMap():genshin.GetPositionFromBigMap();return {x:Number(v.x??v.X),y:Number(v.y??v.Y)}}
function readZoom(){return Number(typeof genshin.getBigMapZoomLevel==='function'?genshin.getBigMapZoomLevel():genshin.GetBigMapZoomLevel())}
async function moveMap(x,y,country){const args=country?[x,y,country]:[x,y];if(typeof genshin.moveMapTo==='function')await genshin.moveMapTo(...args);else await genshin.MoveMapTo(...args)}
async function zoomMap(z){if(typeof genshin.setBigMapZoomLevel==='function')await genshin.setBigMapZoomLevel(z);else await genshin.SetBigMapZoomLevel(z)}
const contains=(rows,words)=>rows.some(x=>words.some(t=>String(x.text).replace(/\s/g,'').includes(t)));
const prompt=words=>contains(readRows([950,300,850,650]),words);
function coverage(db,country){
 let left=db.blossoms.filter(n=>String(n.region).startsWith(country)&&Number.isFinite(n.position?.x)&&Number.isFinite(n.position?.y));
 const anchors=db.teleports.filter(n=>n.region===country&&Number.isFinite(n.position?.x)&&Number.isFinite(n.position?.y)).map(x=>x.position),result=[];
 while(left.length&&anchors.length&&result.length<8){
  const ranked=anchors.map((p,i)=>({p,i,count:left.filter(n=>Math.abs(n.position.x-p.x)<1050&&Math.abs(n.position.y-p.y)<470).length})).sort((a,b)=>b.count-a.count);
  if(!ranked[0]?.count)break;const a=ranked[0];result.push(a.p);anchors.splice(a.i,1);left=left.filter(n=>Math.abs(n.position.x-a.p.x)>=1050||Math.abs(n.position.y-a.p.y)>=470);
 }
 return result;
}
export async function locateLegacyLeyline(country,type){
 if(!leylineCountries.includes(country)||!['启示之花','藏金之花'].includes(type)||!hasLeylineAssets())return null;
 const db=JSON.parse(file.readTextSync(root+'LeyLineOutcropData.json')),icon=type==='启示之花'?'icon/Blossom_of_Revelation.png':'icon/Blossom_of_Wealth.png',readRoute=rel=>JSON.parse(file.readTextSync(root+rel));
 await home();keyPress('M');await wait(1000);
 try{
  if(!readIcons('icon/map_setting_button.bmp',[0,0,1920,1080]).length)return null;
  let first=true;
  const anchors=country==='蒙德'?[{x:-1427,y:1662},{x:-876,y:2278},{x:-386,y:2298},{x:-1320,y:2702},...coverage(db,country)]:coverage(db,country);
  for(const anchor of anchors){
   try{
    await moveMap(anchor.x,anchor.y,first?country:null);first=false;await zoomMap(3);await wait(900);
    const get=()=>{const candidates=readIcons(icon,[0,0,1920,1080],.75);if(!candidates.length)return [];const other=readIcons(type==='启示之花'?'icon/Blossom_of_Wealth.png':'icon/Blossom_of_Revelation.png',[0,0,1920,1080],.75);const icons=candidates.filter(a=>!other.some(b=>Math.hypot(a.x-b.x,a.y-b.y)<25));if(!icons.length)return [];const c=readMapCenter(),zoom=readZoom();if(!Number.isFinite(c.x)||!Number.isFinite(c.y)||!Number.isFinite(zoom))return [];return icons.map(r=>mapIconPosition(r,c,zoom)).filter(Boolean).map(pos=>resolveLeyLineRoute(db,pos,country,readRoute)).filter(Boolean)};
    const a=get();if(!a.length)continue;await wait(350);const b=get(),same=a.find(x=>b.some(y=>x.id===y.id&&x.rel===y.rel));
    if(same){log.info('[甘霖地脉兼容] 已确认 {country} {kind} 路线 {route}',country,type,same.rel);return same}
   }catch(e){if(/cancel|取消|中止/i.test(String(e)))throw e;log.warn('[甘霖地脉兼容] 地图定位失败，跳过本锚点 {error}',String(e))}
  }
  return null;
 }finally{await home()}
}
export async function runLegacyLeyLine(entry,settings,authorization,{dryRun=false}={}){
 const country=settings.ganlinLeyLineCountry??'蒙德',kind=entry.task.leyLineKind??entry.task.materialName;let target;
 const fightVisible=()=>{const rows=readRows([0,120,650,520]),text=rows.map(x=>x.text).join('').replace(/\s/g,'');return /(?:打倒|击败|消灭).{0,20}(?:敌人|魔物)|(?:敌人|魔物).{0,15}\d+[/／]\d+/.test(text)};
 const io={
  home,wait,isFightActive:async()=>fightVisible(),
  findRoute:async()=>{target=await locateLegacyLeyline(country,kind);return target},
  followRoute:async r=>{for(const rel of r.paths??[r.rel]){if(typeof pathingScript.runFile==='function')await pathingScript.runFile(root+rel);else await pathingScript.RunFile(root+rel);await wait(350)}await wait(650)},
  confirmOutcrop:async()=>prompt(['地脉溢口']),
  openOutcrop:async()=>{keyPress('F');await wait(1500)},
  confirmFight:async()=>{for(let i=0;i<5;i++){if(fightVisible())return true;await wait(650)}return false},
  fight:async()=>{
   dispatcher.AddTrigger(new RealtimeTimer('AutoPick'));
   const p=new AutoFightParam(settings.domainCombatStrategyName?.trim()||'');p.Timeout=120;p.FightFinishDetectEnabled=true;p.FinishDetectConfig.FastCheckEnabled=false;p.PickDropsAfterFightEnabled=true;p.KazuhaPickupEnabled=false;p.ActionSchedulerByCd='';p.OnlyPickEliteDropsMode='Close';p.GuardianAvatar='';
   await dispatcher.runAutoFightTask(p);
   await wait(1500);
  },
  confirmBlossom:async()=>{
   if(prompt(['地脉之花']))return true;if(!target?.target)return false;
   const data=JSON.stringify({info:{name:'甘霖地脉回到奖励点',type:'collect',version:'1.0'},positions:[{id:1,type:'path',move_mode:'walk',action:'',action_params:'',x:target.target.x,y:target.target.y}]});
   if(typeof pathingScript.run==='function')await pathingScript.run(data);else if(typeof pathingScript.Run==='function')await pathingScript.Run(data);else return false;
   await wait(800);return prompt(['地脉之花']);
  },
  openBlossom:async()=>{keyPress('F');await wait(800)},
  rewardSnapshot:async()=>({rows:readRows(),icons:{'浓缩树脂':readIcons('1920x1080/condensed_resin.png'),'脆弱树脂':readIcons('1920x1080/fragile_resin.png')}}),
  clickReward:async choice=>{click(choice.x,choice.y);log.info('[甘霖地脉兼容] 单次领取已提交 {name} {cost}',choice.label,choice.cost)}
 };
 return runAuthorizedLeyLine({authorization,io,dryRun});
}

export async function readMoraInventory(){
 await home();keyPress('B');await wait(900);
 try{
  const read=()=>{
   const hits=readIcons('mora_icon.png',[0,900,600,180],.90,'leyline-reader-assets/');
   if(hits.length!==1)return null;
   const h=hits[0],rows=readRows([h.x+h.width+25,h.y-10,220,40]),t=rows.map(r=>r.text).join('').trim();
   if(!/^(?:\d{1,3}(?:[,，]\d{3})+|\d+)$/.test(t))return null;
   const n=Number(t.replace(/[,，]/g,''));return Number.isSafeInteger(n)&&n>=0&&n<=2147483647?n:null;
  };
  const a=read();await wait(500);const b=read();return a!==null&&a===b?a:null;
 }finally{await home()}
}
