/* Read-only, deterministic operational diagnosis. No cache or business-data writes. */
(function (root) {
  const n = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;
  const money = (v) => `${n(v).toLocaleString('vi-VN')} đ`;
  const done = (s) => ['completed', 'accepted', 'done', 'cancelled'].includes(s);
  const final = (s) => ['approved', 'admin_approved', 'paid', 'done'].includes(s);
  const tabs = { project: 'config', tasks: 'tasks', production: 'production', milestones: 'tasks', dependencies: 'timeline', constructionPlan: 'timeline', deliveryMetrics: 'cost', cost: 'cost', acceptance: 'acceptance', governance: 'risk', reportCompliance: 'overview' };
  function build(input = {}) {
    const { control, intelligence, tasks = [], checklist = [], cost, costAllowed = false } = input;
    const today = input.today || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    const items = [];
    const add = (group, id, title, evidence, actionTab, steps, owner = 'PM', severity = 'medium') => items.push({ group, id, title, evidence, actionTab, steps, owner, severity });
    if (!control) add('data', 'loading', 'Chưa có dữ liệu điều hành', 'Chờ tải hoặc tải lại dự án; chưa đủ căn cứ đánh giá ổn định.', 'overview', ['Tải lại dự án và kiểm tra kết nối.']);
    Object.entries(control?.sourceStatus || {}).filter(([, s]) => s.status === 'error').forEach(([key]) => add('data', `source:${key}`, 'Không đọc được một nguồn dữ liệu', `Nguồn: ${key}. Kết quả tổng hợp chưa đầy đủ.`, tabs[key] || 'overview', ['Tải lại dự án; nếu vẫn lỗi, chuyển thông tin nguồn lỗi cho quản trị viên.']));
    if (!intelligence && control) add('data', 'intelligence', 'Chưa đọc được phân tích dữ liệu', 'Chưa thể kiểm tra đầy đủ chất lượng dữ liệu dự án.', 'overview', ['Tải lại dự án và kiểm tra dịch vụ phân tích.']);
    checklist.filter((x) => x.status !== 'done').forEach((x, i) => add('data', `check:${x.code || x.id || i}`, x.title || 'Thiếu dữ liệu khởi tạo', x.evidence || x.description || 'Checklist chưa hoàn tất.', x.actionTab || 'config', [x.description || 'Bổ sung thông tin còn thiếu tại mục tương ứng.', 'Lưu dữ liệu rồi quay lại điều hành để kiểm tra.'], 'PM'));
    (intelligence?.dataQuality?.issues || []).forEach((x, i) => {
      if (items.some((a) => a.title === x.message)) return;
      add('data', `quality:${x.code}:${i}`, x.message, x.impact, tabs[x.source] || 'config', [x.action || 'Bổ sung dữ liệu nguồn và kiểm tra lại.'], x.owner || 'PM', ['critical', 'error'].includes(x.severity) ? 'high' : 'medium');
    });
    if (input.project?.status === 'completed' && tasks.some((t) => !done(t.status))) add('data', 'closure-mismatch', 'Dự án hoàn thành nhưng còn công việc chưa đóng', `${tasks.filter((t) => !done(t.status)).length} công việc chưa hoàn thành hoặc hủy.`, 'tasks', ['Đối chiếu kết quả bàn giao với từng công việc còn mở.', 'Đóng công việc đã hoàn thành; nếu còn việc thực tế, rà soát lại trạng thái dự án.'], 'PM', 'high');
    if (control?.taskCounts?.total === 0) add('data', 'no-tasks', 'Chưa có danh mục công việc', 'Chưa đủ cơ sở xác định khâu chậm và người chịu trách nhiệm.', 'tasks', ['Tạo danh mục công việc, khối lượng, người phụ trách và hạn hoàn thành.']);
    if (control?.planWbsCheck?.hasPlan === false) add('data', 'no-plan', 'Chưa có kế hoạch đang áp dụng', 'Chưa đủ căn cứ so sánh tiến độ thực tế với kế hoạch.', 'timeline', ['Hoàn thiện kế hoạch thi công và áp dụng phiên bản đã chốt.']);
    tasks.filter((t) => !done(t.status)).forEach((t) => {
      const name = t.workType || t.workContent || t.name || 'Công việc chưa đặt tên';
      const end = String(t.endDate || '').slice(0, 10);
      const late = /^\d{4}-\d{2}-\d{2}$/.test(end) && end < today ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${end}T00:00:00Z`)) / 86400000) : 0;
      const blocked = ['blocked', 'paused'].includes(t.status);
      if (late || blocked) add('schedule', `task:${t.id}`, name, `${late ? `Quá hạn ${late} ngày · hạn ${end}` : 'Chưa quá hạn'}${blocked ? ' · đang vướng/tạm dừng' : ''}`, 'tasks', ['Xác nhận khối lượng còn lại và nguyên nhân chậm với người phụ trách.', 'Chốt người xử lý, ngày hoàn thành mới; ghi nhận vướng mắc trước khi điều chỉnh kế hoạch.'], t.assignee || 'Chưa giao người — PM cần phân công', 'high');
      const missing = [!String(t.assignee || '').trim() && 'người phụ trách', !t.endDate && 'hạn hoàn thành'].filter(Boolean);
      if (missing.length) add('data', `task-data:${t.id}`, `${name}: thiếu ${missing.join(', ')}`, 'Chưa đủ thông tin để giao trách nhiệm hoặc xác định quá hạn.', 'tasks', [`Bổ sung ${missing.join(' và ')} cho công việc này.`]);
    });
    (control?.stageForecast?.backlogs || []).filter((x) => !x.successorStarted).forEach((x, i) => add('schedule', `backlog:${i}`, `Chưa chạy khâu ${x.toName}`, `${x.fromName} đã có ${n(x.waitingVolume).toLocaleString('vi-VN')} đơn vị đang chờ.`, 'production', ['Xác nhận đầu vào đã bàn giao và đủ điều kiện xử lý.', 'Phân công người bắt đầu khâu tiếp theo; cập nhật sản lượng xác nhận.'], 'PM/Leader', 'high'));
    const budget = control?.deliveryMetrics?.budgetVsActual;
    if (budget && !budget.hasEstimate) add('data', 'labor-budget', 'Chưa có dự toán ngày công', 'Chưa thể xác định mức sử dụng quỹ công.', 'cost', ['Bổ sung số người × số ngày theo từng hạng mục dự toán.']);
    (budget?.items || []).filter((x) => x.overspent).forEach((x, i) => add('cost', `labor:${i}`, `Vượt quỹ công: ${x.name}`, `${n(x.actualManDays)} / ${n(x.plannedManDays)} công · vượt ${+(n(x.actualManDays) - n(x.plannedManDays)).toFixed(2)} công. Đây là ngày công, không phải tiền đã thanh toán.`, 'cost', ['Đối chiếu chấm công và khối lượng hoàn thành của nhóm.', 'Chốt nhu cầu công còn lại; điều phối hoặc trình điều chỉnh dự toán có lý do.'], 'PM/Leader', 'high'));
    if (costAllowed) {
      if (!cost) add('data', 'cost-source', 'Chưa tải được chi phí để đối chiếu', 'Chưa đủ căn cứ kết luận khoản nào vượt dự toán.', 'cost', ['Mở Chi phí để kiểm tra dữ liệu; tải lại điều hành.']);
      else {
        const rows = cost.estimateRows || [];
        const byId = new Map(rows.map((r) => [r.id, r]));
        const spent = new Map(); let unlinked = 0;
        ['salary', 'equipment', 'leader', 'payments'].forEach((key) => (cost[key] || []).filter((r) => final(r.status) || (key === 'equipment' && r.source === 'external_equipment')).forEach((r) => {
          if (!(r.lines || []).length) { unlinked += n(r.amount); return; }
          r.lines.forEach((line) => {
            const amount = n(line.amount ?? (n(line.quantity) * n(line.unitPrice)));
            if (!byId.has(line.estimateRowId)) unlinked += amount;
            else spent.set(line.estimateRowId, (spent.get(line.estimateRowId) || 0) + amount);
          });
        }));
        if (!rows.length) add('data', 'money-budget', 'Thiếu dòng dự toán chi phí', 'Chưa thể so sánh tiền ghi nhận với ngân sách từng khoản.', 'cost', ['Nhập dự toán và gắn các khoản chi với đúng dòng dự toán.']);
        if (unlinked > 0) add('data', 'cost-unlinked', 'Chi phí chưa đối chiếu được dự toán', `${money(unlinked)} chưa gắn với dòng dự toán còn tồn tại.`, 'cost', ['Kiểm tra chi phí đã duyệt, chi phí thiết bị và mục dự toán liên kết.', 'Gắn đúng dòng dự toán; không cộng ngân sách nhiều phiên bản để bù khoản vượt.']);
        spent.forEach((actual, id) => {
          const row = byId.get(id); const planned = n(row.amount ?? (n(row.quantity) * n(row.unitPrice ?? row.unit_price)));
          if (actual <= planned) return;
          const version = (cost.estimateVersions || []).find((v) => v.id === row.versionId);
          add('cost', `money:${id}`, `Vượt dự toán: ${row.content || row.stt || id}`, `Ghi nhận ${money(actual)} / dự toán ${money(planned)} · vượt ${money(actual - planned)}${version ? ` · ${version.name}` : ''}. Gồm chi phí thiết bị ghi nhận, chưa đồng nghĩa đã thanh toán.`, 'cost', ['Kiểm tra chứng từ và các dòng chi gắn với hạng mục này.', 'Chốt phần còn phải chi; trình điều chỉnh ngân sách hoặc giảm khoản chưa cam kết.'], 'PM/Admin', 'high');
        });
      }
    }
    const counts = Object.fromEntries(['data', 'schedule', 'cost'].map((g) => [g, items.filter((x) => x.group === g).length]));
    items.sort((a, b) => (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1));
    return { items, counts, level: items.some((x) => x.severity === 'high') ? 'risk' : items.length ? 'watch' : 'ok' };
  }
  const api = { build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QldaOperations = api;
})(typeof window !== 'undefined' ? window : globalThis);
