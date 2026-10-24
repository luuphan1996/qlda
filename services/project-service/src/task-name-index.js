"use strict";

/**
 * Lập chỉ mục tên WBS theo ID công việc duy nhất.
 *
 * Một đầu việc import thường có workType === workContent. Nếu cộng theo từng
 * trường, cùng một bản ghi sẽ bị hiểu nhầm thành hai đầu việc trùng tên.
 */
function buildTaskIdsByNormalizedName(tasks = [], normalizeName = (value) => String(value || "").trim().toLowerCase()) {
  const index = new Map();
  tasks.forEach((task, position) => {
    const taskId = String(task.id || `task-${position + 1}`);
    const names = new Set(
      [task.workContent, task.workType]
        .map(normalizeName)
        .filter(Boolean),
    );
    names.forEach((name) => {
      if (!index.has(name)) index.set(name, new Set());
      index.get(name).add(taskId);
    });
  });
  return index;
}

module.exports = { buildTaskIdsByNormalizedName };
