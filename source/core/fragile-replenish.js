// Only select a positively identified item; one consumption attempt and no repeated confirmation.
export async function refillOneFragile(io){
 let attempted=false;
 const pause=()=>io.wait(750);
 const exact=async(r,t)=>{const a=await io.words(r);return a.filter(x=>x.replace(/\s/g,'')===t).length===1};
 const title=[834,247,256,60], selected=[906,587,110,31], quick=[875,269,184,63], quantity=[915,540,93,81], first=[1131,732,126,96], confirm=[1121,709,136,96], obtain=[924,279,74,38];
 try{
  if(!(await io.openMap()))return {attempted};
  if(!(await io.templateClick('open_resin_supplement_pane_button',[900,25,880,50])))return {attempted};
  await pause();
  if(!await exact(title,'补充原粹树脂'))return {attempted};
  if(!(await io.templateClick('fragile_resin_in_supplement_pane',[644,378,620,192])))return {attempted};
  await pause();
  if(!await exact(title,'补充原粹树脂')||!await exact(selected,'脆弱树脂')||!await exact(first,'使用'))return {attempted};
  if(!await exact(selected,'脆弱树脂')||!await exact(first,'使用'))return {attempted};
  attempted=true; await io.click(first); await pause();
  if(await exact(quick,'快捷使用')){
    // Quantity must exactly equal 1 twice, no quantity adjustment or blind retry.
    const one=async()=> (await io.words(quantity)).join('').replace(/\s|：|:/g,'')==='使用数量1';
    if(!await one()||!await exact(confirm,'使用')||!await one())return {attempted};
    await io.click(confirm);await pause();
  }
  if(!await exact(obtain,'获得'))return {attempted};
  await io.dismiss();
  return {attempted,obtained:true};
 }finally{await io.home()}
}
