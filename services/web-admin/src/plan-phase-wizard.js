(function(){
  'use strict';
  const M=window.PlanWizardModel;
  const e=value=>escapeHtml(String(value??''));
  let state=null,host=null;
  const autoOpened=new Set();
  function allRows(){return state.rows;}
  function message(text){const node=host?.querySelector('[data-pw-status]');if(node){node.textContent=text;node.focus();}}
  function open({automatic=false}={}){
    if(host||!selectedProjectId||!canEditConstructionPlan())return;
    const project=getSelectedProject(),plan=currentConstructionPlan();
    if(plan&&plan.status!=='draft'){Toast.info('Tạo phiên bản điều chỉnh để sửa kế hoạch đã duyệt.');return;}
    if(automatic&&(plan||autoOpened.has(selectedProjectId)))return;
    if(automatic)autoOpened.add(selectedProjectId);
    try{
      readConstructionRows();
      const rows=M.fromItems(constructionDraftItems);
      state={projectName:project?.name||'Dự án',projectId:selectedProjectId,versionId:plan?.id||'',title:plan?.title||'Kế hoạch dự án '+(project?.projectCode||project?.name||''),rows,step:0,maxStep:0,pilot:rows.some(row=>row.phase==='PILOT')?true:rows.some(row=>['ROLLOUT','ACCEPTANCE'].includes(row.phase))?false:null,start:project?.startDate||'',end:project?.endDate||'',dirty:false,saving:false};
      host=document.createElement('div');host.id='planPhaseWizard';host.className='app-modal-overlay phase-wizard-overlay';host.innerHTML='<section class="app-modal-card phase-wizard-card" role="dialog" aria-modal="true" aria-labelledby="phaseWizardTitle"></section>';document.body.append(host);
      host.addEventListener('click',click);host.addEventListener('input',input);host.addEventListener('change',change);host.addEventListener('keydown',keyDown);render();host.querySelector('[data-pw-close]')?.focus();
    }catch(error){Toast.error(error.message);}
  }
  function close(){if(state?.saving)return;if(state?.dirty&&!confirm('Các thay đổi chưa được lưu. Đóng màn hình này?'))return;host?.remove();host=null;state=null;document.querySelector('#constructionWizardBtn')?.focus();}
  function render(){
    if(!host)return;const phase=M.phases[state.step],review=state.step===4;
    const body=review?reviewMarkup():phaseMarkup(phase);
    host.querySelector('.phase-wizard-card').innerHTML=`<header class="app-modal-head"><div><p class="eyebrow">${e(state.projectName)}</p><h4 id="phaseWizardTitle">Lập kế hoạch từng bước</h4></div><button class="ghost-button" type="button" data-pw-close>Đóng</button></header>
      <nav class="pw-steps" aria-label="Các giai đoạn lập kế hoạch">${[...M.phases.map(p=>p.title),'Xem lại và lưu'].map((title,index)=>`<button type="button" data-pw-step="${index}" ${index>state.maxStep?'disabled':''} ${index===state.step?'aria-current="step"':''}><span>${index+1}</span>${e(title)}</button>`).join('')}</nav>
      <div class="app-modal-body pw-body"><p class="pw-instruction">${review?'Kiểm tra nội dung và ngày. Lưu bản nháp xong, thêm công việc thực hiện từ từng dòng kế hoạch.':'Nhập tên và ngày cho công việc trong giai đoạn này. Có thể dán nhiều tên cùng lúc, mỗi dòng một công việc.'}</p>${body}<p class="form-error" data-pw-status role="alert" tabindex="-1"></p></div>
      <footer class="app-modal-foot"><button type="button" class="ghost-button" data-pw-back ${state.step===0||state.saving?'disabled':''}>Quay lại</button><button type="button" class="ghost-button" data-pw-save ${state.saving?'disabled':''}>${state.saving?'Đang lưu…':'Lưu nháp để làm tiếp'}</button><button type="button" class="primary-button" ${review?'data-pw-finish':'data-pw-next'} ${state.saving?'disabled':''}>${review?'Lưu và xem kế hoạch':'Tiếp tục'}</button></footer>`;
    if(state.saving)host.querySelectorAll('input,select,textarea,button').forEach(node=>node.disabled=true);
  }
  function phaseMarkup(phase){
    const pilot=phase.code==='PILOT';
    const choices=pilot?`<label class="modal-field pw-pilot"><span>Dự án này có giai đoạn pilot không?</span><select data-pw-pilot><option value="" ${state.pilot===null?'selected':''}>Chọn Có hoặc Không</option><option value="yes" ${state.pilot===true?'selected':''}>Có · Thực hiện pilot trước khi thi công hàng loạt</option><option value="no" ${state.pilot===false?'selected':''}>Không · Bỏ qua pilot</option></select></label>`:'';
    if(pilot&&state.pilot!==true)return `<h3>${e(phase.title)}</h3>${choices}<p>${state.pilot===false?'Giai đoạn pilot sẽ được bỏ qua. Bấm Tiếp tục để lập kế hoạch thi công hàng loạt.':'Chọn Có để nhập công việc pilot hoặc Không để sang giai đoạn kế tiếp.'}</p>`;
    const rows=allRows().filter(row=>row.phase===phase.code);
    return `<h3>${e(phase.title)}</h3>${choices}<div class="pw-quick-add"><label class="modal-field"><span>Thêm nhanh công việc · mỗi dòng một tên</span><textarea data-pw-bulk rows="3" placeholder="${e(({SETUP:'Khảo sát hiện trạng\nChuẩn bị hồ sơ và thiết bị',PILOT:'Chạy thử quy trình\nĐánh giá kết quả pilot',ROLLOUT:'Scan hồ sơ\nKiểm tra chất lượng\nNhập dữ liệu',ACCEPTANCE:'Đối soát khối lượng\nBàn giao dữ liệu\nHoàn thiện biên bản nghiệm thu'})[phase.code])}"></textarea></label><div class="pw-add-actions"><button type="button" class="primary-button" data-pw-add>Thêm các công việc</button><button type="button" class="ghost-button" data-pw-milestone>+ Mốc riêng của dự án</button></div></div><div class="pw-work-list">${rows.map(rowMarkup).join('')||'<p class="pw-empty">Chưa có công việc. Nhập tên ở trên và bấm Thêm các công việc.</p>'}</div>`;
  }
  function rowMarkup(row){const others=allRows().filter(other=>other.key!==row.key);
    return `<article class="pw-work-card" data-pw-row="${e(row.key)}"><div class="pw-row-head"><strong>${row.milestone?'Mốc của dự án':'Công việc'}</strong><button type="button" class="ghost-button" data-pw-remove>Xóa</button></div><label class="modal-field"><span>${row.milestone?'Tên mốc':'Tên công việc'}</span><input data-pw-field="name" value="${e(row.name)}" maxlength="500" placeholder="Nhập tên dễ hiểu"></label><div class="pw-date-grid"><label class="modal-field"><span>${row.milestone?'Ngày đạt mốc':'Ngày bắt đầu'}</span><input type="date" data-pw-field="startDate" value="${e(row.startDate)}"></label>${row.milestone?'':`<label class="modal-field"><span>Ngày kết thúc</span><input type="date" data-pw-field="endDate" value="${e(row.endDate)}"></label><label class="modal-field"><span>Loại công việc</span><select data-pw-field="kind"><option value="wbs" ${row.kind==='wbs'?'selected':''}>Công việc có sản lượng / khối lượng</option><option value="external" ${row.kind==='external'?'selected':''}>Chuẩn bị, hỗ trợ hoặc bàn giao</option></select></label>`}</div>
      <fieldset class="pw-dependency"><legend>Liên hệ với công việc khác (nếu có)</legend><label class="modal-field"><span>Chọn công việc làm căn cứ</span><select data-pw-field="predecessor"><option value="">Không phụ thuộc · tự chọn ngày</option>${others.map(other=>`<option value="${e(other.key)}" ${row.predecessor===other.key?'selected':''}>${e(other.name||'Chưa có tên')} · ${e(M.phases.find(p=>p.code===other.phase)?.title)}</option>`).join('')}</select></label>${row.predecessor?`<div class="pw-relation-grid"><label class="modal-field"><span>Cách liên hệ</span><select data-pw-field="relation">${Object.entries(M.relations).map(([value,label])=>`<option value="${value}" ${row.relation===value?'selected':''}>${e(label)}</option>`).join('')}</select></label><label class="modal-field"><span>Số ngày chờ (0 = không chờ thêm)</span><input type="number" min="0" max="365" step="1" data-pw-field="days" value="${Math.abs(row.offset)}"></label><label class="modal-field"><span>Chiều thời gian</span><select data-pw-field="direction"><option value="after" ${(row.direction|| (row.offset<0?'before':'after'))==='after'?'selected':''}>Sau</option><option value="before" ${(row.direction|| (row.offset<0?'before':'after'))==='before'?'selected':''}>Trước</option></select></label></div><p class="modal-hint">${e(relationText(row))}. Với “bắt đầu sau khi kết thúc”, không chờ thêm nghĩa là bắt đầu ngày kế tiếp.</p><button class="ghost-button" type="button" data-pw-calculate>Tính ngày theo quan hệ</button>`:''}</fieldset></article>`;
  }
  function relationText(row){if(!row.predecessor)return 'Tự chọn ngày';const pred=allRows().find(other=>other.key===row.predecessor);const ends=['FS','FF'].includes(row.relation)?'kết thúc':'bắt đầu';const action=['FS','SS'].includes(row.relation)?'Bắt đầu':'Kết thúc';if(row.offset===0)return `${action} sau khi “${pred?.name||'Công việc chưa có tên'}” ${ends}${row.relation==='FS'?' · ngày kế tiếp':' · không chờ thêm'}`;return `${action} ${row.offset<0?'sớm hơn mốc':'sau mốc'} “${pred?.name||'Công việc chưa có tên'}” ${ends}, ${row.offset<0?'sớm hơn':'chờ thêm'} ${Math.abs(row.offset)} ngày`;}
  function reviewMarkup(){
    const rows=allRows(),dates=rows.flatMap(row=>[row.startDate,row.endDate]).filter(Boolean).sort();
    return `<h3>Xem lại toàn bộ kế hoạch</h3><div class="pw-review-summary"><strong>${rows.filter(row=>!row.milestone).length} công việc</strong><span>${rows.filter(row=>row.milestone).length} mốc riêng</span><span>${e(formatDate(dates[0]))} → ${e(formatDate(dates.at(-1)))}</span></div>
      <div class="pw-review-scroll" role="region" aria-label="Bảng xem lại kế hoạch có thể cuộn" tabindex="0"><table class="pw-review-table"><thead><tr><th>Công việc / mốc</th><th>Bắt đầu</th><th>Kết thúc</th><th>Số ngày</th><th>Liên hệ với công việc khác</th></tr></thead><tbody>${M.phases.filter(phase=>phase.code!=='PILOT'||state.pilot).map(phase=>`<tr class="pw-review-stage"><th colspan="5"><div><strong>${e(phase.title)}</strong><button class="ghost-button" type="button" data-pw-step="${M.phases.indexOf(phase)}">Sửa giai đoạn</button></div></th></tr>${rows.filter(row=>row.phase===phase.code).map(row=>`<tr><td><strong>${e(row.name||'Chưa có tên')}</strong>${row.milestone?'<small>Mốc riêng của dự án</small>':''}</td><td>${e(formatDate(row.startDate))}</td><td>${e(formatDate(row.endDate))}</td><td>${row.milestone?'Mốc':Math.max(1,Math.round((Date.parse(row.endDate)-Date.parse(row.startDate))/86400000)+1)}</td><td>${e(relationText(row))}</td></tr>`).join('')}`).join('')}</tbody></table></div><p class="modal-hint">Lưu bản nháp xong, thêm công việc thực hiện từ từng dòng kế hoạch. Kế hoạch vẫn đi qua quy trình gửi duyệt.</p>`;
  }

  function rowFor(node){const key=node.closest('[data-pw-row]')?.dataset.pwRow;return state.rows.find(row=>row.key===key);}
  function input(event){const node=event.target,field=node.dataset.pwField,row=rowFor(node);if(!row||!field)return;state.dirty=true;
    if(field==='days')row.offset=Number(node.value)*((row.direction||(row.offset<0?'before':'after'))==='before'?-1:1);
    else if(field==='direction'){row.direction=node.value;row.offset=Math.abs(row.offset)*(node.value==='before'?-1:1);}
    else row[field]=node.value;
    if(row.milestone&&field==='startDate')row.endDate=row.startDate;
  }
  function change(event){
    if(event.target.matches('[data-pw-pilot]')){const value=event.target.value;if(value==='no'&&state.rows.some(row=>row.phase==='PILOT')){if(!confirm('Bỏ pilot sẽ xóa các công việc pilot khỏi bản nháp đang nhập. Tiếp tục?')){render();return;}const keys=new Set(state.rows.filter(row=>row.phase==='PILOT').map(row=>row.key));if(state.rows.some(row=>row.phase!=='PILOT'&&keys.has(row.predecessor))){render();message('Có công việc giai đoạn khác phụ thuộc pilot. Hãy bỏ quan hệ đó trước khi bỏ pilot.');return;}state.rows=state.rows.filter(row=>row.phase!=='PILOT');}state.pilot=value===''?null:value==='yes';state.dirty=true;render();return;}
    if(event.target.dataset.pwField){
      const row=rowFor(event.target);
      if(event.target.dataset.pwField==='predecessor' && row)event.target.closest('[data-pw-row]').outerHTML=rowMarkup(row);
      else {
        host.querySelectorAll('[data-pw-field="predecessor"] option').forEach(option=>{const other=state.rows.find(item=>item.key===option.value);if(other)option.textContent=(other.name||'Chưa có tên')+' · '+(M.phases.find(phase=>phase.code===other.phase)?.title||'');});
        const hint=event.target.closest('[data-pw-row]')?.querySelector('.pw-dependency .modal-hint');
        if(hint&&row)hint.textContent=relationText(row)+'. Với “bắt đầu sau khi kết thúc”, không chờ thêm nghĩa là bắt đầu ngày kế tiếp.';
      }
    }
  }
  function add(milestone=false){const bulk=host.querySelector('[data-pw-bulk]');const names=milestone?['']:String(bulk?.value||'').split(/\r?\n/).map(name=>name.trim()).filter(Boolean);if(!names.length){message('Nhập ít nhất một tên công việc, mỗi tên một dòng.');bulk?.focus();return;}if(names.length>100){message('Mỗi lần thêm tối đa 100 công việc.');return;}
    for(const name of names)state.rows.push({key:'pw-'+crypto.randomUUID(),phase:M.phases[state.step].code,name,startDate:state.start,endDate:milestone?state.start:state.end,milestone,kind:['SETUP','ACCEPTANCE'].includes(M.phases[state.step].code)?'external':'wbs',predecessor:'',relation:'FS',offset:0});state.dirty=true;render();host.querySelector('.pw-work-card:last-child input')?.focus();}
  function validateStep(){const phase=M.phases[state.step];if(phase?.code==='PILOT'&&state.pilot===null)return ['Chọn Có hoặc Không cho giai đoạn pilot.'];if(phase?.code==='PILOT'&&!state.pilot)return [];if(phase&&!state.rows.some(row=>row.phase===phase.code&&!row.milestone))return ['Thêm ít nhất một công việc cho '+phase.title+'.'];return M.validate(state.rows,{phase:phase?.code});}
  async function save(finish){if(selectedProjectId!==state.projectId){message('Dự án đang xem đã thay đổi. Hãy đóng và mở lại màn hình lập kế hoạch của đúng dự án.');return;}const errors=finish?M.validate(state.rows,{pilot:state.pilot,complete:true}):M.validate(state.rows);if(errors.length){message(errors.join('\n'));return;}if(!state.rows.length){message('Thêm công việc trước khi lưu nháp.');return;}
    state.saving=true;render();const projectId=state.projectId;
    try{const result=await requestJson(`${API_BASE_URL}/${projectId}/construction-plans${state.versionId?'/'+state.versionId:''}`,{method:state.versionId?'PATCH':'POST',body:JSON.stringify({title:state.title,items:M.buildItems(state.rows,{pilot:state.pilot})})});
      state.versionId=result.id;state.rows=M.fromItems(result.items);state.dirty=false;selectedConstructionPlanId=result.id;await loadConstructionPlans(projectId);Toast.success('Đã lưu bản nháp kế hoạch');state.saving=false;if(finish){close();return;}render();message('Đã lưu bản nháp. Bạn có thể tiếp tục nhập các giai đoạn còn lại.');
    }catch(error){state.saving=false;render();message(error.payload?.details?.map(item=>`Dòng ${item.row}: ${item.message}`).join('\n')||error.message);}
  }
  async function click(event){if(state.saving)return;const node=event.target;if(node.closest('[data-pw-close]'))return close();if(node.closest('[data-pw-add]'))return add();if(node.closest('[data-pw-milestone]'))return add(true);
    const step=node.closest('[data-pw-step]');if(step){state.step=Number(step.dataset.pwStep);render();return;}if(node.closest('[data-pw-back]')){state.step=Math.max(0,state.step-1);render();return;}
    if(node.closest('[data-pw-next]')){const errors=validateStep();if(errors.length){message(errors.join('\n'));return;}state.step++;state.maxStep=Math.max(state.maxStep,state.step);render();return;}
    if(node.closest('[data-pw-save]'))return save(false);if(node.closest('[data-pw-finish]'))return save(true);
    const row=rowFor(node);if(!row)return;if(node.closest('[data-pw-remove]')){const dependents=state.rows.filter(other=>other.predecessor===row.key);if(dependents.length&&!confirm('Các công việc '+dependents.map(other=>other.name).join(', ')+' đang phụ thuộc công việc này. Xóa sẽ bỏ các quan hệ đó. Tiếp tục?'))return;state.rows=state.rows.filter(other=>other.key!==row.key);dependents.forEach(other=>other.predecessor='');state.dirty=true;render();}
    if(node.closest('[data-pw-calculate]')){try{const changed=M.reschedule(state.rows,row.key);state.dirty=true;render();message(changed.length?'Đã tính lại ngày cho: '+changed.join(', '):'Ngày đã phù hợp với quan hệ này.');}catch(error){message(error.message);}}
  }
  function keyDown(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}if(event.key==='Tab'){const focusable=[...host.querySelectorAll('button:not(:disabled),input,select,textarea,[tabindex="0"]')].filter(node=>node.getClientRects().length);const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}}
  window.ConstructionWizard={open,openAutomatically:()=>open({automatic:true})};
  document.addEventListener('click',event=>{if(event.target.closest('#constructionWizardBtn'))open();});
  if(projectStartupGate?.next?.key==='wbs'&&!currentConstructionPlan())open({automatic:true});
})();
