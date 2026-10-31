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

  /* Chỉ những tab có thật trong web-admin. Tab lạ bị bỏ chứ không sinh nút
   * trỏ vào chỗ không tồn tại; app.js vẫn tự lọc theo quyền trước khi hiện. */
  var ACTION_LABELS = {
    config: 'Bổ sung thông tin',
    overview: 'Xem tổng quan',
    tasks: 'Xem công việc',
    timeline: 'Xem kế hoạch',
    production: 'Xem sản lượng',
    attendance: 'Xem chấm công',
    staff: 'Xem nhân sự',
    equipment: 'Xem thiết bị',
    cost: 'Xem dự toán',
    audit: 'Xem nhật ký',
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
      title: period === 'đêm' ? 'Chào ' + address + '.' : 'Chào buổi ' + period + ', ' + address + '.',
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
      var key = cleanText(tabs[i]).toLowerCase();
      if (!key || seen[key] || !ACTION_LABELS[key]) continue;
      seen[key] = true;
      out.push({ tab: key, label: ACTION_LABELS[key] });
    }
    return out;
  }

  /* Nội dung riêng chỉ cho bốn id đã biết chắc trong chẩn đoán. Mọi id khác đi
   * khung chung, giữ nguyên tiêu đề và các bước chẩn đoán đã đặt, không suy diễn
   * thêm mức độ (quá hạn, vượt, thiếu) mà dữ liệu không nói. */
  var MESSAGES = {
    /* Ngày công vượt quỹ công của một hạng mục: đây là công, không phải tiền. */
    labor: function (subject) {
      return {
        title: subject + ' rà lại phần công của nhóm',
        body: subject + ', mình rà lại phần công của nhóm nhé: đối chiếu chấm công với khối lượng đã ghi nhận để thấy chỗ lệch, rồi chốt nhu cầu công còn lại trước khi điều phối hoặc trình điều chỉnh.',
        followUp: 'Chốt nhu cầu công còn lại rồi mới điều phối người hoặc trình điều chỉnh dự toán kèm lý do cụ thể.',
        actions: buildActions(['attendance', 'production', 'cost']),
      };
    },
    /* Tiền đã ghi nhận vượt dự toán của hạng mục: khẳng định đúng như chẩn đoán. */
    money: function (subject) {
      return {
        title: subject + ' xem phần chi phí vượt dự toán',
        body: 'Chi phí ghi nhận đang vượt dự toán của hạng mục này. ' + subject + ' kiểm tra chứng từ và các dòng chi gắn với hạng mục để biết khoản nào đã cam kết, khoản nào chưa.',
        followUp: 'Chốt phần còn phải chi; trình điều chỉnh ngân sách hoặc giảm khoản chưa cam kết. Số đã ghi nhận không đồng nghĩa đã thanh toán.',
        actions: buildActions(['cost']),
      };
    },
    /* Khoản chi chưa gắn đúng dòng dự toán: thiếu liên kết, không phải thiếu đầu việc. */
    costUnlinked: function (subject) {
      return {
        title: subject + ' đối chiếu khoản chi chưa gắn đúng dòng dự toán',
        body: 'Có khoản chi phí chưa gắn đúng dòng dự toán nên chưa đối chiếu được với ngân sách. ' + subject + ' kiểm tra chi phí đã duyệt, chi phí thiết bị và các mục dự toán liên kết, rồi gắn đúng dòng dự toán.',
        followUp: 'Không cộng ngân sách nhiều phiên bản để bù khoản vượt; phần nào chưa gắn được thì ghi rõ là chưa đủ căn cứ.',
        actions: buildActions(['cost']),
      };
    },
    /* Không tải được dữ liệu chi phí: lỗi dữ liệu, không phải nguồn chưa rõ. */
    costSource: function (subject) {
      return {
        title: subject + ' kiểm tra dữ liệu chi phí',
        body: 'Chưa tải được dữ liệu chi phí nên chưa đủ căn cứ kết luận khoản nào vượt dự toán. ' + subject + ' mở mục Chi phí kiểm tra dữ liệu rồi tải lại điều hành.',
        followUp: 'Khi dữ liệu chưa tải được, ghi rõ phần chưa đủ căn cứ thay vì kết luận sớm.',
        actions: buildActions(['cost']),
      };
    },
  };

  /* Khớp đúng id chẩn đoán, không dò theo group: group "schedule" còn chứa
   * backlog chưa bắt đầu (chưa chắc quá hạn), group "data" còn chứa lỗi nguồn
   * chi phí (không phải chi phí), "labor-budget"/"money-budget" chỉ thiếu dự
   * toán. Những id đó đi khung chung để không bị đổi nghĩa. */
  var RULES = [
    { key: 'labor', test: function (id) { return id.indexOf('labor:') === 0; } },
    { key: 'money', test: function (id) { return id.indexOf('money:') === 0; } },
    { key: 'costUnlinked', test: function (id) { return id === 'cost-unlinked'; } },
    { key: 'costSource', test: function (id) { return id === 'cost-source'; } },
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
    var body = subject + ', mở mục tương ứng để xem chi tiết trước khi quyết định nhé.';
    if (steps.length) {
      var joined = steps.join(' ');
      body = subject + ', mình xem lần lượt: ' + joined;
      if (!/[.:!?]$/.test(joined)) body += '.';
    }
    return {
      title: title || subject + ' xem qua mục này',
      body: body,
      followUp: 'Chỗ nào chưa khớp thì ghi chú lại để lần xem sau đối chiếu tiếp.',
      actions: buildActions(item.actionTab ? [item.actionTab] : []),
    };
  }

  function guidance(item, opts) {
    var data = item && typeof item === 'object' ? item : {};
    var o = opts && typeof opts === 'object' ? opts : {};
    var subject = cleanText(o.subject) || upperFirst(addressOf(o));
    var id = cleanText(data.id).toLowerCase();

    for (var i = 0; i < RULES.length; i += 1) {
      if (RULES[i].test(id)) return MESSAGES[RULES[i].key](subject);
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