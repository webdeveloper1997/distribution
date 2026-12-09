// Run through the Playwright browser tool against scripts/preview-test.mjs's local harness.
async (page) => {
 const context=await page.context().browser().newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const qa=await context.newPage();
 const assert=(value,message)=>{if(!value)throw Error(message);};
 try{
  // A separate browser context preserves all existing browser drafts and records.
  await qa.addInitScript(()=>{const visible=new EventTarget();Object.assign(visible,{width:390,height:380,offsetTop:0,offsetLeft:0});window.__qaViewport=visible;Object.defineProperty(window,'visualViewport',{configurable:true,value:visible});});
  await qa.goto('http://127.0.0.1:4173/prior.html');
  await qa.getByRole('link',{name:'Open Recovery'}).click();
  await qa.getByRole('button',{name:'Daily sales',exact:true}).click();
  await qa.getByRole('button',{name:'New daily sales report',exact:true}).click();
  const next=()=>qa.getByRole('button',{name:'Next',exact:true}).click();
  const fill=async(label,value)=>{await qa.getByLabel(label,{exact:true}).fill(value);const fit=await qa.evaluate(()=>{const f=document.querySelector('#dsr-field').getBoundingClientRect(),n=document.querySelector('.dsr-next').getBoundingClientRect();return f.bottom<=n.top&&n.bottom<=visualViewport.offsetTop+visualViewport.height+1;});assert(fit,`Field or Next obscured: ${label}`);};
  await next();await fill('Salesman name','Mobile QA');await next();await fill('Route name','G-10 / G-11');await next();
  await qa.getByRole('button',{name:'Add retailer',exact:true}).click();
  await next();await qa.getByText('Enter the retailer name.',{exact:true}).waitFor();
  await fill('Retailer name','نئی آٹو شاپ');await next();await fill('Goods delivered (optional)','12 bottles oil, 2 cartons');
  await qa.locator('.dsr-wizard').screenshot({path:'.playwright-mcp/dsr-wizard-keyboard.png'});
  const fit=await qa.evaluate(()=>{const field=document.querySelector('#dsr-field').getBoundingClientRect(),next=document.querySelector('.dsr-next').getBoundingClientRect();return {fieldBottom:field.bottom,nextTop:next.top,nextBottom:next.bottom,visible:visualViewport.height,scroll:document.querySelector('.dsr-wizard-body').scrollTop};});
  assert(fit.fieldBottom<=fit.nextTop&&fit.nextBottom<=fit.visible,'Field or Next button obscured by keyboard');assert(fit.scroll===0,'Field requires scrolling');
  await qa.evaluate(()=>{Object.assign(window.__qaViewport,{height:350,offsetTop:30});window.__qaViewport.dispatchEvent(new Event('resize'));window.__qaViewport.dispatchEvent(new Event('scroll'));});
  await qa.waitForFunction(()=>Math.abs(document.querySelector('.dsr-wizard-viewport').getBoundingClientRect().top-30)<1);
  const moved=await qa.evaluate(()=>{const panel=document.querySelector('.dsr-wizard-viewport').getBoundingClientRect(),button=document.querySelector('.dsr-next').getBoundingClientRect();return {top:panel.top,height:panel.height,bottom:button.bottom};});
  assert(moved.height===350&&moved.bottom<=380,'Keyboard resize/scroll did not reposition wizard');
  await next();await fill('Bill amount (Rs)','10000');await next();await fill('Physical cash received (Rs)','5000');await next();await fill('Online received (Rs)','2000');
  await qa.reload();await qa.getByLabel('Online received (Rs)',{exact:true}).waitFor();assert(await qa.getByLabel('Online received (Rs)',{exact:true}).inputValue()==='2000','Draft lost on reload');
  await qa.evaluate(()=>history.back());await qa.getByLabel('Physical cash received (Rs)',{exact:true}).waitFor();assert(await qa.getByLabel('Physical cash received (Rs)',{exact:true}).inputValue()==='5000','Back lost previous field');
  await next();await next();await fill('Remaining balance (optional) (Rs)','8000');await next();
  await qa.getByRole('button',{name:'Save & add another',exact:true}).click();await fill('Retailer name','QA recovery-only shop');await next();await next();await next();await fill('Physical cash received (Rs)','1000');await next();await next();await next();
  await qa.getByRole('button',{name:'Save retailer',exact:true}).click();await qa.getByRole('button',{name:'Add retailer',exact:true}).waitFor();
  await next();await fill('Expenses paid from cash (Rs)','600');await next();await fill('Expense details','Lunch');await next();await fill('Physical cash handed over (Rs)','6000');await next();await qa.getByRole('button',{name:'Submit daily sales report',exact:true}).waitFor();
  const review=await qa.locator('.dsr-wizard-body').innerText();assert(!/deposited|transferred/i.test(review),'Removed transfer option remains');assert(review.includes('Rs 8,000'),'Collection totals incorrect');assert(review.includes('-600'),'Negative remaining cash is missing');
  assert(await qa.evaluate(()=>!!window.__qaStore),'Not the isolated QA store');
  await qa.getByRole('button',{name:'Submit daily sales report',exact:true}).click();await qa.getByRole('img').waitFor();
  const saved=await qa.evaluate(()=>({report:window.__qaStore.dailySalesReports[0],entries:window.__qaStore.entries.length}));assert(saved.entries===0,'DSR changed account entries');assert(!('deposited' in saved.report),'New report retained removed transfer field');assert(saved.report.handedOver===600000,'Wrong handover');assert(saved.report.rows.length===2,'Missing retailer');
  await qa.reload();await qa.getByRole('img').waitFor();
  await qa.getByText('View report details as text',{exact:true}).click();const text=await qa.locator('.dsr-view').innerText();assert(!/deposited|transferred/i.test(text),'New report still shows cash-transfer line');assert(text.includes('-600'),'Saved negative balance missing after reload');
  await qa.getByRole('button',{name:'All reports',exact:true}).click();await qa.getByRole('button',{name:'New daily sales report',exact:true}).waitFor();await qa.evaluate(()=>history.back());await qa.getByRole('button',{name:'New retailer',exact:true}).waitFor();await qa.evaluate(()=>history.back());await qa.getByText('Press Back again to leave',{exact:true}).waitFor();
  return {fit,keyboardResize:moved,reloadAndBackPreserveDraft:true,saveAndAddAnother:true,retailers:saved.report.rows.length,receivedRupees:8000,cashHandedOverRupees:saved.report.handedOver/100,removedTransfer:true,noAccountWrites:saved.entries===0,excessExpensesAndHandoverAccepted:true,negativeBalancePersistsAfterReload:true,noCompletedStepHistory:true};
 }finally{await context.close();}
}
