/* Mẫu câu thuần cho lời chào, lời hướng dẫn xử lý và lời dẫn duyệt.
 *
 * Không chạm DOM, không gọi API, không đọc cờ tạm ngưng: app.js truyền vào
 * những gì đã có (tên người dùng do người dùng tự chọn cách xưng, chẩn đoán
 * đã tính sẵn) rồi tự quyết định hiển thị và lọc quyền. Ở đây chỉ đổi dữ liệu
 * thành câu, tuyệt đối không tính lại số liệu, không đếm, không so ngưỡng.
 *
 * Nạp như script thường TRƯỚC app.js. Expose window.QldaConversation cho trình
 * duyệt và module.exports cho test Node thuần.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QldaConversation = api;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';

  var LEAD = 'Mình cùng xem dự án và chọn bước phù hợp tiếp theo nhé.';
  var FALLBACK_NAME = 'bạn';
  var NAME_MAX_DISPLAY = 40;
  var NAME_MAX_FULL = 100;
  var HONORIFICS = ['', 'anh', 'chị', 'em'];
  var VN_TZ = 'Asia/Ho_Chi_Minh';

  var ACTION_LABELS = {
    attendance: 'Xem chấm công',
    production: 'Xem sản lượng',
    cost: 'Xem dự toán',
    budget: 'Xem dự toán',
    schedule: 'Xem tiến độ',
    tasks: 'Xem công việc',
    documents: 'Xem hồ sơ',
  };

  function cleanText(value) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  }

  /* Cắt theo điểm mã để không tách đôi cặp surrogate (emoji, chữ ngoài BMP). */
  function clip(value, max) {
    var text = cleanText(value);
    if (!text) return '';
    var chars = Array.from(text);
    return chars.length > max ? chars.slice(0, max).join('').trim() : text;
  }

  function upperFirst(value) {
    var text = cleanText(value);
    if (!text) return '';
    var head = String.fromCodePoint(text.codePointAt(0));
    return head.toUpperCase() + text.slice(head.length);
  }

  /* Cách xưng do người dùng tự chọn; giá trị lạ bị bỏ, không đoán từ tên. */
  function normalizeHonorific(value) {
    var picked = cleanText(value).toLowerCase();
    return HONORIFICS.indexOf(picked) >= 0 ? picked : '';
  }

  function pickName(opts) {
    var display = clip(opts.displayName, NAME_MAX_DISPLAY);
    if (display && display.toLowerCase() !== FALLBACK_NAME) return display;
    var full = clip(opts.fullName, NAME_MAX_FULL);
    if (full && full.toLowerCase() !== FALLBACK_NAME) return full;
    return FALLBACK_NAME;
  }

  function addressOf(opts) {
    var name = pickName(opts);
    if (name.toLowerCase() === FALLBACK_NAME) return FALLBACK_NAME;
    var honorific = normalizeHonorific(opts.honorific);
    return honorific ? honorific + ' ' + name : name;
  }

  function toDate(now) {
    if (now instanceof Date && !isNaN(now.getTime())) return now;
    if (typeof now === 'string' || typeof now === 'number') {
      var parsed = new Date(now);
      if (!isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  }

  function vnHour(date) {
    try {
      var parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: VN_TZ,
        hour: '2-digit',
        hour12: false,
      }).formatToParts(date);
      for (var i = 0; i < parts.length; i += 1) {
        if (parts[i].type === 'hour') {
          var num = Number(parts[i].value);
          if (Number.isFinite(num)) return ((num % 24) + 24) % 24;
        }
      }
    } catch (err) {
      /* môi trường thiếu dữ liệu múi giờ: rơi về bù giờ cố định bên dưới */
    }
    return (((date.getUTCHours() + 7) % 24) + 24) % 24;
  }

  function periodOf(date) {
    var hour = vnHour(date);
    if (hour >= 5 && hour < 12) return 'sáng';
    if (hour >= 12 && hour < 14) return 'trưa';
    if (hour >= 14 && hour < 18) return 'chiều';
    if (hour >= 18 && hour < 22) return 'tối';
    return 'đêm';
  }

  function greeting(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var address = addressOf(o);
    var period = periodOf(toDate(o.now));
    return {
      title: 'Chào buổi ' + period + ', ' + address + '.',
      lead: LEAD,
      address: address,
      subject: upperFirst(address),
      period: period,
    };
  }

  function buildActions(tabs) {
    var seen = {};
    var out = [];
    for (var i = 0; i < tabs.length; i += 1) {
      var tab = cleanText(tabs[i]);
      if (!tab || seen[tab.toLowerCase()]) continue;
      seen[tab.toLowerCase()] = true;
      out.push({ tab: tab, label: ACTION_LABELS[tab.toLowerCase()] || 'Xem chi tiết' });
    }
    return out;
  }

  /* Nội dung theo id/group của chẩn đoán. Không suy ra con số mới, chỉ diễn đạt
   * lại điều chẩn đoán đã nói, giữ nguyên chỗ "chưa đủ căn cứ". */
  var MESSAGES = {
    labor: function (subject) {
      return {
        title: subject + ' rà lại phần công của nhóm',
        body: 'Mình rà lại phần công của nhóm nhé, bắt đầu bằng việc đối chiếu chấm công với khối lượng đã ghi nhận để thấy chỗ lệch trước khi chốt.',
        followUp: 'Sau khi đối chiếu, cân nhắc điều phối lại người cho khớp khối lượng, hoặc trình điều chỉnh kèm lý do cụ thể.',
        actions: buildActions(['attendance', 'production', 'cost']),
      };
    },
    costUnlinked: function (subject) {
      return {
        title: subject + ' đối chiếu khoản chi phí chưa gắn đầu việc',
        body: 'Có khoản chi phí chưa gắn được với đầu việc hay dự toán nên chưa đủ căn cứ để kết luận. Mình xem lại từng khoản và gắn đúng chỗ rồi hãy so sánh tiếp.',
        followUp: 'Phần nào còn treo thì ghi chú rõ là chưa đủ căn cứ, để lần đối chiếu sau xử lý tiếp.',
        actions: buildActions(['cost']),
      };
    },
    costSource: function (subject) {
      return {
        title: subject + ' kiểm tra nguồn số liệu chi phí',
        body: 'Nguồn số liệu chi phí chưa rõ nên chưa đủ căn cứ đối chiếu với dự toán. Mình xác định lại nguồn trước khi dùng số này để quyết định.',
        followUp: 'Khi nguồn chưa chốt, ghi rõ phần chưa đủ căn cứ thay vì kết luận sớm.',
        actions: buildActions(['cost']),
      };
    },
    cost: function (subject) {
      return {
        title: subject + ' đối chiếu chi phí với dự toán',
        body: 'Mình đối chiếu chi phí đã ghi nhận với dự toán tương ứng; chỗ nào chưa khớp thì xem lại nguồn trước khi kết luận.',
        followUp: 'Ghi chú phần chưa khớp để lần đối chiếu sau xử lý tiếp.',
        actions: buildActions(['cost']),
      };
    },
    budget: function (subject) {
      return {
        title: subject + ' xem lại dự toán và phần đã ghi nhận',
        body: 'Chưa đủ căn cứ để kết luận dự toán đã dùng hết hay còn dư: mình đối chiếu dự toán với phần đã ghi nhận trước đã.',
        followUp: 'Chỉ kết luận sau khi đối chiếu đủ; phần nào còn thiếu căn cứ thì ghi chú lại.',
        actions: buildActions(['cost', 'budget']),
      };
    },
    overdue: function (subject) {
      return {
        title: subject + ' xem các đầu việc quá hạn',
        body: 'Có đầu việc đã qua mốc kế hoạch. Mình xem tiến độ và người phụ trách để biết đang vướng ở đâu trước khi điều chỉnh.',
        followUp: 'Cân nhắc dời mốc kèm lý do hoặc điều phối thêm người, và ghi lại lý do để lần sau đối chiếu.',
        actions: buildActions(['tasks', 'schedule']),
      };
    },
    data: function (subject) {
      return {
        title: subject + ' bổ sung phần dữ liệu còn trống',
        body: 'Một số dữ liệu cần cho việc đối chiếu chưa có nên chưa đủ căn cứ kết luận. Mình bổ sung hoặc ghi nhận phần còn trống trước khi xem tiếp.',
        followUp: 'Khi dữ liệu đã đủ, mở lại mục này để chốt; đừng suy đoán thay cho số còn trống.',
        actions: buildActions(['documents']),
      };
    },
  };

  var RULES = [
    { key: 'labor', test: function (id, group) { return group === 'labor' || id.indexOf('labor') === 0; } },
    { key: 'costUnlinked', test: function (id) { return id.indexOf('cost-unlinked') === 0 || id.indexOf('unlinked') >= 0; } },
    { key: 'costSource', test: function (id) { return id.indexOf('cost-source') === 0 || id.indexOf('source') >= 0; } },
    { key: 'budget', test: function (id, group) { return id.indexOf('money') === 0 || id.indexOf('budget') === 0 || group === 'money' || group === 'budget'; } },
    { key: 'overdue', test: function (id, group) { return id.indexOf('overdue') === 0 || group === 'overdue' || group === 'task' || group === 'tasks' || group === 'schedule'; } },
    { key: 'data', test: function (id, group) { return group === 'data' || id.indexOf('data') === 0 || id.indexOf('missing') >= 0; } },
    { key: 'cost', test: function (id, group) { return id.indexOf('cost') === 0 || group === 'cost'; } },
  ];

  function genericGuidance(item, subject) {
    var title = clip(item.title, 160);
    var steps = [];
    if (Array.isArray(item.steps)) {
      for (var i = 0; i < item.steps.length; i += 1) {
        var step = cleanText(item.steps[i]);
        if (step) steps.push(step);
      }
    }
    return {
      title: title ? subject + ' xem qua: ' + title : subject + ' xem qua mục này',
      body: steps.length
        ? 'Mình xem lần lượt: ' + steps.join('; ') + '.'
        : 'Mở mục tương ứng để xem chi tiết trước khi quyết định nhé.',
      followUp: 'Chỗ nào chưa khớp thì ghi chú lại để lần xem sau đối chiếu tiếp.',
      actions: buildActions(item.actionTab ? [item.actionTab] : []),
    };
  }

  function guidance(item, opts) {
    var data = item && typeof item === 'object' ? item : {};
    var o = opts && typeof opts === 'object' ? opts : {};
    var subject = cleanText(o.subject) || upperFirst(addressOf(o));
    var id = cleanText(data.id).toLowerCase();
    var group = cleanText(data.group).toLowerCase();

    for (var i = 0; i < RULES.length; i += 1) {
      if (RULES[i].test(id, group)) return MESSAGES[RULES[i].key](subject);
    }
    return genericGuidance(data, subject);
  }

  function approvalHint(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var given = clip(o.subject, NAME_MAX_FULL);
    var subject = given ? upperFirst(given) : upperFirst(addressOf(o));
    return subject + ' xem nội dung đề nghị và phần đối chiếu trước khi quyết định nhé.';
  }

  return {
    greeting: greeting,
    guidance: guidance,
    approvalHint: approvalHint,
  };
});