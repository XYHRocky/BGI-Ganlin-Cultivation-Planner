import {createInterface} from 'node:readline';
import {command} from './cli.mjs';
const methods=['mode-read','mode-diff','candidate','mode-schema','doctor','list','read','schema','example','materials','progress','validate','diff','undo-preview'];
if(process.argv.includes('--allow-plan-write'))methods.push('apply','undo','mode-apply');
function route(method,p){
  if(method==='initialize')return {protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(p.protocolVersion)?p.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'bgi-cultivation',version:'1.0.0'}};
  if(method==='ping')return {};
  if(method==='tools/list')return {tools:methods.map(name=>({name,description:'BGI 养成计划 '+name+'。写入需退出 BGI、用户确认和对应预览码。',inputSchema:{type:'object',properties:{key:{type:'string'},name:{type:'string'},rev:{type:'integer'},plan:{type:'object'},confirm:{type:'string'}},additionalProperties:false},annotations:{readOnlyHint:!['apply','undo','mode-apply'].includes(name)}}))};
  if(method!=='tools/call'||!methods.includes(p.name))throw Error('未知工具');
  try{return {content:[{type:'text',text:JSON.stringify(command(p.name,p.arguments||{}))}]}}
  catch(e){return {isError:true,content:[{type:'text',text:e.code?'本机文件状态异常':e.message}]}}
}
for await(const line of createInterface({input:process.stdin})){
  let id=null;
  try{const req=JSON.parse(line);if(req.id==null)continue;id=req.id;console.log(JSON.stringify({jsonrpc:'2.0',id,result:route(req.method,req.params??{})}))}
  catch{console.log(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32601,message:'请求或方法不受支持'}}))}
}
