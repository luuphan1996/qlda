(function(root,factory){const model=factory();if(typeof module==='object'&&module.exports)module.exports=model;else root.PlanWizardModel=model;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const phases=[{code:'SETUP',title:'Setup / chuẩn bị'},{code:'PILOT',title:'Giai đoạn pilot'},{code:'ROLLOUT',title:'Thi công hàng loạt'},{code:'ACCEPTANCE',title:'Nghiệm thu'}];
  const relations={FS:'Bắt đầu sau khi công việc này kết thúc',SS:'Bắt đầu sau khi công việc này bắt đầu',FF:'Kết thúc sau khi công việc này kết thúc',SF:'Kết thúc sau khi công việc này bắt đầu'};
  const day=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')?Date.parse(value+'T00:00:00Z')/86400000:NaN;
  const date=value=>new Date(value*86400000).toISOString().slice(0,10);
  function normalizeNo(value){const text=String(value||'').trim();if(!/^[IVXLCDM]+$/i.test(text))return text;const v={I:1,V:5,X:10,L:50,C:100,D:500,M:1000};return String([...text.toUpperCase()].reduce((n,c,i,a)=>n+(v[c]<(v[a[i+1]]||0)?-v[c]:v[c]),0));}
  function fromItems(items=[]){
    const numbers=items.map(row=>normalizeNo(row.itemNo));
    const leaves=items.filter(row=>!numbers.some(no=>no.startsWith(normalizeNo(row.itemNo)+'.')));
    const leafKeys=new Set(leaves.map(row=>row.clientKey||row.id));
    if(leaves.some(row=>(row.predecessorKey||row.predecessorId)&&!leafKeys.has(row.predecessorKey||row.predecessorId)))throw Error('Kế hoạch này có quan hệ với dòng tổng hợp. Vui lòng dùng bảng kế hoạch để giữ nguyên các quan hệ đó.');
    let phase='SETUP';const phaseByKey=new Map();
    for(const row of items){if(phases.some(p=>p.code===row.milestoneStage))phase=row.milestoneStage;phaseByKey.set(row.clientKey||row.id,phase);}
    return leaves.map(row=>({...row,key:row.clientKey||row.id,phase:phaseByKey.get(row.clientKey||row.id)||'SETUP',name:row.content||'',milestone:row.milestoneStage==='MILESTONE',predecessor:row.predecessorKey||row.predecessorId||'',relation:row.dependencyType||'FS',offset:Number(row.lagDays||0),kind:row.workKind||'wbs'}));
  }
  function validate(rows,{pilot,complete=false,phase:onlyPhase}={}){
    const errors=[];const byKey=new Map(rows.map(row=>[row.key,row]));
    if(complete&&pilot===null)errors.push('Chọn Có hoặc Không cho giai đoạn pilot.');
    if(complete)for(const phase of phases){if(phase.code==='PILOT'&&!pilot)continue;if(!rows.some(row=>row.phase===phase.code&&!row.milestone))errors.push(phase.title+': thêm ít nhất một công việc.');}
    for(const row of rows.filter(row=>!onlyPhase||row.phase===onlyPhase)){const name=row.name.trim()||'Công việc chưa có tên';if(!row.name.trim())errors.push('Nhập tên cho công việc.');
      if(!Number.isFinite(day(row.startDate))||!Number.isFinite(day(row.endDate)))errors.push(name+': nhập đủ ngày bắt đầu và kết thúc.');
      else if(row.endDate<row.startDate)errors.push(name+': ngày kết thúc phải từ ngày bắt đầu trở đi.');
      if(row.milestone&&row.startDate!==row.endDate)errors.push(name+': mốc chỉ có một ngày.');
      if(!Number.isInteger(row.offset)||Math.abs(row.offset)>365)errors.push(name+': số ngày chờ phải là số nguyên từ 0 đến 365.');
      if(!relations[row.relation])errors.push(name+': chọn lại cách liên hệ với công việc khác.');
      const seen=new Set([row.key]);let current=row;
      while(current.predecessor){if(seen.has(current.predecessor)){errors.push(name+': quan hệ đang quay vòng, hãy chọn công việc khác.');break;}seen.add(current.predecessor);current=byKey.get(current.predecessor);if(!current){errors.push(name+': công việc được chọn làm căn cứ không còn tồn tại.');break;}}
      const pred=byKey.get(row.predecessor);if(pred&&Number.isFinite(day(pred.endDate))&&Number.isFinite(day(row.startDate))){const anchor=['FS','FF'].includes(row.relation)?day(pred.endDate):day(pred.startDate);const actual=['FS','SS'].includes(row.relation)?day(row.startDate):day(row.endDate);if(actual<anchor+row.offset)errors.push(name+': ngày chưa phù hợp với quan hệ đã chọn. Bấm “Tính ngày theo quan hệ” hoặc sửa ngày.');}
    }return [...new Set(errors)];
  }
  function reschedule(rows,key){
    const errors=validate(rows).filter(text=>/quay vòng|không còn tồn tại/.test(text));if(errors.length)throw Error(errors.join(' '));
    const working=rows.map(row=>({...row}));const byKey=new Map(working.map(row=>[row.key,row]));const changed=[];const visited=new Set();
    function visit(id){if(visited.has(id))return;visited.add(id);const row=byKey.get(id);if(!row)return;const pred=byKey.get(row.predecessor);if(pred){visit(pred.key);const duration=row.milestone?1:day(row.endDate)-day(row.startDate)+1;if(!Number.isFinite(duration)||duration<1||!Number.isFinite(day(pred.endDate)))throw Error('Nhập đủ ngày cho công việc và công việc được chọn làm căn cứ trước.');const anchor=['FS','FF'].includes(row.relation)?day(pred.endDate):day(pred.startDate);const target=anchor+row.offset+(row.relation==='FS'?1:0);const start=['FS','SS'].includes(row.relation)?target:target-duration+1;const end=start+duration-1;if(row.startDate!==date(start)||row.endDate!==date(end))changed.push(row.name||'Công việc');row.startDate=date(start);row.endDate=date(end);}}
    visit(key);let queue=[key];while(queue.length){const next=queue.shift();for(const row of rows.filter(row=>row.predecessor===next)){visit(row.key);queue.push(row.key);}}for(const row of rows){const updated=byKey.get(row.key);row.startDate=updated.startDate;row.endDate=updated.endDate;}return changed;
  }
  function buildItems(rows,{pilot=false}={}){
    const items=[];const roman=['I','II','III','IV'];
    phases.forEach((phase,index)=>{if(phase.code==='PILOT'&&!pilot)return;const group=rows.filter(row=>row.phase===phase.code);if(!group.length)return;const starts=group.map(row=>row.startDate).filter(Boolean).sort();const ends=group.map(row=>row.endDate).filter(Boolean).sort();const base={startDate:starts[0]||'',endDate:ends.at(-1)||'',milestoneStage:phase.code,workKind:'external'};
      items.push({...base,clientKey:'phase-'+phase.code,itemNo:roman[index],content:phase.title});items.push({...base,clientKey:'group-'+phase.code,itemNo:String(index+1),content:phase.title});
      group.forEach((row,i)=>items.push({clientKey:row.key,itemNo:`${index+1}.${i+1}`,content:row.name.trim(),startDate:row.startDate,endDate:row.endDate,milestoneStage:row.milestone?'MILESTONE':phase.code,workKind:row.milestone?'external':row.kind,wbsReference:row.wbsReference||'Không gắn WBS',predecessorKey:row.predecessor||'',dependencyType:row.relation||'FS',lagDays:row.predecessor?row.offset:0}));
    });return items;
  }
  return {phases,relations,fromItems,validate,reschedule,buildItems};
});
