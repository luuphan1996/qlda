(function bootstrapTkdaDataCoordinator(global) {
  "use strict";

  // Realtime: no client-side stale window — every open/refresh pulls fresh from the server.
  // In-flight requests are still de-duplicated and superseded requests aborted (see run()).
  const DEFAULT_STALE_MS = 0;
  const entries = new Map();
  const groups = new Map();
  let sequence = 0;
  let activeResource = null;
  let statusRegion = null;

  class SupersededRequestError extends Error {
    constructor(message = "Yêu cầu đã được thay thế bởi dữ liệu mới hơn.") {
      super(message);
      this.name = "SupersededRequestError";
    }
  }

  function isSuperseded(error) {
    return error?.name === "AbortError" || error?.name === "SupersededRequestError";
  }

  function resolveHost(host) {
    if (!host) return null;
    if (typeof host === "string") return document.querySelector(host);
    return host;
  }

  function formatRefreshTime(value) {
    if (!value) return "";
    try {
      return new Intl.DateTimeFormat("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(new Date(value));
    } catch (_) {
      return "";
    }
  }

  // Loading chrome removed: no global status bar and no per-section banner/skeleton.
  // Data renders directly as the server returns it. These stay as no-ops so the
  // status updaters below short-circuit without touching the DOM.
  function ensureStatusRegion() {
    return null;
  }

  function ensureHostFeedback() {
    return null;
  }

  function emit(detail) {
    global.dispatchEvent(new CustomEvent("tkda:data-state", { detail }));
  }

  function updateGlobalStatus(detail) {
    const region = ensureStatusRegion();
    if (!region) return;
    const text = region.querySelector(".tkda-data-status-text");
    const time = region.querySelector("time");
    region.dataset.state = detail.status;
    region.classList.toggle("is-visible", detail.status === "loading" || detail.status === "error");
    if (detail.status === "loading") text.textContent = detail.background
      ? `Đang cập nhật ${detail.label.toLowerCase()}…`
      : `Đang tải ${detail.label.toLowerCase()}…`;
    if (detail.status === "error") text.textContent = `Không cập nhật được ${detail.label.toLowerCase()}`;
    if (detail.status === "success") text.textContent = `${detail.label} đã cập nhật`;
    if (time) time.textContent = detail.fetchedAt ? formatRefreshTime(detail.fetchedAt) : "";
  }

  function updateHostStatus(detail) {
    const host = resolveHost(detail.host);
    const feedback = ensureHostFeedback(host);
    if (!host || !feedback) return;
    const message = feedback.querySelector(".tkda-data-feedback-message");
    const time = feedback.querySelector("time");
    const retryButton = feedback.querySelector("button");
    let skeleton = host.querySelector(":scope > .tkda-data-skeleton");
    host.classList.toggle("tkda-data-loading", detail.status === "loading");
    host.classList.toggle("tkda-data-first-loading", detail.status === "loading" && !detail.background);
    host.classList.toggle("tkda-data-error", detail.status === "error");
    host.setAttribute("aria-busy", detail.status === "loading" ? "true" : "false");
    feedback.dataset.state = detail.status;
    feedback.classList.toggle("is-visible", ["loading", "error", "success"].includes(detail.status));
    if (detail.status === "loading" && !detail.background && !skeleton) {
      skeleton = document.createElement("div");
      skeleton.className = "tkda-data-skeleton";
      skeleton.setAttribute("aria-hidden", "true");
      skeleton.innerHTML = "<i></i><i></i><i></i>";
      feedback.after(skeleton);
    } else if ((detail.status !== "loading" || detail.background) && skeleton) {
      skeleton.remove();
    }
    if (detail.status === "loading") {
      message.textContent = detail.background ? "Đang cập nhật dữ liệu mới…" : "Đang tải dữ liệu…";
    } else if (detail.status === "error") {
      message.textContent = detail.error?.message || "Không tải được dữ liệu.";
    } else {
      message.textContent = "Đã cập nhật";
    }
    time.textContent = detail.fetchedAt ? `Lúc ${formatRefreshTime(detail.fetchedAt)}` : "";
    retryButton.hidden = detail.status === "loading" || typeof detail.retry !== "function";
    retryButton.textContent = detail.status === "error" ? "Thử lại" : "Làm mới";
    retryButton.onclick = typeof detail.retry === "function" ? () => detail.retry({ force: true, background: true }) : null;
  }

  function publish(detail) {
    updateGlobalStatus(detail);
    updateHostStatus(detail);
    emit(detail);
  }

  async function run(config, task) {
    const options = typeof config === "string" ? { key: config } : { ...config };
    const key = String(options.key || "global");
    const group = String(options.group || key);
    const previous = entries.get(key);
    const staleMs = Number(options.staleMs ?? DEFAULT_STALE_MS);
    const now = Date.now();
    if (!options.force && previous?.status === "success" && now - previous.fetchedAt < staleMs) {
      if (typeof options.onFresh === "function") options.onFresh(previous);
      return previous.value;
    }
    if (!options.force && previous?.status === "loading" && previous.promise) return previous.promise;

    const priorGroup = groups.get(group);
    priorGroup?.controller.abort();
    const controller = new AbortController();
    const id = ++sequence;
    const label = options.label || "Dữ liệu";
    const background = Boolean(previous?.fetchedAt || options.background);
    const state = {
      ...previous,
      id,
      key,
      group,
      status: "loading",
      startedAt: now,
      controller,
      label,
      host: options.host,
      retry: options.retry,
    };
    groups.set(group, state);
    entries.set(key, state);
    publish({ ...state, background });

    const context = {
      id,
      key,
      group,
      signal: controller.signal,
      requestId: `ui-${now.toString(36)}-${id.toString(36)}`,
      isCurrent: () => groups.get(group)?.id === id && !controller.signal.aborted,
      commit(callback) {
        if (!this.isCurrent()) throw new SupersededRequestError();
        return callback();
      },
      assertCurrent() {
        if (!this.isCurrent()) throw new SupersededRequestError();
      },
    };

    const promise = Promise.resolve()
      .then(() => task(context))
      .then((value) => {
        context.assertCurrent();
        const fetchedAt = Date.now();
        const success = { ...state, status: "success", value, fetchedAt, error: null, promise: null };
        entries.set(key, success);
        if (groups.get(group)?.id === id) groups.delete(group);
        publish({ ...success, background: false });
        return value;
      })
      .catch((error) => {
        if (isSuperseded(error) || !context.isCurrent()) {
          if (groups.get(group)?.id === id) groups.delete(group);
          if (entries.get(key)?.id === id) entries.set(key, { ...state, status: "stale", fetchedAt: 0, promise: null });
          emit({ ...state, status: "superseded", error });
          return undefined;
        }
        const failed = { ...state, status: "error", error, promise: null };
        entries.set(key, failed);
        if (groups.get(group)?.id === id) groups.delete(group);
        publish({ ...failed, background });
        throw error;
      });
    state.promise = promise;
    return promise;
  }

  function cancelGroup(group) {
    const normalized = String(group);
    const state = groups.get(normalized);
    state?.controller.abort();
    if (state && entries.get(state.key)?.id === state.id) {
      entries.set(state.key, { ...state, status: "stale", fetchedAt: 0, promise: null });
    }
    groups.delete(normalized);
  }

  function cancelMatching(prefix) {
    const value = String(prefix || "");
    [...groups.entries()].forEach(([group, state]) => {
      if (!group.startsWith(value)) return;
      state.controller.abort();
      if (entries.get(state.key)?.id === state.id) {
        entries.set(state.key, { ...state, status: "stale", fetchedAt: 0, promise: null });
      }
      groups.delete(group);
    });
  }

  function invalidate(match) {
    const predicate = typeof match === "function"
      ? match
      : (entry, key) => key.startsWith(String(match || ""));
    [...entries.entries()].forEach(([key, entry]) => {
      if (predicate(entry, key)) entries.set(key, { ...entry, status: "stale", fetchedAt: 0 });
    });
  }

  function setActiveResource(resource) {
    activeResource = resource ? {
      staleMs: DEFAULT_STALE_MS,
      activatedAt: Date.now(),
      ...resource,
    } : null;
    ensureStatusRegion();
  }

  async function refreshActive({ force = false } = {}) {
    if (!activeResource?.refresh) return;
    const entry = activeResource.key ? entries.get(activeResource.key) : null;
    const staleFor = Date.now() - Number(entry?.fetchedAt || activeResource.activatedAt || 0);
    if (!force && entry?.status === "success" && staleFor < activeResource.staleMs) return;
    try {
      await activeResource.refresh({ force: true, background: Boolean(entry?.fetchedAt) });
      if (activeResource) activeResource.activatedAt = Date.now();
    } catch (_) {
      // The owning view renders the actionable error state.
    }
  }

  function getState(key) {
    return entries.get(String(key)) || null;
  }

  function initAutoRefresh() {
    ensureStatusRegion();
    // Chỉ làm mới khi tab thực sự quay lại từ trạng thái ẩn, hoặc khi có mạng lại.
    //
    // Cố ý KHÔNG nghe `focus` trên window: sự kiện đó bắn cả khi đóng modal hay
    // khi con trỏ quay lại cửa sổ, tức nhiều lần mỗi phút trong lúc thao tác bình
    // thường. Vì activeResource.staleMs = 0 nên mỗi lần bắn là một lần tải lại
    // đầy đủ: đo được 5 lần focus → 166 request, bảng lương dựng lại 20 lần.
    // `visibilitychange` phủ đúng nhu cầu thật (chuyển tab đi rồi quay lại) mà
    // không bắn trong lúc người dùng đang làm việc trên chính màn hình đó.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refreshActive();
    });
    global.addEventListener("online", () => refreshActive({ force: true }));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAutoRefresh, { once: true });
  } else {
    initAutoRefresh();
  }

  global.TKDADataCoordinator = Object.freeze({
    DEFAULT_STALE_MS,
    SupersededRequestError,
    isSuperseded,
    run,
    cancelGroup,
    cancelMatching,
    invalidate,
    setActiveResource,
    refreshActive,
    getState,
  });
})(window);
