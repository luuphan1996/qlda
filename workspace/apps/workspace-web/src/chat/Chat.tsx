import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { groupProjectRooms, projectNameOf, projectRoomLabel, projectRoomMeta, sortProjectRooms } from "./project-rooms";
import {
  api,
  workspaceEventStream,
  type Bootstrap,
  type Channel,
  type ChannelTag,
  type Message,
  type MessageRevision,
  type Participant,
  type SendPayload,
} from "../api";
import { AssignDialog } from "./AssignDialog";
import { Composer } from "./Composer";
import { MessageItem, type MessageActions } from "./MessageItem";
import { RoomDialog } from "./RoomDialog";
import { DirectDialog } from "./DirectDialog";
import { MeetingDialog } from "../meetings/MeetingDialog";
import { RoomInfo, type InfoTab } from "./RoomInfo";
import { Popover } from "./Popover";
import { RefreshTick } from "./WorkCards";
import { FileViewer, type ViewerFile } from "./FileViewer";
import { PresenceContext, typingText, type Presence } from "./live";
import { dayLabel, fold, isGrouped, labelInfo, sameDay } from "./text";
import { navigate, type Route } from "../route";
import "./chat.css";
import "./live.css";

const PAGE = 50;
const ROOM_CREATORS = ["project-admin", "department-leadership", "project-manager"];
const PROGRESS_ROLES = ["project-admin", "department-leadership", "project-manager", "project-leader"];

function remember(key: string, value?: string) {
  try {
    if (value === undefined) return localStorage.getItem(key) || "";
    localStorage.setItem(key, value);
  } catch {
    /* chỉ là tiện ích ghi nhớ phòng đang mở */
  }
  return "";
}

// Làm mới chỉ tải trang tin mới nhất; giữ các tin cũ hơn người dùng đã cuộn tải thêm.
function mergeLatest(previous: Message[], latest: Message[]) {
  if (!latest.length) return latest;
  const oldest = latest[0].createdAt;
  return [...previous.filter((m) => m.createdAt < oldest), ...latest];
}

function canWriteIn(channel?: Channel) {
  if (!channel) return false;
  if (channel.memberRole === "viewer") return false;
  return !channel.isReadOnly || channel.canManage;
}

function channelIcon(channel: Channel) {
  if (channel.type === "announcement") return "📣";
  const meta = channel.projectId ? projectRoomMeta(channel) : null;
  if (meta) return meta.icon;
  if (channel.type === "direct") return channel.name.slice(0, 1).toUpperCase();
  if (channel.membershipMode === "restricted") return "🔒";
  return "#";
}

function relativeTime(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  if (date.toDateString() === now.toDateString()) return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const days = Math.floor((now.setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 1) return "Hôm qua";
  if (days < 7) return ["CN", "T2", "T3", "T4", "T5", "T6", "T7"][date.getDay()];
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

export function Chat({ boot, onRefresh, route }: { boot: Bootstrap; onRefresh: () => Promise<void>; route?: Route }) {
  const me = boot.actor;
  const [channelId, setChannelId] = useState(() => {
    const linked = route?.params.get("channel") || "";
    if (boot.channels.some((c) => c.id === linked)) return linked;
    const saved = remember("wc.channel");
    return boot.channels.some((c) => c.id === saved) ? saved : boot.channels[0]?.id || "";
  });
  // Liên kết "#/chat?channel=…&message=…" (từ Hộp việc, Hôm nay…): mở phòng
  // rồi nhảy tới tin sau khi tải xong.
  const pendingJump = useRef(route?.params.get("message") || "");
  useEffect(() => {
    const linked = route?.params.get("channel") || "";
    if (!linked) return;
    if (boot.channels.some((c) => c.id === linked)) setChannelId(linked);
    pendingJump.current = route?.params.get("message") || "";
  }, [route?.params.toString()]);
  const channel = boot.channels.find((c) => c.id === channelId) || boot.channels[0];
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState("");
  const [tags, setTags] = useState<ChannelTag[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [threadRoot, setThreadRoot] = useState<Message>();
  const [threadMessages, setThreadMessages] = useState<Message[]>([]);
  const [quote, setQuote] = useState<Message>();
  const [threadQuote, setThreadQuote] = useState<Message>();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [history, setHistory] = useState<{ message: Message; rows: MessageRevision[] }>();
  const [recallTarget, setRecallTarget] = useState<Message>();
  const [firstUnreadId, setFirstUnreadId] = useState<string>();
  const [newBelow, setNewBelow] = useState(false);
  const [highlightId, setHighlightId] = useState("");
  const [roomDialog, setRoomDialog] = useState<"new" | "edit" | "">("");
  const [directDialog, setDirectDialog] = useState(false);
  const [meetingDialog, setMeetingDialog] = useState(false);
  const [roomFilter, setRoomFilter] = useState("");
  // Dự án đang mở rộng trong danh sách; dự án chứa phòng đang xem luôn mở.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [mobileRoom, setMobileRoom] = useState(false);
  const [dropped, setDropped] = useState<File[] | null>(null);
  const [error, setError] = useState("");
  const [assignTarget, setAssignTarget] = useState<Message>();
  const [infoTab, setInfoTab] = useState<InfoTab | "">("");
  const [showHidden, setShowHidden] = useState(false);
  const [roomMenu, setRoomMenu] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const [presence, setPresence] = useState<Presence>({ online: new Set(), lastSeen: {} });
  // "phòng|tin gốc luồng" → người đang gõ (hết hạn sau 6 giây không có tín hiệu).
  const [typing, setTyping] = useState<Record<string, Record<string, { name: string; until: number }>>>({});
  const [viewer, setViewer] = useState<ViewerFile>();

  const list = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const scrollMode = useRef<"initial" | "follow" | "bottom" | "prepend">("initial");
  const prependFrom = useRef(0);
  const lastId = useRef("");
  const seq = useRef(0);
  const threadRef = useRef<Message | undefined>(undefined);
  threadRef.current = threadRoot;

  const filtering = Boolean(search || pinnedOnly || tagFilter);
  const canWrite = canWriteIn(channel);
  // Hộp việc chỉ cho Admin/BLĐ/PM tạo việc gốc; backend kiểm tra lại.
  const canAssign = canWrite && ROOM_CREATORS.includes(me.role);
  // Nhập tiến độ: phòng thuộc dự án và vai trò có thể ghi sản lượng (backend kiểm lại theo dự án).
  const canImportProgress = canWrite && Boolean(channel?.projectId) && PROGRESS_ROLES.includes(me.role);
  const names = useMemo(() => participants.map((p) => p.name), [participants]);
  const hashtags = useMemo(() => tags.filter((t) => t.kind === "hashtag").map((t) => t.tag), [tags]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // onRefresh của App đổi identity mỗi lần App render (sau mỗi bootstrap).
  // Nếu để nó trong deps của load thì effect nạp phòng chạy lại, xóa trắng
  // danh sách tin và nhảy cuộn sau mỗi lần đánh dấu đã đọc.
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const markRead = useCallback(async (rows: Message[]) => {
    const latest = rows.at(-1);
    if (!latest || latest.readByMe || document.visibilityState !== "visible") return;
    const result = await api.markRead(latest.id).catch(() => ({ marked: 0 }));
    if (result.marked > 0) await onRefreshRef.current().catch(() => undefined);
  }, []);

  const load = useCallback(
    async (reset: boolean) => {
      if (!channel) return;
      const id = ++seq.current;
      const rows = await api.messages(channel.id, {
        q: search,
        pinned: pinnedOnly,
        tag: tagFilter,
        limit: PAGE,
      });
      if (id !== seq.current) return;
      if (reset) {
        setHasMore(rows.length === PAGE);
        setFirstUnreadId(filtering ? undefined : rows.find((m) => !m.readByMe && m.actorId !== me.id)?.id);
      }
      setMessages((previous) => (reset || filtering ? rows : mergeLatest(previous, rows)));
      setLoading(false);
      if (!filtering) void markRead(rows);
    },
    [channel?.id, search, pinnedOnly, tagFilter, filtering, me.id, markRead],
  );

  const loadThread = useCallback(async (root: Message) => {
    const rows = await api.messages(root.channelId, { parentId: root.id, limit: 100 });
    if (threadRef.current?.id !== root.id) return;
    setThreadMessages(rows);
    const latest = rows.at(-1);
    if (latest && !latest.readByMe) void api.markRead(latest.id).catch(() => undefined);
  }, []);

  const loadTags = useCallback(() => {
    if (channel) api.channelTags(channel.id).then(setTags).catch(() => setTags([]));
  }, [channel?.id]);

  // Đổi phòng: nạp lại mọi thứ.
  useEffect(() => {
    if (!channel) return;
    remember("wc.channel", channel.id);
    setThreadRoot(undefined);
    setQuote(undefined);
    setEditingId(null);
    setTagFilter("");
    setPinnedOnly(false);
    setSearchInput("");
    setSearch("");
    setParticipants([]);
    api.participants(channel.id).then(setParticipants).catch(() => setParticipants([]));
    loadTags();
  }, [channel?.id]);

  // Đổi phòng hoặc bộ lọc: tải trang mới nhất và cuộn về vị trí phù hợp.
  useEffect(() => {
    if (!channel) return;
    setLoading(true);
    setMessages([]);
    setNewBelow(false);
    scrollMode.current = "initial";
    void load(true).catch((reason) => setError(reason.message));
  }, [load]);

  // Realtime: một kết nối SSE cho cả màn chat, tự nối lại khi rớt; thêm
  // polling thưa làm lưới an toàn khi proxy chặn stream.
  const refresh = useRef<() => void>(() => undefined);
  refresh.current = () => {
    setTick((t) => t + 1);
    void load(false).catch(() => undefined);
    if (threadRef.current) void loadThread(threadRef.current).catch(() => undefined);
    loadTags();
  };
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    const trigger = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => refresh.current(), 250);
    };
    const syncPresence = () =>
      api
        .presence()
        .then((snapshot) => setPresence({ online: new Set(snapshot.online.map(String)), lastSeen: snapshot.lastSeen }))
        .catch(() => undefined);
    (async () => {
      while (!controller.signal.aborted) {
        await workspaceEventStream(
          {
            change: trigger,
            // Nối (lại) xong mới lấy ảnh chụp online để không lỡ sự kiện.
            ready: () => void syncPresence(),
            typing: (event) => {
              const key = `${event.channelId}|${event.parentMessageId || ""}`;
              setTyping((current) => ({
                ...current,
                [key]: { ...(current[key] || {}), [event.userId]: { name: event.name, until: Date.now() + 6000 } },
              }));
            },
            presence: (event) =>
              setPresence((current) => {
                const online = new Set(current.online);
                if (event.online) online.add(String(event.userId));
                else online.delete(String(event.userId));
                return {
                  online,
                  lastSeen: event.online ? current.lastSeen : { ...current.lastSeen, [event.userId]: event.at },
                };
              }),
          },
          controller.signal,
        ).catch(() => undefined);
        if (controller.signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    })();
    // Dọn "đang gõ" đã hết hạn.
    const sweep = window.setInterval(
      () =>
        setTyping((current) => {
          const now = Date.now();
          let changed = false;
          const next: typeof current = {};
          for (const [key, users] of Object.entries(current)) {
            const alive = Object.fromEntries(Object.entries(users).filter(([, u]) => u.until > now));
            if (Object.keys(alive).length !== Object.keys(users).length) changed = true;
            if (Object.keys(alive).length) next[key] = alive;
          }
          return changed ? next : current;
        }),
      1500,
    );
    const poll = window.setInterval(() => refresh.current(), 30000);
    const visible = () => document.visibilityState === "visible" && refresh.current();
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearInterval(poll);
      window.clearInterval(sweep);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const newest = messages.at(-1)?.id || "";
    const appended = newest !== lastId.current;
    lastId.current = newest;
    if (scrollMode.current === "prepend") {
      el.scrollTop += el.scrollHeight - prependFrom.current;
      scrollMode.current = "follow";
      return;
    }
    if (scrollMode.current === "initial" && messages.length) {
      const divider = el.querySelector(".wc-unread-divider");
      if (divider) divider.scrollIntoView({ block: "center" });
      else el.scrollTop = el.scrollHeight;
      scrollMode.current = "follow";
      return;
    }
    if (scrollMode.current === "bottom" || (appended && nearBottom.current)) {
      el.scrollTop = el.scrollHeight;
      scrollMode.current = "follow";
      setNewBelow(false);
    } else if (appended && messages.length) setNewBelow(true);
  }, [messages]);

  async function loadOlder() {
    if (!channel || !messages.length) return;
    const rows = await api.messages(channel.id, {
      q: search,
      pinned: pinnedOnly,
      tag: tagFilter,
      before: messages[0].createdAt,
      limit: PAGE,
    });
    prependFrom.current = list.current?.scrollHeight || 0;
    scrollMode.current = "prepend";
    setHasMore(rows.length === PAGE);
    setMessages((current) => [...rows, ...current]);
  }

  function replace(updated: Message) {
    const apply = (rows: Message[]) => rows.map((m) => (m.id === updated.id ? updated : m));
    setMessages(apply);
    setThreadMessages(apply);
    setThreadRoot((root) => (root?.id === updated.id ? updated : root));
  }

  function run<T>(task: Promise<T>) {
    return task.catch((reason) => {
      setError(reason instanceof Error ? reason.message : "Thao tác thất bại");
      throw reason;
    });
  }

  async function send(payload: SendPayload) {
    if (!channel) return;
    setError("");
    await api.send(channel.id, payload);
    setFirstUnreadId(undefined);
    scrollMode.current = "bottom";
    await load(false);
    if (payload.body.includes("#")) loadTags();
  }

  async function sendReply(payload: SendPayload) {
    if (!threadRoot) return;
    await api.reply(threadRoot.id, payload);
    await loadThread(threadRoot);
    void load(false);
  }

  const openThread = useCallback(
    (m: Message) => {
      setInfoTab("");
      setThreadRoot(m);
      setThreadMessages([]);
      threadRef.current = m;
      void loadThread(m).catch((reason) => setError(reason.message));
    },
    [loadThread],
  );

  function jumpTo(id: string) {
    const el = document.getElementById(`msg-${id}`);
    if (!el) {
      setError("Tin nhắn gốc nằm ở phần cũ hơn, hãy bấm “Xem tin cũ hơn”.");
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(id);
    window.setTimeout(() => setHighlightId(""), 1600);
  }

  const actions = useRef<MessageActions>(null!);
  actions.current = {
    react: (m, emoji) => void run(api.react(m.id, emoji)).then(replace, () => undefined),
    openThread,
    quote: (m) => (threadRef.current && m.parentMessageId ? setThreadQuote(m) : setQuote(m)),
    setLabels: (m, labels) =>
      void run(api.setLabels(m.id, labels)).then((u) => (replace(u), loadTags()), () => undefined),
    pin: (m) => void run(api.pin(m.id)).then(replace, () => undefined),
    edit: async (m, body) => {
      replace(await run(api.editMessage(m.id, body)));
      loadTags();
    },
    recall: setRecallTarget,
    hide: (m) =>
      void run(api.hideMessage(m.id)).then(() => {
        const drop = (rows: Message[]) => rows.filter((row) => row.id !== m.id);
        setMessages(drop);
        setThreadMessages(drop);
      }, () => undefined),
    preview: (file, m) => setViewer({ ...file, actorName: m.actorName, createdAt: m.createdAt }),
    history: (m) =>
      void run(api.messageHistory(m.id)).then((rows) => setHistory({ message: m, rows }), () => undefined),
    filterTag: (tag) => {
      setTagFilter((current) => (current === tag ? "" : tag));
      setMobileRoom(true);
    },
    jumpTo,
    setEditing: setEditingId,
    assign: setAssignTarget,
    importProgress: (m) =>
      void run(api.importProgress(m.id)).then(
        (result) => {
          const done = result.results.filter((r) => r.result === "imported").length;
          const ask = result.results.filter((r) => r.result === "ambiguous" || r.result === "unmatched").length;
          if (!done && ask) setError(`Bot chưa chắc ${ask} dòng — chọn công việc trên thẻ Tiến độ dưới tin.`);
          refresh.current();
          setTick((t) => t + 1);
        },
        () => undefined,
      ),
  };
  // Proxy ổn định để MessageItem (memo) không vẽ lại mỗi lần Chat render.
  const stableActions = useMemo<MessageActions>(
    () => ({
      react: (...a) => actions.current.react(...a),
      openThread: (...a) => actions.current.openThread!(...a),
      quote: (...a) => actions.current.quote(...a),
      setLabels: (...a) => actions.current.setLabels(...a),
      pin: (...a) => actions.current.pin(...a),
      edit: (...a) => actions.current.edit(...a),
      recall: (...a) => actions.current.recall(...a),
      hide: (...a) => actions.current.hide(...a),
      preview: (...a) => actions.current.preview(...a),
      history: (...a) => actions.current.history(...a),
      filterTag: (...a) => actions.current.filterTag(...a),
      jumpTo: (...a) => actions.current.jumpTo(...a),
      setEditing: (...a) => actions.current.setEditing(...a),
      assign: (...a) => actions.current.assign(...a),
      importProgress: (...a) => actions.current.importProgress(...a),
    }),
    [],
  );
  const threadActions = useMemo<MessageActions>(() => ({ ...stableActions, openThread: undefined }), [stableActions]);

  function editLast() {
    const own = [...messages].reverse().find((m) => m.actorId === me.id && m.status === "active");
    if (own) setEditingId(own.id);
  }

  async function confirmRecall() {
    const target = recallTarget;
    setRecallTarget(undefined);
    if (target) replace(await run(api.recallMessage(target.id)).catch(() => target));
  }

  // Tin cuối của mình (luồng chính và luồng trả lời) hiển thị "Đã gửi/Đã xem".
  const lastOwnId = useMemo(
    () => [...messages].reverse().find((m) => m.actorId === me.id && m.messageType === "message" && m.status === "active")?.id,
    [messages, me.id],
  );
  const lastOwnThreadId = useMemo(
    () => [...threadMessages].reverse().find((m) => m.actorId === me.id && m.messageType === "message" && m.status === "active")?.id,
    [threadMessages, me.id],
  );
  useEffect(() => {
    const target = pendingJump.current;
    if (!target || loading || !messages.length) return;
    pendingJump.current = "";
    navigate("chat", { channel: channel?.id });
    void api
      .locateMessage(target)
      .then((where) => {
        if (where.parentMessageId) {
          const parent = messages.find((m) => m.id === where.parentMessageId);
          if (parent) {
            openThread(parent);
            window.setTimeout(() => jumpTo(target), 700);
          } else setError("Tin gốc của luồng nằm ở phần cũ hơn, hãy bấm “Xem tin cũ hơn”.");
        } else window.setTimeout(() => jumpTo(target), 150);
      })
      .catch((reason) => setError(reason.message));
  }, [messages, loading]);

  // Tin của người đang gõ đã tới → tắt "đang soạn tin" của họ ngay.
  useEffect(() => {
    const clear = (key: string, actorId?: string) =>
      actorId &&
      setTyping((current) => {
        if (!current[key]?.[actorId]) return current;
        const { [actorId]: _gone, ...rest } = current[key];
        return { ...current, [key]: rest };
      });
    clear(`${channel?.id}|`, messages.at(-1)?.actorId);
    if (threadRoot) clear(`${channel?.id}|${threadRoot.id}`, threadMessages.at(-1)?.actorId);
  }, [messages, threadMessages]);

  const typingNames = (parentId = "") =>
    Object.values(typing[`${channel?.id}|${parentId}`] || {}).map((u) => u.name);
  const onlineInRoom = participants.filter((p) => presence.online.has(String(p.id))).length;

  // Nhóm phòng như app chat: phòng ghim, phòng TKDA, tin nhắn riêng, rồi từng dự án với bộ kênh
  // Báo cáo · Trao đổi chung · Nhận thiết bị · Quản trị lãnh đạo. Dự án đã hoàn thành không hiện.
  const groups = useMemo(() => {
    const q = fold(roomFilter);
    const live = boot.channels.filter((c) => !c.projectCompleted);
    const match = (c: Channel) => !q || fold(c.name).includes(q);
    const visible = live.filter((c) => !c.hidden && match(c));
    const favorites = visible.filter((c) => c.favorite);
    const rest = visible.filter((c) => !c.favorite);
    return {
      favorites,
      general: rest.filter((c) => !c.projectId && c.type !== "direct"),
      direct: rest.filter((c) => c.type === "direct"),
      projects: groupProjectRooms(rest),
      hidden: live.filter((c) => c.hidden && match(c)),
    };
  }, [boot.channels, roomFilter]);
  // Kênh cùng dự án với phòng đang mở: thanh chọn nhanh trên đầu phòng.
  const siblingRooms = useMemo(
    () => (channel?.projectId ? sortProjectRooms(boot.channels.filter((c) => c.projectId === channel.projectId && !c.hidden)) : []),
    [boot.channels, channel?.projectId],
  );

  async function togglePref(c: Channel, key: "muted" | "favorite" | "hidden") {
    setRoomMenu("");
    try {
      await api.setPrefs(c.id, { [key]: !c[key] });
      await onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể cập nhật phòng");
    }
  }

  function roomRow(c: Channel, label = c.name) {
    const last = c.lastMessage;
    const preview = !last
      ? "Chưa có tin nhắn"
      : last.type === "system"
        ? last.body
        : `${last.actorName === me.name ? "Bạn" : last.actorName.split(" ").at(-1)}: ${last.body}`;
    const unread = c.unreadCount > 0 && !(c.id === channel?.id);
    return (
      <div key={c.id} className={`wc-room-wrap${roomMenu === c.id ? " has-menu" : ""}`}>
        <button
          type="button"
          className={`wc-room${c.id === channel?.id ? " is-active" : ""}${unread && !c.muted ? " is-unread" : ""}${c.muted ? " is-muted" : ""}`}
          onClick={() => {
            setChannelId(c.id);
            setMobileRoom(true);
          }}
        >
          <span className={`wc-room-icon${c.type === "direct" ? " is-direct" : ""}`} style={{ background: c.type === "announcement" ? "#6b4a12" : undefined }}>
            {channelIcon(c)}
          </span>
          <span className="wc-room-text">
            <span className="wc-room-line">
              <span className="wc-room-name">{label}</span>
              {last && <time>{relativeTime(last.createdAt)}</time>}
            </span>
            <span className="wc-room-line">
              <span className="wc-room-preview">{preview}</span>
              <span className="wc-room-badges">
                {c.muted && <i title="Đã tắt thông báo">🔕</i>}
                {c.mentionCount > 0 && <b className="is-at" title="Có người nhắc bạn">@</b>}
                {unread && <b className={c.muted ? "is-quiet" : ""}>{c.unreadCount > 99 ? "99+" : c.unreadCount}</b>}
              </span>
            </span>
          </span>
        </button>
        <button type="button" className="wc-room-more" aria-label={`Tùy chọn phòng ${label}`} onClick={() => setRoomMenu(roomMenu === c.id ? "" : c.id)}>
          ⋯
        </button>
        {roomMenu === c.id && (
          <Popover onClose={() => setRoomMenu("")} className="wc-menu wc-room-pop">
            <button type="button" onClick={() => void togglePref(c, "favorite")}>
              ⭐ {c.favorite ? "Bỏ ghim phòng" : "Ghim lên đầu"}
            </button>
            <button type="button" onClick={() => void togglePref(c, "muted")}>
              {c.muted ? "🔔 Bật thông báo" : "🔕 Tắt thông báo"}
            </button>
            <button type="button" onClick={() => void togglePref(c, "hidden")}>
              🙈 {c.hidden ? "Hiện phòng" : "Ẩn phòng"}
            </button>
            <button
              type="button"
              onClick={() => {
                setRoomMenu("");
                setChannelId(c.id);
                setMobileRoom(true);
                setThreadRoot(undefined);
                setInfoTab("overview");
              }}
            >
              ⓘ Thông tin phòng
            </button>
          </Popover>
        )}
      </div>
    );
  }

  function openInfo(tab: InfoTab = "overview") {
    setThreadRoot(undefined);
    setInfoTab(tab);
  }

  // Nhảy tới tin từ kho tệp/liên kết/ghim; tin trả lời thì mở luồng của nó.
  function jumpFromInfo(messageId: string, parentId: string | null) {
    if (!parentId) return jumpTo(messageId);
    const parent = messages.find((m) => m.id === parentId);
    if (!parent) {
      setError("Tin gốc của luồng nằm ở phần cũ hơn, hãy bấm “Xem tin cũ hơn”.");
      return;
    }
    openThread(parent);
    window.setTimeout(() => jumpTo(messageId), 600);
  }

  if (!channel)
    return (
      <div className="wc-empty-state">
        <h2>Chưa có phòng trao đổi</h2>
        <p>Bạn chưa được thêm vào phòng nào. Liên hệ PM hoặc Admin.</p>
      </div>
    );

  const activeTag = tagFilter ? labelInfo(tagFilter)?.label || `#${tagFilter}` : "";

  return (
    <PresenceContext.Provider value={presence}>
    <RefreshTick.Provider value={tick}>
    <div className={`wc-chat${mobileRoom ? " show-room" : ""}${threadRoot || infoTab ? " has-thread" : ""}`}>
      <aside className="wc-rooms">
        <header>
          <h3>Trao đổi</h3>
          {ROOM_CREATORS.includes(me.role) && (
            <button type="button" title="Tạo phòng" onClick={() => setRoomDialog("new")}>
              ＋
            </button>
          )}
        </header>
        <input
          className="wc-room-filter"
          value={roomFilter}
          onChange={(e) => setRoomFilter(e.target.value)}
          placeholder="Tìm phòng…"
          aria-label="Tìm phòng"
        />
        <nav>
          {groups.favorites.length > 0 && (
            <section>
              <h4>⭐ Đã ghim</h4>
              {groups.favorites.map((c) => roomRow(c))}
            </section>
          )}
          {groups.general.length > 0 && (
            <section>
              <h4>Phòng TKDA</h4>
              {groups.general.map((c) => roomRow(c))}
            </section>
          )}
          <section>
            <h4 className="wc-dm-head">
              <span>Tin nhắn trực tiếp</span>
              <button type="button" title="Tin nhắn mới" aria-label="Tin nhắn mới" onClick={() => setDirectDialog(true)}>
                ＋
              </button>
            </h4>
            {groups.direct.length ? (
              groups.direct.map((c) => roomRow(c))
            ) : (
              <p className="wc-dm-empty">Chưa có tin nhắn riêng.</p>
            )}
          </section>
          {groups.projects.length > 0 && <h4 className="wc-proj-heading">Dự án</h4>}
          {groups.projects.map((g) => {
            const isOpen = Boolean(roomFilter) || (expanded[g.id] ?? g.id === channel?.projectId);
            return (
              <section key={g.id} className={`wc-proj${isOpen ? " is-open" : ""}${g.id === channel?.projectId ? " is-current" : ""}`}>
                <button
                  type="button"
                  className="wc-proj-head"
                  aria-expanded={isOpen}
                  onClick={() => setExpanded((s) => ({ ...s, [g.id]: !isOpen }))}
                >
                  <span className="wc-proj-caret" aria-hidden>{isOpen ? "▾" : "▸"}</span>
                  <span className="wc-proj-name">{g.name}</span>
                  {g.mentions > 0 && <b className="is-at" title="Có người nhắc bạn">@</b>}
                  {!isOpen && g.unread > 0 && <b>{g.unread > 99 ? "99+" : g.unread}</b>}
                </button>
                {isOpen && <div className="wc-proj-rooms">{g.channels.map((c) => roomRow(c, projectRoomLabel(c)))}</div>}
              </section>
            );
          })}
          {groups.hidden.length > 0 && (
            <section>
              <h4>
                <button type="button" aria-expanded={showHidden} onClick={() => setShowHidden((v) => !v)}>
                  <span>{showHidden ? "▾" : "▸"}</span>🙈 Đã ẩn ({groups.hidden.length})
                </button>
              </h4>
              {showHidden && groups.hidden.map((c) => roomRow(c))}
            </section>
          )}
        </nav>
      </aside>

      <section
        className="wc-room-view"
        onDragOver={(e) => canWrite && e.dataTransfer.types.includes("Files") && e.preventDefault()}
        onDrop={(e) => {
          if (!canWrite || !e.dataTransfer.files.length) return;
          e.preventDefault();
          setDropped(Array.from(e.dataTransfer.files));
        }}
      >
        <header className="wc-room-head">
          <button type="button" className="wc-back" aria-label="Danh sách phòng" onClick={() => setMobileRoom(false)}>
            ‹
          </button>
          <button type="button" className="wc-room-title" title="Xem thông tin phòng" onClick={() => openInfo("overview")}>
            <h2>
              <span>{channelIcon(channel)}</span> {siblingRooms.length > 1 ? projectNameOf(channel) : channel.name}
              {channel.muted && <i title="Đã tắt thông báo"> 🔕</i>}
            </h2>
            <small>
              {channel.description && `${channel.description} · `}
              {channel.membershipMode === "restricted" ? `${channel.memberCount} thành viên` : `${participants.length} người trong phạm vi`}
              {onlineInRoom > 0 && (
                <>
                  {" · "}
                  <span className="wc-online-count">● {onlineInRoom} đang hoạt động</span>
                </>
              )}
              {channel.isReadOnly && " · Chỉ quản lý được đăng"}
            </small>
          </button>
          <div className="wc-room-actions">
            {searchOpen || searchInput ? (
              <input
                type="search"
                value={searchInput}
                autoFocus
                onChange={(e) => setSearchInput(e.target.value)}
                onBlur={() => !searchInput && setSearchOpen(false)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchInput("");
                    setSearchOpen(false);
                  }
                }}
                placeholder="Tìm trong phòng…"
                aria-label="Tìm trong phòng"
              />
            ) : (
              <button type="button" title="Tìm trong phòng" onClick={() => setSearchOpen(true)}>
                🔍
              </button>
            )}
            <button
              type="button"
              className={pinnedOnly ? "is-on" : ""}
              aria-pressed={pinnedOnly}
              title="Chỉ tin đã ghim"
              onClick={() => setPinnedOnly((v) => !v)}
            >
              📌
            </button>
            {canWrite && (
              <button type="button" title="Đặt lịch họp" onClick={() => setMeetingDialog(true)}>
                📅
              </button>
            )}
            <button type="button" title="Thành viên" onClick={() => openInfo("members")}>
              👥
            </button>
            <button type="button" title="Tệp đã chia sẻ" onClick={() => openInfo("files")}>
              📁
            </button>
            <button
              type="button"
              className={infoTab ? "is-on" : ""}
              aria-pressed={Boolean(infoTab)}
              title="Thông tin phòng"
              onClick={() => (infoTab ? setInfoTab("") : openInfo("overview"))}
            >
              ⓘ
            </button>
          </div>
        </header>
        {siblingRooms.length > 1 && (
          <nav className="wc-proj-tabs" aria-label="Kênh của dự án">
            {siblingRooms.map((c) => {
              const meta = projectRoomMeta(c);
              const on = c.id === channel.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={on ? "is-on" : ""}
                  aria-current={on ? "page" : undefined}
                  title={meta?.hint || c.description}
                  onClick={() => {
                    setChannelId(c.id);
                    setThreadRoot(undefined);
                  }}
                >
                  <span aria-hidden>{channelIcon(c)}</span>
                  {projectRoomLabel(c)}
                  {!on && c.unreadCount > 0 && <b>{c.unreadCount > 99 ? "99+" : c.unreadCount}</b>}
                </button>
              );
            })}
          </nav>
        )}

        {tags.length > 0 && (
          <div className="wc-tagbar" aria-label="Lọc theo nhãn và thẻ">
            {tags.map((t) => {
              const info = t.kind === "label" ? labelInfo(t.tag) : undefined;
              return (
                <button
                  key={`${t.kind}-${t.tag}`}
                  type="button"
                  className={`wc-chip${t.kind === "label" ? " is-label" : ""}${tagFilter === t.tag ? " is-on" : ""}`}
                  style={info ? { ["--c" as string]: info.color } : undefined}
                  onClick={() => setTagFilter((cur) => (cur === t.tag ? "" : t.tag))}
                >
                  {info ? info.label : `#${t.tag}`}
                  <small>{t.count}</small>
                </button>
              );
            })}
          </div>
        )}

        {filtering && (
          <div className="wc-filter-note">
            Đang lọc{search && ` “${search}”`}
            {pinnedOnly && " · tin đã ghim"}
            {activeTag && ` · ${activeTag}`} — {messages.length} tin
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setSearch("");
                setPinnedOnly(false);
                setTagFilter("");
              }}
            >
              Bỏ lọc
            </button>
          </div>
        )}
        {error && (
          <output className="wc-error">
            {error}
            <button type="button" aria-label="Đóng" onClick={() => setError("")}>
              ×
            </button>
          </output>
        )}

        <div
          className="wc-timeline"
          ref={list}
          onScroll={(e) => {
            const el = e.currentTarget;
            nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
            if (nearBottom.current) setNewBelow(false);
          }}
        >
          {hasMore && (
            <button type="button" className="wc-older" onClick={() => void run(loadOlder()).catch(() => undefined)}>
              Xem tin cũ hơn
            </button>
          )}
          {loading && <p className="wc-muted">Đang tải tin nhắn…</p>}
          {!loading && !messages.length && (
            <div className="wc-empty-room">
              <b>{filtering ? "Không có tin phù hợp" : "Chưa có tin nhắn"}</b>
              <span>
                {filtering
                  ? "Thử bỏ bớt bộ lọc."
                  : canWrite
                    ? "Bắt đầu trao đổi — gõ @ để nhắc tên, # để gắn thẻ chủ đề."
                    : "Phòng này chưa có thông báo."}
              </span>
            </div>
          )}
          {messages.map((m, index) => {
            const prev = messages[index - 1];
            const newDay = !prev || !sameDay(prev.createdAt, m.createdAt);
            const unreadHere = m.id === firstUnreadId;
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="wc-day">
                    <span>{dayLabel(m.createdAt)}</span>
                  </div>
                )}
                {unreadHere && (
                  <div className="wc-unread-divider">
                    <span>Tin nhắn mới</span>
                  </div>
                )}
                <MessageItem
                  message={m}
                  grouped={!newDay && !unreadHere && isGrouped(prev, m) && !m.metadata.quote}
                  meId={me.id}
                  meName={me.name}
                  canManage={channel.canManage}
                  canWrite={canWrite}
                  canAssign={canAssign}
                  canImportProgress={canImportProgress}
                  names={names}
                  editing={editingId === m.id}
                  highlighted={highlightId === m.id}
                  showSeen={m.id === lastOwnId}
                  actions={stableActions}
                />
              </Fragment>
            );
          })}
        </div>
        <TypingLine names={typingNames()} />
        {newBelow && (
          <button
            type="button"
            className="wc-new-below"
            onClick={() => {
              list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
              setNewBelow(false);
            }}
          >
            ↓ Có tin mới
          </button>
        )}

        {canWrite ? (
          <Composer
            draftKey={`room-${channel.id}`}
            placeholder={`Nhắn tới ${channel.name}`}
            participants={participants}
            meId={me.id}
            hashtags={hashtags}
            quote={quote}
            onClearQuote={() => setQuote(undefined)}
            droppedFiles={dropped}
            onDroppedConsumed={() => setDropped(null)}
            upload={(file) => api.uploadAttachment(channel.id, file)}
            onSend={send}
            onEditLast={editLast}
            onTyping={() => void api.typing(channel.id).catch(() => undefined)}
          />
        ) : (
          <p className="wc-readonly">
            {channel.memberRole === "viewer"
              ? "Bạn chỉ có quyền xem phòng này."
              : "Chỉ quản lý phòng được đăng tin. Bạn vẫn có thể thả cảm xúc."}
          </p>
        )}
      </section>

      {threadRoot && (
        <aside className="wc-thread" aria-label="Luồng trả lời">
          <header>
            <div>
              <span className="wc-eyebrow">LUỒNG TRẢ LỜI</span>
              <h3>{Math.max(threadRoot.replyCount, threadMessages.length)} trả lời</h3>
            </div>
            <button type="button" aria-label="Đóng luồng" onClick={() => setThreadRoot(undefined)}>
              ×
            </button>
          </header>
          <div className="wc-thread-body">
            <MessageItem
              message={threadRoot}
              grouped={false}
              meId={me.id}
              meName={me.name}
              canManage={channel.canManage}
              canWrite={canWrite}
              canAssign={canAssign}
              canImportProgress={canImportProgress}
              names={names}
              inThread
              editing={editingId === threadRoot.id}
              actions={threadActions}
            />
            <div className="wc-thread-sep">
              <span>{threadMessages.length} phản hồi</span>
            </div>
            {threadMessages.map((m, index) => (
              <MessageItem
                key={m.id}
                message={m}
                grouped={isGrouped(threadMessages[index - 1], m) && !m.metadata.quote}
                meId={me.id}
                meName={me.name}
                canManage={channel.canManage}
                canWrite={canWrite}
                canAssign={false}
                names={names}
                inThread
                editing={editingId === m.id}
                highlighted={highlightId === m.id}
                showSeen={m.id === lastOwnThreadId}
                actions={threadActions}
              />
            ))}
          </div>
          <TypingLine names={typingNames(threadRoot.id)} />
          {canWrite && threadRoot.status === "active" && (
            <Composer
              draftKey={`thread-${threadRoot.id}`}
              placeholder="Trả lời trong luồng…"
              participants={participants}
              meId={me.id}
              hashtags={hashtags}
              quote={threadQuote}
              onClearQuote={() => setThreadQuote(undefined)}
              upload={(file) => api.uploadAttachment(channel.id, file)}
              onSend={sendReply}
              onTyping={() => void api.typing(channel.id, threadRoot.id).catch(() => undefined)}
              autoFocus
            />
          )}
        </aside>
      )}

      {infoTab && !threadRoot && (
        <RoomInfo
          channel={channel}
          me={me}
          tab={infoTab}
          onTab={setInfoTab}
          onClose={() => setInfoTab("")}
          onEdit={() => setRoomDialog("edit")}
          onJump={jumpFromInfo}
          onChanged={onRefresh}
          onPreview={(file) => setViewer(file)}
          onLeft={async () => {
            setInfoTab("");
            setChannelId("");
            await onRefresh();
          }}
        />
      )}

      {recallTarget && (
        <div className="modal-backdrop" role="presentation">
          <section className="wc-dialog" role="alertdialog" aria-labelledby="wc-recall-title">
            <h2 id="wc-recall-title">Thu hồi tin nhắn?</h2>
            <p>
              <b>Thu hồi với mọi người</b>: cả phòng thấy “đã thu hồi một tin nhắn”, tệp và cảm xúc bị ẩn. Nội dung cũ vẫn được lưu trong nhật
              ký kiểm soát.
              {"\n"}
              <b>Xóa ở phía tôi</b>: chỉ ẩn khỏi màn hình của bạn, người khác vẫn thấy.
            </p>
            <footer>
              <button type="button" className="ghost" onClick={() => setRecallTarget(undefined)}>
                Hủy
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  const target = recallTarget;
                  setRecallTarget(undefined);
                  if (target) actions.current.hide(target);
                }}
              >
                Xóa ở phía tôi
              </button>
              <button type="button" className="danger" onClick={() => void confirmRecall()}>
                Thu hồi với mọi người
              </button>
            </footer>
          </section>
        </div>
      )}

      {history && (
        <div className="modal-backdrop" role="presentation" onClick={() => setHistory(undefined)}>
          <section className="wc-dialog" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>Lịch sử chỉnh sửa</h2>
              <button type="button" aria-label="Đóng" onClick={() => setHistory(undefined)}>
                ×
              </button>
            </header>
            <article className="wc-history-current">
              <b>Hiện tại</b>
              <p>{history.message.body}</p>
            </article>
            {history.rows.map((row, index) => (
              <article key={`${row.created_at}-${index}`}>
                <b>{row.action === "edit" ? "Bản trước khi sửa" : "Trước khi thu hồi"}</b>
                <time>{new Date(row.created_at).toLocaleString("vi-VN")}</time>
                <p>{row.previous_body}</p>
              </article>
            ))}
          </section>
        </div>
      )}

      {assignTarget && (
        <AssignDialog
          message={assignTarget}
          channel={channel}
          onClose={() => setAssignTarget(undefined)}
          onDone={(updated) => {
            setAssignTarget(undefined);
            replace(updated);
            refresh.current();
          }}
        />
      )}

      {meetingDialog && (
        <MeetingDialog
          channel={channel}
          participants={participants}
          meId={me.id}
          onClose={() => setMeetingDialog(false)}
          onCreated={() => {
            setMeetingDialog(false);
            refresh.current();
          }}
        />
      )}
      {directDialog && (
        <DirectDialog
          onClose={() => setDirectDialog(false)}
          onOpened={async (id) => {
            setDirectDialog(false);
            await onRefresh();
            setChannelId(id);
            setMobileRoom(true);
          }}
        />
      )}
      {roomDialog && (
        <RoomDialog
          boot={boot}
          channel={roomDialog === "edit" ? channel : undefined}
          onClose={() => setRoomDialog("")}
          onSaved={async () => {
            setRoomDialog("");
            await onRefresh();
          }}
        />
      )}

      {viewer && <FileViewer file={viewer} onClose={() => setViewer(undefined)} />}
    </div>
    </RefreshTick.Provider>
    </PresenceContext.Provider>
  );
}

function TypingLine({ names }: { names: string[] }) {
  return (
    <div className="wc-typing" aria-live="polite">
      {names.length > 0 && (
        <>
          <span className="wc-typing-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {typingText(names)}
        </>
      )}
    </div>
  );
}
