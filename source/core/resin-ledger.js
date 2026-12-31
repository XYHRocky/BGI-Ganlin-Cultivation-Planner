import {serverDate} from './daily.js';
const valid=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
// Same UID/date/file as previous versions. Old used amounts include specials: conservatively
// retain them as original reservations on upgrade; never reinterpret them as fresh entitlement.
export function separateDailyLedger(file,uid,offset,now,budget,reserve=0){
 const date=serverDate(now,offset),path='record/joint-budget-'+uid+'.json';
 if(!valid(budget)||!valid(reserve))throw Error('原粹上限异常');
 let existing=file.IsFile(path)?JSON.parse(file.readTextSync(path)):null;
 if(existing&&(!/^\d{4}-\d{2}-\d{2}$/.test(existing.date)||existing.date>date||!valid(existing.used)||!valid(existing.pending??0)||!valid(existing.fragileUsed??0)||!valid(existing.fragilePending??0)||(existing.fragilePending??0)>(existing.fragileUsed??0)))throw Error('树脂记录异常');
 const prior=existing?.date!==date&&existing?.pending?existing:null;
 const same=existing?.date===date?existing:null;
 let state=same?.budgetMode==='separate-v1'?same:{date,budgetMode:'separate-v1',used:same?.used??0,pending:same?.pending??0,fragileUsed:same?.fragileUsed??0,fragilePending:same?.fragilePending??0,condensedUsed:0,condensedPending:0,credit:0,lastBalance:null};
 if(!valid(state.credit,60000)||!valid(state.condensedUsed)||!valid(state.condensedPending)||state.condensedPending>state.condensedUsed||state.lastBalance!=null&&!valid(state.lastBalance,200))throw Error('分项树脂账本异常');
 if(state.pending===0&&(state.fragilePending||state.condensedPending||state.tx))throw Error('树脂预算存在未结算事项');
 const write=async()=>{
  if(prior){const arch='record/joint-budget-'+uid+'-'+prior.date+'.json',value=JSON.stringify(prior);if(!file.IsFile(arch))await file.writeText(arch,value,false);if(file.readTextSync(arch)!==value)throw Error('上个服务器日挂账未能归档')}
  const text=JSON.stringify(state);await file.writeText(path,text,false);if(file.readTextSync(path)!==text)throw Error('树脂预算保存未确认');
 };
 const natural=()=>Math.max(0,budget-state.used-reserve);
 const api={separate:true,naturalRemaining:natural,remaining:()=>natural()+state.credit,pending:()=>state.pending,fragileRemaining:limit=>Math.max(0,limit-state.fragileUsed),
  // Credit is only a confirmed but unspent amount from our own single-item refill.
  // External decreases reduce it first; never infer new credit from regeneration.
  async observe(balance){
   if(!valid(balance,200)||state.pending)return;
   if(state.credit){const drop=state.lastBalance==null?0:Math.max(0,state.lastBalance-balance);state.credit=Math.min(balance,Math.max(0,state.credit-drop));state.lastBalance=balance;await write()}
  },
  async beginSplit({original=0,condensed=0,fragile=0,before,condensedBefore=null,fragileBefore=null,fragileLimit=0,refill=false}){
   if(state.pending)throw Error('树脂账本仍有挂账');
   if(!valid(original,60000)||!valid(condensed,999)||!valid(fragile,999)||!valid(before,200)||original>before||original>api.remaining())throw Error('树脂授权超限');
   if(condensed&&(!valid(condensedBefore,100)||condensed>condensedBefore)||fragile&&(!valid(fragileLimit,1000)||fragile>api.fragileRemaining(fragileLimit)||!valid(fragileBefore,99999)||fragile>fragileBefore))throw Error('道具授权超限');
   if(refill&&(original!==0||condensed!==0||fragile!==1||before>140))throw Error('仅允许一次补充一枚脆弱树脂');
   const units=original+(condensed+fragile)*60;if(!units)throw Error('空树脂授权');
   const credit=Math.min(state.credit,original),naturalUsed=original-credit;
   state.used+=naturalUsed;state.credit-=credit;state.pending=units;
   state.condensedUsed+=condensed;state.condensedPending=condensed;state.fragileUsed+=fragile;state.fragilePending=fragile;
   state.originalBefore=before;state.originalAfter=null;state.condensedBefore=condensedBefore;state.condensedAfter=null;state.fragileBefore=fragileBefore;state.fragileAfter=null;
   state.tx={original,condensed,fragile,credit,naturalUsed,refill,before};await write();
  },
  async finishSplit({original,condensed,fragile,after,condensedAfter=null,fragileAfter=null,refillVerified=false,settlement=null}={}){
   const tx=state.tx;if(!tx||!state.pending)throw Error('缺少树脂预留');
   state.originalAfter=after??null;state.condensedAfter=condensedAfter;state.fragileAfter=fragileAfter;
   if(!valid(original,tx.original)||!valid(condensed,tx.condensed)||!valid(fragile,tx.fragile)||!valid(after,200)||tx.refill&&(fragile!==0&&(!refillVerified||fragile!==1||after-tx.before<60||after-tx.before>62))) {await write();return false}
   const creditUsed=Math.min(tx.credit,original),naturalUsed=original-creditUsed;
   state.used-=tx.naturalUsed-naturalUsed;
   state.credit+=tx.credit-creditUsed+(tx.refill&&fragile===1?60:0);
   state.credit=Math.min(state.credit,after);
   state.lastBalance=after;state.settlement=settlement;
   state.condensedUsed-=tx.condensed-condensed;state.fragileUsed-=tx.fragile-fragile;state.pending=state.condensedPending=state.fragilePending=0;delete state.tx;
   await write();return true;
  }
 };
 return api;
}
