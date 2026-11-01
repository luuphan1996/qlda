/*!
 * QldaToday — mô hình dữ liệu một nguồn cho trang "Hôm nay".
 *
 * Hợp đồng công khai (đóng băng):
 *   window.QldaToday.build({
 *     projects, signalOf, progressOf, priorityOf, isCompleted
 *   }) -> { tracking, attention, counts: { tracking, attention } }
 *
 * Mỗi dòng: { project, signal, progress, priority }
 *   - project giữ nguyên object đầu vào (không mutate).
 *   - signal: { key, label, daysLeft } do signalOf cung cấp.
 *   - progress: 0..100 do progressOf cung cấp.
 *   - priority: điểm do priorityOf cung cấp.
 *
 * Một dòng cho mỗi project.id. Dự án đã hoàn thành bị loại qua isCompleted
 * hoặc fallback status "completed" / completed === true. "attention" chỉ gồm
 * các tín hiệu overdue, due-soon, paused — không đếm task, không cộng chồng
 * nhiều trạng thái trên cùng một dự án và không giới hạn số dòng (pager của
 * app tự cắt trang).
 *
 * Ưu tiên: priorityOf càng nhỏ càng cao (điểm hiện có của app =
 * severity*1000 + thứ tự trạng thái*10 + số ngày), nên sắp xếp TĂNG dần để
 * giữ đúng thứ tự các danh sách sẵn có; hòa điểm thì so tên tiếng Việt, cuối
 * cùng giữ thứ tự xuất hiện để kết quả ổn định. Không tự tính lại điểm/chỉ số.
 */
(function (root, factory) {
  "use strict";
  if (typeof define === "function" && define.amd) {
    define([], factory);
  } else if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.QldaToday = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this), function () {
  "use strict";

  var ATTENTION_KEYS = { "overdue": true, "due-soon": true, "paused": true };
  var EMPTY = { key: "", label: "", daysLeft: 0 };
  var viCollator = null;

  try {
    if (typeof Intl !== "undefined" && typeof Intl.Collator === "function") {
      viCollator = new Intl.Collator("vi", { sensitivity: "base", numeric: true });
    }
  } catch (_) {
    viCollator = null;
  }

  function safeCall(fn, value, fallback) {
    if (typeof fn !== "function") return fallback;
    try {
      return fn(value);
    } catch (_) {
      return fallback;
    }
  }

  function finiteNumber(value, fallback) {
    var number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function normalizeSignal(value) {
    if (!value || typeof value !== "object") return { key: EMPTY.key, label: EMPTY.label, daysLeft: EMPTY.daysLeft };
    return {
      key: value.key == null ? "" : String(value.key),
      label: value.label == null ? "" : String(value.label),
      daysLeft: finiteNumber(value.daysLeft, 0),
    };
  }

  function normalizeProgress(value) {
    return Math.max(0, Math.min(100, finiteNumber(value, 0)));
  }

  function completedFromFields(project) {
    if (!project || typeof project !== "object") return false;
    var status = typeof project.status === "string" ? project.status.trim().toLowerCase() : "";
    return status === "completed" || project.completed === true;
  }

  function isCompleted(project, callback) {
    if (typeof callback === "function") {
      try {
        return Boolean(callback(project));
      } catch (_) {
        // Callback lỗi: rơi về dữ liệu trạng thái để không làm hỏng cả trang.
      }
    }
    return completedFromFields(project);
  }

  function projectIdentity(project) {
    if (!project || typeof project !== "object") return null;
    var id = project.id;
    if (id === undefined || id === null || id === "") return null;
    return String(id);
  }

  function projectName(project) {
    if (!project || typeof project !== "object") return "";
    var name = project.name != null ? project.name : project.projectCode;
    return name == null ? "" : String(name);
  }

  function compareVietnameseName(a, b) {
    var left = projectName(a);
    var right = projectName(b);
    if (viCollator) return viCollator.compare(left, right);
    return left.localeCompare(right, "vi");
  }

  function build(options) {
    var input = options && typeof options === "object" ? options : {};
    var projects = Array.isArray(input.projects) ? input.projects : [];
    var signalOf = input.signalOf;
    var progressOf = input.progressOf;
    var priorityOf = input.priorityOf;
    var completedCallback = input.isCompleted;

    var rows = [];
    var seenIds = Object.create(null);

    for (var index = 0; index < projects.length; index += 1) {
      var project = projects[index];
      if (!project || typeof project !== "object") continue;

      // Loại hoàn thành trước khi dedupe: một bản ghi hoàn thành không được
      // che khuất bản ghi đang chạy nếu dữ liệu nguồn có trùng id.
      if (isCompleted(project, completedCallback)) continue;

      var identity = projectIdentity(project);
      if (identity !== null) {
        if (seenIds[identity]) continue;
        seenIds[identity] = true;
      }

      var signal = normalizeSignal(safeCall(signalOf, project, EMPTY));
      var progress = normalizeProgress(safeCall(progressOf, project, 0));
      var priority = finiteNumber(safeCall(priorityOf, project, 0), 0);

      rows.push({
        project: project,
        signal: signal,
        progress: progress,
        priority: priority,
        order: index,
      });
    }

    rows.sort(function (left, right) {
      // Điểm nhỏ = ưu tiên cao: tăng dần, khớp sort cũ của app.
      if (right.priority !== left.priority) return left.priority - right.priority;
      var byName = compareVietnameseName(left.project, right.project);
      if (byName !== 0) return byName;
      return left.order - right.order;
    });

    var tracking = rows.map(function (row) {
      return {
        project: row.project,
        signal: row.signal,
        progress: row.progress,
        priority: row.priority,
      };
    });
    var attention = tracking.filter(function (row) {
      return ATTENTION_KEYS[row.signal.key] === true;
    });

    return {
      tracking: tracking,
      attention: attention,
      counts: {
        tracking: tracking.length,
        attention: attention.length,
      },
    };
  }

  return { build: build };
});