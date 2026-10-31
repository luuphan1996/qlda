/* Định tuyến chi tiết dự án theo MÃ dự án trên pathname: /qlda/<MA-DU-AN>?tab=...
 *
 * Nạp như script thường TRƯỚC app.js (sau <base href="/">). Không phụ thuộc DOM,
 * không gọi API: toàn bộ dữ liệu dự án do app.js truyền vào (danh sách đã phân
 * quyền). Expose window.ProjectRoute cho trình duyệt và module.exports cho test
 * Node thuần.
 *
 * Quy ước an toàn:
 *  - Mã chỉ lên pathname khi encode/decode đúng một lần trả lại đúng mã gốc,
 *    không chứa ký tự tách/percent/khoảng trắng và không có dạng UUID (để
 *    pathname /qlda/<segment> không lẫn với link UUID cũ).
 *  - Mã trùng nhau (không phân biệt hoa/thường) trong danh sách đã phân quyền
 *    thì KHÔNG đoán bừa: app quay về link UUID cũ.
 *  - Link cũ #/qlda/<uuid> vẫn được đọc nguyên vẹn (legacy hash ưu tiên), app
 *    mở bằng UUID rồi thay địa chỉ sang pathname mã.
 */
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ProjectRoute = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this), function () {
  "use strict";

  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // Ký tự cấu trúc URL, percent (tránh decode hai lần) và khoảng trắng/điều khiển.
  var UNSAFE_SEGMENT_RE = /[\/\\?#%\s\u0000-\u001f\u007f]/;
  var DEFAULT_SECTION = "qlda";
  var PROJECT_PATH_RE = /^\/qlda(?:\/([^/]+))?\/?$/i;
  var LEGACY_HASH_RE = /^#\/([^/?]*)\/?([^?]*)(?:\?(.*))?$/;

  function isUuid(value) {
    return UUID_RE.test(String(value == null ? "" : value).trim());
  }

  function normalizeCode(value) {
    return String(value == null ? "" : value).trim();
  }

  // decode đúng một lần; chuỗi hỏng (%E0%A4%A) thì giữ nguyên, không throw.
  function safeDecode(value) {
    var raw = String(value == null ? "" : value);
    try {
      return decodeURIComponent(raw);
    } catch (error) {
      return raw;
    }
  }

  function parseQuery(query) {
    try {
      return new URLSearchParams(query || "");
    } catch (error) {
      return new URLSearchParams();
    }
  }

  function projectCode(project) {
    return normalizeCode(project && project.projectCode);
  }

  // Trả về segment đã encode hoặc "" nếu mã không dùng được trên pathname.
  function codeSegment(code) {
    var raw = normalizeCode(code);
    if (!raw || raw === "." || raw === "..") return "";
    if (isUuid(raw)) return "";
    if (UNSAFE_SEGMENT_RE.test(raw)) return "";
    try {
      var encoded = encodeURIComponent(raw);
      if (safeDecode(encoded) !== raw) return "";
      return encoded;
    } catch (error) { return ""; }
  }

  function findProjectsByCode(projects, code) {
    var target = normalizeCode(code).toLowerCase();
    if (!target) return [];
    return (Array.isArray(projects) ? projects : []).filter(function (project) {
      return projectCode(project).toLowerCase() === target;
    });
  }

  // `code` ở đây là đoạn đã decode đúng một lần từ pathname.
  function resolveProjectSegment(projects, code) {
    var normalized = normalizeCode(code);
    var matches = findProjectsByCode(projects, normalized);
    if (matches.length === 1) {
      return { status: "ok", project: matches[0], code: projectCode(matches[0]) };
    }
    if (matches.length > 1) {
      return { status: "ambiguous", project: null, code: normalized };
    }
    return { status: "missing", project: null, code: normalized };
  }

  function buildQuery(params) {
    var search = params instanceof URLSearchParams
      ? params.toString()
      : new URLSearchParams(params || {}).toString();
    return search ? "?" + search : "";
  }

  /**
   * Đường dẫn chi tiết dự án cho một dự án trong danh sách đã phân quyền.
   * @returns {string} "/qlda/<mã>?..." hoặc "" khi không dùng mã được.
   */
  function projectPath(projects, projectId, options) {
    var opts = options || {};
    var list = Array.isArray(projects) ? projects : [];
    var project = list.filter(function (item) { return item && item.id === projectId; })[0];
    if (!project) return "";
    var code = projectCode(project);
    var segment = codeSegment(code);
    if (!segment) return "";
    // Mã trùng (không phân biệt hoa/thường) => không chọn bừa.
    if (findProjectsByCode(list, code).length !== 1) return "";
    var params = opts.params instanceof URLSearchParams
      ? new URLSearchParams(opts.params)
      : new URLSearchParams(opts.params || {});
    var tab = normalizeCode(opts.tab);
    if (tab && tab !== "overview") params.set("tab", tab);
    else params.delete("tab");
    return "/qlda/" + segment + buildQuery(params);
  }

  /**
   * Đọc route hiện tại. Hash dạng "#/..." (link cũ) được ưu tiên; nếu không có
   * thì đọc pathname /qlda/<segment> + search. Không bao giờ throw.
   * @returns {{section:string, id:string, params:URLSearchParams, source:"hash"|"path"}}
   */
  function getRoute(locationLike) {
    var loc = locationLike || (typeof window !== "undefined" ? window.location : null) || {};
    var hash = typeof loc.hash === "string" ? loc.hash : "";
    var pathname = typeof loc.pathname === "string" ? loc.pathname : "";
    var search = typeof loc.search === "string" ? loc.search : "";

    var legacy = LEGACY_HASH_RE.exec(hash);
    if (legacy && hash.length > 2) {
      return {
        section: legacy[1] || DEFAULT_SECTION,
        id: safeDecode(legacy[2] || ""),
        params: parseQuery(legacy[3] || ""),
        source: "hash",
      };
    }

    var match = PROJECT_PATH_RE.exec(pathname);
    if (match) {
      return {
        section: DEFAULT_SECTION,
        id: safeDecode(match[1] || ""),
        params: parseQuery(search),
        source: "path",
      };
    }
    return { section: DEFAULT_SECTION, id: "", params: parseQuery(search), source: "path" };
  }

  return {
    DEFAULT_SECTION: DEFAULT_SECTION,
    isUuid: isUuid,
    safeDecode: safeDecode,
    codeSegment: codeSegment,
    projectCode: projectCode,
    resolveProjectSegment: resolveProjectSegment,
    projectPath: projectPath,
    getRoute: getRoute,
  };
});