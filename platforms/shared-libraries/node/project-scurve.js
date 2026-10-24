(function(root) {
 const num=(v)=>Number.isFinite(Number(v))?Number(v):0;
 const round=(v)=>Math.round(v*10000)/10000;
 const date=(v)=>{const s=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))?s:'';};
 const todayVN=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
 function dates(from,to){if(!date(from)||!date(to)||from>to)return[];const days=Math.round((Date.parse(to)-Date.parse(from))/86400000);if(days>7300)return[];return Array.from({length:days+1},(_,i)=>new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10));}
 function planAt(start,end,day,holidays=[]){if(!start||!end||end<start)return null;if(day<start)return 0;if(day>=end)return 100;const work=dates(start,end).filter(d=>new Date(d).getUTCDay()!==0&&!holidays.includes(d));return work.length?work.filter(d=>d<=day).length/work.length*100:0;}
 function progress({tasks=[],production=[],project={},holidays=[],asOf=todayVN()}={}){
  const items=tasks.map(t=>({id:t.id,name:[t.workType,t.workContent].filter((v,i,a)=>v&&a.indexOf(v)===i).join(' — ')||t.name||'Chưa đặt tên',owner:t.assignee||'',unit:t.volumeUnit||'',baseline:num(t.baselineVolume??t.workVolume),weight:Math.max(num(t.weight),0),start:date(t.startDate),end:date(t.endDate),excluded:['rework','external'].includes(t.taskKind)||t.status==='cancelled',status:t.status,events:production.filter(r=>r.taskId===t.id&&date(r.workDate)).map(r=>({date:date(r.workDate),quantity:num(r.quantity)}))}));
  const calendarById=new Map(items.map(t=>[t.id,dates(t.start,t.end).filter(d=>new Date(d).getUTCDay()!==0&&!holidays.includes(d))]));
  const relevant=items.filter(t=>!t.excluded);const weight=relevant.reduce((s,t)=>s+t.weight,0);
  const starts=[date(project.start_date||project.startDate),...items.map(t=>t.start),...production.map(r=>date(r.workDate))].filter(Boolean).sort();
  const ends=[date(project.end_date||project.endDate),...items.map(t=>t.end),asOf].filter(Boolean).sort();
  const timeline=dates(starts[0],ends.at(-1));
  const snapshot=(day)=>items.map(t=>{
   const workDays=calendarById.get(t.id)||[];
   let low=0,high=workDays.length;
   while(low<high){const mid=(low+high)>>1;if(workDays[mid]<=day)low=mid+1;else high=mid;}
   const plannedPercent=!t.start||!t.end||t.end<t.start?null:day<t.start?0:day>=t.end?100:workDays.length?low/workDays.length*100:0;
   const actualQuantity=day>asOf?null:t.events.filter(r=>r.date<=day).reduce((s,r)=>s+r.quantity,0);
   const actualPercent=actualQuantity===null||t.baseline<=0?null:Math.min(100,actualQuantity/t.baseline*100);
   const missing=[!t.start&&'Thiếu ngày bắt đầu',!t.end&&'Thiếu hạn',t.start&&t.end<t.start&&'Ngày kế hoạch không hợp lệ',t.baseline<=0&&'Thiếu khối lượng gốc',!t.unit&&'Thiếu đơn vị',!t.owner&&'Thiếu người phụ trách',!t.weight&&!t.excluded&&'Thiếu trọng số',!t.events.length&&'Chưa có sản lượng theo ngày'].filter(Boolean);
   return {...t,events:undefined,plannedPercent:plannedPercent===null?null:round(plannedPercent),actualPercent:actualPercent===null?null:round(actualPercent),plannedQuantity:plannedPercent===null||t.baseline<=0?null:round(t.baseline*plannedPercent/100),actualQuantity:actualQuantity===null?null:round(actualQuantity),variance:plannedPercent===null||actualPercent===null?null:round(actualPercent-plannedPercent),contribution:t.excluded||!weight||actualPercent===null?null:round(actualPercent*t.weight/weight),missing};
  });
  const series=timeline.map(day=>{const rows=snapshot(day).filter(t=>!t.excluded&&t.weight>0);const aggregate=key=>!weight||rows.some(t=>t[key]===null)?null:round(rows.reduce((sum,t)=>sum+t[key]*t.weight,0)/weight);return {date:day,plannedProgress:aggregate('plannedPercent'),actualProgress:day>asOf?null:aggregate('actualPercent')};});
  return {asOf,start:timeline[0]||'',end:timeline.at(-1)||'',weightTotal:weight,items,series,issues:[!items.length&&'Chưa có công việc',!weight&&'Chưa có trọng số để tổng hợp',Math.abs(weight-100)>0.01&&weight>0&&`Tổng trọng số ${weight}%; đường tổng được chuẩn hóa theo tổng trọng số`,!timeline.length&&'Thiếu khoảng ngày hợp lệ (tối đa 20 năm)'].filter(Boolean),snapshot};
 }
 function costs({store={},asOf=todayVN(),versionId=''}={}){
  const versions=store.estimateVersions||[];const active=versionId||store.activeEstimateVersionId||versions.find(v=>v.isActive)?.id||versions[0]?.id||'';
  const raw=(store.estimateRows||[]).filter(r=>!active||r.versionId===active||(!r.versionId&&versions.length<=1));
  const items=raw.map(r=>{const parent=r.level==='section'||raw.some(child=>child.id!==r.id&&r.stt&&String(child.stt||'').startsWith(`${r.stt}.`));return {id:r.id,name:r.content||r.stt||r.id,code:r.stt||'',parent,budget:num(r.amount??num(r.quantity)*num(r.unitPrice)),start:date(r.startDate||r.fromDate),end:date(r.endDate||r.toDate),actual:0,pending:0,undated:0,entries:[],missing:[]};});
  const byId=new Map(items.map(i=>[i.id,i]));const unmatched=[];
  const groups={salary:'Nhân công',equipment:'Thiết bị',leader:'Công tác phí',payments:'Thanh toán'};
  Object.entries(groups).forEach(([key,label])=>(store[key]||[]).forEach(record=>{
   const recognized=['approved','admin_approved','paid','done'].includes(record.status)||(key==='equipment'&&record.source==='external_equipment');
   if(['rejected','cancelled','deleted'].includes(record.status))return;
   const lines=record.lines?.length?record.lines:[{amount:record.amount}];
   lines.forEach((line,index)=>{const amount=num(line.amount??num(line.quantity)*num(line.unitPrice));if(!amount)return;
    const dated=date(line.workDate||line.date||record.workDate||record.date||record.paymentDate||record.approvedAt||record.paidAt);
    const entry={id:record.id,line:index+1,group:label,title:record.title||line.content||label,status:record.status,date:dated,amount,recognized,estimateRowId:line.estimateRowId||'',dateBasis:(line.workDate||line.date||record.workDate||record.date||record.paymentDate)?'Ngày nghiệp vụ':(record.approvedAt||record.paidAt)?'Ngày duyệt/thanh toán':'Chưa có ngày'};
    const target=byId.get(entry.estimateRowId);
    if(!target){unmatched.push(entry);return;}
    target.entries.push(entry);
    if(!recognized){target.pending+=amount;return;}
    if(!dated){target.undated+=amount;return;}
    if(dated<=asOf)target.actual+=amount;
   });
  }));
  items.forEach(i=>{i.variance=round(i.actual-i.budget);i.missing=[(!i.start||!i.end||i.end<i.start)&&'Chưa phân kỳ ngân sách theo ngày',i.undated!==0&&'Có khoản ghi nhận thiếu ngày',i.parent&&i.entries.length>0&&'Khoản chi gắn mục cha; cần phân bổ xuống mục con'].filter(Boolean);});
  const leaf=items.filter(i=>!i.parent);const budget=leaf.reduce((s,i)=>s+i.budget,0);
  const allEvents=items.flatMap(i=>i.entries);const starts=[...leaf.map(i=>i.start),...allEvents.map(e=>e.date)].filter(Boolean).sort();const ends=[...leaf.map(i=>i.end),asOf].filter(Boolean).sort();
  const series=dates(starts[0],ends.at(-1)).map(day=>({date:day,plannedProgress:leaf.length&&leaf.every(i=>i.start&&i.end&&i.end>=i.start)?round(leaf.reduce((sum,i)=>{const elapsed=day<i.start?0:day>=i.end?1:(Date.parse(day)-Date.parse(i.start)+86400000)/(Date.parse(i.end)-Date.parse(i.start)+86400000);return sum+i.budget*elapsed;},0)):null,actualProgress:day>asOf?null:round(allEvents.filter(e=>e.recognized&&e.date&&e.date<=day).reduce((s,e)=>s+e.amount,0))}));
  return {asOf,versionId:active,versions,items,unmatched,budget,actual:items.reduce((s,i)=>s+i.actual,0),undated:items.reduce((s,i)=>s+i.undated,0),pending:items.reduce((s,i)=>s+i.pending,0),series};
 }
 const api={progress,costs,todayVN};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.QldaSCurve=api;
})(typeof window!=='undefined'?window:globalThis);
