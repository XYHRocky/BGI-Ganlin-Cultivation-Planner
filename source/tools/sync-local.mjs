import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.resolve(process.argv[2] || '');
if (process.argv.length !== 3 || !path.isAbsolute(process.argv[2])) throw Error('Provide absolute local source directory');
process.chdir(root);
const read = p => fs.readFileSync(path.join(source,p));
const hash = data => createHash('sha256').update(data).digest('hex').toUpperCase();
const manifest = JSON.parse(read('manifest.json'));
if (manifest.version !== '2.77' || manifest.name !== '背包材料统计系统') throw Error('Unsupported legacy version');
const pins = {
  backStats:'E70ECDE0D287DF33014B008B10F31FFA14C27B1BAD133E1F456BFA23ABA915A3',
  ocr:'3270F734F2115C27348A44EAE3DC3C520AB40AA7F805B228479DC08CD531DB68',
  region:'9C971579288949A9B1826D8C8DEFBEB261B8E0A0A250BD97CDE2D8B9AAB38D9B',
  colorDetection:'24E4648562711F32C4D3BBF6D9AC7E041151A27697BA90DF04437837B2E1991F',
  file:'D62BDBEB18B076DE4A36FE34546F38972ADFD0B6AF905E98A9A53B491E68FB3F'
};
function lines(name,a,b) {
  const data=read('lib/'+name+'.js');
  const officialPins = {backStats:'40DE4ACADF12B0C523EFF8E12DB3F29B1D88BFBDDCA258B5783817E7F501F2DF',ocr:'1EB8A1799DC277DC8EF2DAA1CC2089EB27393FF4020553A793ACC33831FF68DE',region:'1F621B3D5B00FDF6C3FBFB2DAC44210F73AEA66BDE514F4922DBE0AFE217D3DA',colorDetection:'24E4648562711F32C4D3BBF6D9AC7E041151A27697BA90DF04437837B2E1991F',file:'D3CB97F32A079612FE90A4E57FDF6E0691DFB39293CFD5233F1E6D6252742903'}; if(![pins[name],officialPins[name]].includes(hash(data))) throw Error('Review changed module: '+name);
  return data.toString().split(/\r?\n/).slice(a-1,b).join('\n');
}
const aliases={'晶蝶':'晶核','白铁矿':'白铁块','铁矿':'铁块'};
const aliasBlock=read('main.js').toString().match(/const MATERIAL_ALIAS = (\{[^}]+\});/);
if(!aliasBlock || JSON.stringify(JSON.parse(aliasBlock[1].replaceAll("'",'"').replace(/,\s*}/,'}')))!==JSON.stringify(aliases)) throw Error('Review aliases');
const outputs=new Map(), index=Object.create(null), dirs={};
function asset(rel) {
  const bytes=read('assets/'+rel);
  if(!bytes.length || (rel.endsWith('.png') && bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')) throw Error(rel);
  outputs.set('legacy/assets/'+rel,bytes);
}
for(const f of ['材料.txt','养成道具.txt','Bagpack.png','XP.png','Materials.png','CultivationItems.png','Food.png']) asset(f);
for(const dir of ['regions',...fs.readdirSync(path.join(source,'assets/images')).map(c=>'images/'+c)]) {
  const key='legacy/assets/'+dir;
  dirs[key]=[];
  for(const f of fs.readdirSync(path.join(source,'assets',dir)).filter(n=>n.endsWith('.png')).sort()) {
    asset(dir+'/'+f);
    dirs[key].push(key+'/'+f);
    if(dir==='regions') continue;
    const name=f.slice(0,-4);
    index[name]=Object.hasOwn(index,name)?null:dir.slice(7);
  }
  if(!dirs[key].length) throw Error(dir);
}
const expected=['宝石','采集食物','锻造素材','怪物掉落素材','角色天赋素材','角色突破素材','料理','木材','烹饪食材','武器突破素材','一般素材','鱼饵鱼类','周本素材'];
if(Object.keys(dirs).length!==14 || expected.some(name=>!dirs['legacy/assets/images/'+name]) || !index['妖精绿艾']) throw Error('Invalid categories');
const distance=fs.existsSync(path.join(source,'user/pageFlip.json'))?JSON.parse(read('user/pageFlip.json')).pageFlipDistance:711;
if(!Number.isInteger(distance)||distance<10||distance>1080) throw Error('Invalid calibration');
const body=[
  lines('ocr',1,13),lines('region',6,83).replace('tempRa && tempRa !== globalLatestRa','tempRa'),
  lines('colorDetection',1),lines('file',169,185),
  lines('backStats',40,371),lines('backStats',506,859),lines('backStats',887,897),
  'try {',lines('backStats',898,934),' } finally { ra.dispose(); }',
  lines('backStats',935,937),'let lastFrame, lastCrop; try {',lines('backStats',938,941),
  'let crop; try {',lines('backStats',942,1085),lines('backStats',1097,1139),
  '            mat: (crop = ra.DeriveCrop(400,400,600,100)).SrcMat',
  lines('backStats',1141,1190),
  '} finally { lastCrop?.dispose(); lastFrame?.dispose(); lastFrame=ra; lastCrop=crop; }',
  lines('backStats',1191,1191),'} finally { lastCrop?.dispose(); lastFrame?.dispose(); }',
  lines('backStats',1193,1202),lines('backStats',1204,1206),
  '    return materialInfo;\n}', lines('backStats',1266)
].join('\n')
.replace('归类复用 file.js 现成的','归类使用本地索引的')
.replace('// 使用 ReadPathSync 读取所有材料图片路径','// 只读取本地同步的图标清单')
.replace('const isMatch = stdBDiff','const isMatch = matchedCount > 0 && stdBDiff')
.replace('const { name, result, failureReason } = group[0];','if (group.length > 1) { for (const hit of group) conflicts.add(hit.name); continue; } const { name, result, failureReason } = group[0];')
.replace('const materialInfo = [];','conflicts.clear(); const materialInfo = [];')
.replace('return materialInfo;', 'return materialInfo.map(item => conflicts.has(item.name) ? {name:item.name, conflict:true} : item);')
.replace('const isPostPriority = prevPriority', 'const isPostPriority = getCategoryObject(materialsCategory) === prevCategoryObject && prevPriority')
.replace('const templateMat = file.readImageMatSync(filePath);','const templateMat = getCachedImageMat(filePath);')
.replace('async function MaterialPath(materialCategoryMap, cachedFrame = null, pathingMode = null)', 'async function MaterialPath(materialCategoryMap, cachedFrame, pathingMode, completed)')
.replace('allLowCountMaterials.push(lowCountMaterials);','allLowCountMaterials.push(lowCountMaterials); completed.push(...lowCountMaterials.map(item => ({...item, name:nameMap.get(item.name) || item.name})));')
.replaceAll('cachedFrame?.dispose();','cachedFrame?.dispose(); cachedFrame = null;')
.replace('// 暂时注释掉OCR恢复逻辑','cachedFrame?.dispose();')
.replaceAll('assets/','legacy/assets/')
.replaceAll('file.ReadPathSync(', 'listImages(')
.replaceAll('file.readImageMatSync(', 'file.ReadImageMatSync(')
.replaceAll('pathingMode || globalThis.pathingMode','pathingMode')
.replace('saveFailedOcrRegion(ra, ocrRegion);','')
.replace('materialInfo.push({ name, count: 0 });','materialInfo.push({ name, count: null, unmatched: true });')
.replace('const maxLoopCount = 200','const maxLoopCount = 10 + 5 * Object.keys(materialCategoryMap).length')
.replace('await sleep(300);\n                    leftButtonUp();','try { await sleep(300); } finally { leftButtonUp(); }')
.replace('log.error(`拖动出错: ${e.message}`);','leftButtonUp(); throw e;').replace('leftButtonUp(); // 确保鼠标抬起，避免卡死','')
.replaceAll('new Promise((resolve) =>','new Promise((resolve,reject) =>')
.replace('.catch(error => {','.catch(error => { if (isCancellationError(error)) return reject(error);')
.replace(/catch \((error|e)\) \{/g,'catch ($1) { if (isCancellationError($1)) throw $1;')
.replace('if (isCancellationError(e)) throw e;\n        leftButtonUp(); throw e;', 'leftButtonUp(); throw e;');
if(/writeFile|saveFailed|readPathSync|runBagFlipCalib/i.test(body)||!body.includes('materialInfo.push({ name, count: null, unmatched: true });') || body.includes('materialInfo.push({ name, count: 0')) throw Error('Unsafe extraction');
const code=[
  '// Generated locally from 吉吉喵 2.77 by tools/sync-legacy.mjs',
  "import { isCancellationError } from './error-classifier.js';",
  'const MATERIAL_ALIAS='+JSON.stringify(aliases)+';',
  'const categories='+JSON.stringify(index)+';',
  'const folders='+JSON.stringify(dirs)+';',
  'const listImages=p=>folders[p];',
  'const readAllFilePaths=listImages;',
  'const basename=p=>p.split("/").pop();',
  'const matchImageAndGetCategory=n=>categories[n];',
  'const safeReadTextSync=p=>file.readTextSync(p);',
  'export function legacyCategory(name){return categories[MATERIAL_ALIAS[name]||name];}',
  'let scanner;',
  'export async function legacyScan(groups, completed=[]){',
  '  if(!scanner) scanner=createScanner();',
  '  return scanner(groups,null,{onlyPathing:true,onlyCategory:false},completed);',
  '}',
  'function createScanner(){ const conflicts = new Set();',
  'const debugLog=false,holdX=1050,holdY=750,imageDelay=0,totalPageDistance='+distance+';',
  body,'return MaterialPath;','}'
].join('\n');
outputs.set('core/legacy-generated.js',Buffer.from(code));
if (!code.includes('completed.push(') || !code.includes('finally { lastCrop') ||
    /(?:\bfile\.(?!ReadImageMatSync|readTextSync)|globalThis|\bsettings\.|dispatcher\.|pathingScript\.)/.test(code)) throw Error('Unexpected host access');
// Validate the extracted function scope without invoking any game API.
new Function('const conflicts=new Set();\n'+body);

function parseRules(filename){
 const result=Object.create(null);
 for(const line of read('materialsCD/'+filename+'.txt').toString('utf8').replace(/^\uFEFF/,'').split(/\r?\n/)){
  if(!line.trim())continue;
  const m=line.match(/^\s*([^：:]+)[：:](.*)$/);if(!m)throw Error('Unknown CD rule: '+filename);
  const names=m[2].split(/[，,]/).map(x=>x.trim()).filter(Boolean);if(!names.length)continue;
  const kind=m[1].trim();let rule, match;
  if((match=kind.match(/^(\d+)小时$/)))rule={kind:'hours',hours:Number(match[1])};
  else if((match=kind.match(/^(\d+)次(\d+)点$/)))rule={kind:'reset',hour:Number(match[2]),days:Number(match[1])};
  else if((match=kind.match(/^(\d+)点$/)))rule={kind:'reset',hour:Number(match[1]),days:1};
  else if(kind==='即时刷新')rule={kind:'hours',hours:0};else throw Error('Unknown CD type '+kind);
  for(const name of names){if(Object.hasOwn(result,name)&&JSON.stringify(result[name])!==JSON.stringify(rule))throw Error('Conflicting rule '+name);result[name]=rule;}
 }
 return result;
}
const rules={localSpecialty:parseRules('采集'),monster:parseRules('掉落'),monsterNames:parseRules('怪物')};
const families=read('assets/Monster-Materials.txt').toString('utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim()).map(line=>{
 const m=line.match(/^\s*([^：:]+)[：:](.*)$/);if(!m)throw Error('Invalid family');
 return {name:m[1].trim(),materials:m[2].split(/[，,]/).map(x=>x.trim()).filter(Boolean)};
});
if(families.some(x=>x.materials.length!==3)||families.length<50||Object.keys(rules.localSpecialty).length<150||Object.keys(rules.monster).length<100)throw Error('Incomplete local data');
outputs.set('data/route-cooldown-rules.json',Buffer.from(JSON.stringify({schemaVersion:1,source:'Generated locally from installed 背包材料统计 2.77',rules},null,2)));
outputs.set('data/legacy-monster-families.json',Buffer.from(JSON.stringify({schemaVersion:1,source:'Generated locally from installed 背包材料统计 2.77',families},null,2)));
for(const [rel,data] of outputs){
 const target=path.resolve(root,rel);if(!target.startsWith(path.resolve(root)+path.sep))throw Error('Path outside local build');
 fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,data);
}
console.log('Local dependency generated: '+outputs.size+' files');
