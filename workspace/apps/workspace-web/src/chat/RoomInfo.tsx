import { useContext, useEffect, useMemo, useState } from "react";
import {
  api,
  type Channel,
  type ChannelFile,
  type ChannelLink,
  type ChannelRole,
  type FileKind,
  type Message,
  type Participant,
  type RoomInfo as Info,
  type WorkspaceUser,
} from "../api";
import { avatarColor, fileSize, fold } from "./text";
import { RefreshTick } from "./WorkCards";
import { Avatar } from "./MessageItem";
import { lastSeenText, usePresence } from "./live";

export type InfoTab = "overview" | "members" | "files" | "media" | "links" | "pinned";

export const ORG_ROLE: Record<string, string> = {
  "project-admin": "Admin dự án",
  "department-leadership": "Ban lãnh đạo",
  "project-manager": "PM",
  "project-leader": "Leader",
  "project-support": "Support",
};
const ROLE_LABEL: Record<ChannelRole, string> = {
  manager: "Quản lý",
  member: "Thành viên",
  viewer: "Chỉ xem",
};
const ROLE_HINT: Record<ChannelRole, string> = {
  manager: "Đăng tin, quản lý thành viên, đổi tên và thiết lập phòng.",
  member: "Đăng tin, trả lời, gắn nhãn, thả cảm xúc và gửi tệp.",
  viewer: "Chỉ đọc tin và thả cảm xúc, không đăng tin.",
};
const KIND_LABEL: Record<FileKind | "", string> = {
  "": "Tất cả",
  document: "Tài liệu",
  pdf: "PDF",
  sheet: "Bảng tính",
  image: "Ảnh",
  archive: "Tệp nén",
  other: "Khác",
};
const TYPE_LABEL: Record<string, string> = {
  announcement: "Kênh thông báo",
  department: "Phòng TKDA",
  project: "Phòng chung dự án",
  work_group: "Nhóm việc dự án",
};

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function Thumb({ file, onOpen }: { file: ChannelFile; onOpen: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let objectUrl = "";
    let alive = true;
    api
      .fetchAttachmentBlob(file.id)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (alive) setUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id]);
  return (
    <button type="button" className="wc-thumb" title={`${file.name} · ${file.actorName}`} onClick={onOpen}>
      {url ? <img src={url} alt={file.name} /> : <span>…</span>}
    </button>
  );
}

function AddMembers({
  channel,
  existing,
  onDone,
  onCancel,
}: {
  channel: Channel;
  existing: Set<string>;
  onDone: (rows: Participant[]) => void;
  onCancel: () => void;
}) {
  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [role, setRole] = useState<ChannelRole>("member");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api
      .channelCandidates(channel.id)
      .then((rows) => setUsers(rows.filter((u) => !existing.has(u.id))))
      .catch((reason) => setError(reason.message));
  }, [channel.id]);
  const shown = users.filter((u) => !q || fold(`${u.name} ${u.username}`).includes(fold(q)));
  async function save() {
    setSaving(true);
    setError("");
    try {
      onDone(await api.addMembers(channel.id, [...picked], role));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể thêm thành viên");
      setSaving(false);
    }
  }
  return (
    <div className="wc-add-members">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm người để thêm…" autoFocus />
      <div className="wc-pick-list">
        {shown.length === 0 && <p className="wc-muted">Không còn ai phù hợp để thêm.</p>}
        {shown.map((u) => (
          <label key={u.id}>
            <input
              type="checkbox"
              checked={picked.has(u.id)}
              onChange={(e) =>
                setPicked((set) => {
                  const next = new Set(set);
                  if (e.target.checked) next.add(u.id);
                  else next.delete(u.id);
                  return next;
                })
              }
            />
            <Avatar id={u.id} name={u.name} size="xs" />
            <span>
              <b>{u.name}</b>
              <small>
                {u.username} · {ORG_ROLE[u.role] || u.role}
              </small>
            </span>
          </label>
        ))}
      </div>
      <div className="wc-add-bar">
        <select value={role} onChange={(e) => setRole(e.target.value as ChannelRole)} aria-label="Vai trò khi thêm">
          <option value="member">Thành viên</option>
          <option value="viewer">Chỉ xem</option>
          <option value="manager">Quản lý</option>
        </select>
        <button type="button" className="ghost" onClick={onCancel}>
          Hủy
        </button>
        <button type="button" disabled={!picked.size || saving} onClick={() => void save()}>
          Thêm {picked.size || ""}
        </button>
      </div>
      {error && <output className="wc-form-error">{error}</output>}
    </div>
  );
}

export function RoomInfo({
  channel,
  me,
  tab,
  onTab,
  onClose,
  onEdit,
  onJump,
  onChanged,
  onLeft,
  onPreview,
}: {
  channel: Channel;
  me: { id: string; role: string };
  tab: InfoTab;
  onTab: (tab: InfoTab) => void;
  onClose: () => void;
  onEdit: () => void;
  onJump: (messageId: string, parentId: string | null) => void;
  onChanged: () => Promise<void>;
  onLeft: () => Promise<void>;
  onPreview: (file: ChannelFile) => void;
}) {
  const tick = useContext(RefreshTick);
  const presence = usePresence();
  const [info, setInfo] = useState<Info>();
  const [people, setPeople] = useState<Participant[]>([]);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"" | "leave" | "archive">("");
  const [memberQuery, setMemberQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [menuFor, setMenuFor] = useState("");
  const [kind, setKind] = useState<FileKind | "">("");
  const [fileQuery, setFileQuery] = useState("");
  const [sender, setSender] = useState("");
  const [files, setFiles] = useState<{ items: ChannelFile[]; hasMore: boolean; counts: Partial<Record<FileKind, number>> }>();
  const [links, setLinks] = useState<ChannelLink[]>();
  const [pinned, setPinned] = useState<Message[]>();

  const fail = (reason: unknown) => setError(reason instanceof Error ? reason.message : "Thao tác thất bại");
  const loadInfo = () => api.channelInfo(channel.id).then(setInfo).catch(fail);
  const loadPeople = () => api.participants(channel.id).then(setPeople).catch(fail);

  useEffect(() => {
    setError("");
    setConfirm("");
    setAdding(false);
    void loadInfo();
    void loadPeople();
  }, [channel.id, tick]);

  useEffect(() => {
    if (tab !== "files" && tab !== "media") return;
    const timer = setTimeout(() => {
      api
        .channelFiles(channel.id, { kind: tab === "media" ? "image" : kind, q: fileQuery.trim(), sender })
        .then(setFiles)
        .catch(fail);
    }, 250);
    return () => clearTimeout(timer);
  }, [channel.id, tab, kind, fileQuery, sender, tick]);
  useEffect(() => {
    if (tab === "links") api.channelLinks(channel.id).then(setLinks).catch(fail);
    if (tab === "pinned") api.messages(channel.id, { pinned: true, limit: 100 }).then(setPinned).catch(fail);
  }, [channel.id, tab, tick]);

  async function moreFiles() {
    if (!files) return;
    const page = await api.channelFiles(channel.id, {
      kind: tab === "media" ? "image" : kind,
      q: fileQuery.trim(),
      sender,
      offset: files.items.length,
    });
    setFiles({ ...page, items: [...files.items, ...page.items] });
  }

  async function togglePref(key: "muted" | "favorite" | "hidden") {
    if (!info) return;
    try {
      const prefs = await api.setPrefs(channel.id, { [key]: !info.prefs[key] });
      setInfo({ ...info, prefs });
      await onChanged();
    } catch (reason) {
      fail(reason);
    }
  }

  async function act(task: Promise<Participant[]>) {
    setMenuFor("");
    try {
      setPeople(await task);
      void loadInfo();
    } catch (reason) {
      fail(reason);
    }
  }

  async function runConfirm() {
    const action = confirm;
    setConfirm("");
    try {
      if (action === "leave") {
        await api.leaveChannel(channel.id);
        await onLeft();
      } else if (action === "archive") {
        await api.updateChannel(channel.id, {
          name: channel.name,
          description: channel.description,
          membershipMode: channel.membershipMode,
          isReadOnly: channel.isReadOnly,
          status: "archived",
        });
        await onLeft();
      }
    } catch (reason) {
      fail(reason);
    }
  }

  const groups = useMemo(() => {
    const shown = people.filter((p) => !memberQuery || fold(`${p.name} ${p.username}`).includes(fold(memberQuery)));
    return (["manager", "member", "viewer"] as ChannelRole[])
      .map((role) => ({ role, rows: shown.filter((p) => (p.channelRole || "member") === role) }))
      .filter((g) => g.rows.length);
  }, [people, memberQuery]);

  const restricted = channel.membershipMode === "restricted";
  const tabs: [InfoTab, string, number | undefined][] = [
    ["overview", "Tổng quan", undefined],
    ["members", "Thành viên", info?.counts.members],
    ["files", "Tệp", info?.counts.files],
    ["media", "Ảnh", files && tab === "media" ? files.counts.image : undefined],
    ["links", "Liên kết", undefined],
    ["pinned", "Đã ghim", info?.counts.pinned],
  ];

  return (
    <aside className="wc-info" aria-label="Thông tin phòng">
      <header>
        <div>
          <span className="wc-eyebrow">THÔNG TIN PHÒNG</span>
          <h3>{channel.name}</h3>
        </div>
        <button type="button" aria-label="Đóng thông tin phòng" onClick={onClose}>
          ×
        </button>
      </header>
      <nav className="wc-info-tabs" role="tablist">
        {tabs.map(([key, label, count]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-on" : ""} onClick={() => onTab(key)}>
            {label}
            {count ? <small>{count}</small> : null}
          </button>
        ))}
      </nav>
      {error && (
        <output className="wc-error">
          {error}
          <button type="button" aria-label="Đóng" onClick={() => setError("")}>
            ×
          </button>
        </output>
      )}
      <div className="wc-info-body">
        {tab === "overview" && info && (
          <>
            <section className="wc-info-hero">
              <span className="wc-room-avatar" style={{ background: avatarColor(channel.id) }}>
                {channel.type === "announcement" ? "📣" : restricted ? "🔒" : "#"}
              </span>
              <h2>{info.name}</h2>
              {info.description && <p>{info.description}</p>}
              <div className="wc-info-tags">
                <span>{TYPE_LABEL[info.type] || info.type}</span>
                <span>{restricted ? "Chỉ thành viên được mời" : "Mở theo phạm vi"}</span>
                {info.isReadOnly && <span>Chỉ quản lý đăng tin</span>}
              </div>
            </section>
            <section className="wc-quick">
              <button type="button" className={info.prefs.muted ? "is-on" : ""} onClick={() => void togglePref("muted")}>
                <span>{info.prefs.muted ? "🔕" : "🔔"}</span>
                {info.prefs.muted ? "Bật thông báo" : "Tắt thông báo"}
              </button>
              <button type="button" className={info.prefs.favorite ? "is-on" : ""} onClick={() => void togglePref("favorite")}>
                <span>⭐</span>
                {info.prefs.favorite ? "Bỏ ghim phòng" : "Ghim phòng"}
              </button>
              <button type="button" className={info.prefs.hidden ? "is-on" : ""} onClick={() => void togglePref("hidden")}>
                <span>🙈</span>
                {info.prefs.hidden ? "Hiện phòng" : "Ẩn phòng"}
              </button>
              {info.canManage && (
                <button type="button" onClick={onEdit}>
                  <span>✏️</span>
                  Sửa phòng
                </button>
              )}
            </section>
            <section className="wc-stats">
              <button type="button" onClick={() => onTab("members")}>
                <b>{info.counts.members}</b>
                <span>Thành viên</span>
              </button>
              <button type="button" onClick={() => onTab("files")}>
                <b>{info.counts.files}</b>
                <span>Tệp</span>
              </button>
              <button type="button" onClick={() => onTab("pinned")}>
                <b>{info.counts.pinned}</b>
                <span>Đã ghim</span>
              </button>
              <div>
                <b>{info.counts.messages}</b>
                <span>Tin nhắn</span>
              </div>
            </section>
            <section className="wc-info-card">
              <h4>Quyền của bạn</h4>
              <p>
                <span className={`wc-role is-${info.myRole}`}>{ROLE_LABEL[info.myRole]}</span> {ROLE_HINT[info.myRole]}
              </p>
              {!restricted && (
                <p className="wc-muted-text">
                  Phòng mở: mọi người thuộc {info.projectName ? `dự án ${info.projectName}` : "phòng TKDA"} đều xem được. Quản lý có thể đặt riêng vai
                  trò Quản lý hoặc Chỉ xem cho từng người.
                </p>
              )}
            </section>
            <section className="wc-info-card">
              <h4>Chi tiết</h4>
              <dl>
                {info.projectName && (
                  <>
                    <dt>Dự án</dt>
                    <dd>{info.projectName}</dd>
                  </>
                )}
                <dt>Người tạo</dt>
                <dd>{info.createdBy || "—"}</dd>
                <dt>Ngày tạo</dt>
                <dd>{shortDate(info.createdAt)}</dd>
              </dl>
            </section>
            {(info.canLeave || (info.canManage && !info.isSystem)) && (
              <section className="wc-danger-zone">
                {info.canLeave && (
                  <button type="button" onClick={() => setConfirm("leave")}>
                    🚪 Rời phòng
                  </button>
                )}
                {info.canManage && !info.isSystem && (
                  <button type="button" onClick={() => setConfirm("archive")}>
                    🗄 Lưu trữ phòng
                  </button>
                )}
                {confirm && (
                  <div className="wc-confirm" role="alertdialog">
                    <p>
                      {confirm === "leave"
                        ? "Rời phòng? Bạn sẽ không xem được tin trong phòng này nữa cho đến khi được thêm lại."
                        : "Lưu trữ phòng? Phòng sẽ biến mất khỏi danh sách của mọi người; dữ liệu vẫn được giữ."}
                    </p>
                    <div>
                      <button type="button" className="ghost" onClick={() => setConfirm("")}>
                        Hủy
                      </button>
                      <button type="button" className="danger" onClick={() => void runConfirm()}>
                        {confirm === "leave" ? "Rời phòng" : "Lưu trữ"}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {tab === "members" && (
          <>
            <div className="wc-info-toolbar">
              <input value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} placeholder="Tìm thành viên…" aria-label="Tìm thành viên" />
              {channel.canManage && restricted && !adding && (
                <button type="button" onClick={() => setAdding(true)}>
                  ＋ Thêm
                </button>
              )}
            </div>
            {!restricted && (
              <p className="wc-muted-text">Phòng mở theo phạm vi dự án/phòng ban nên không thêm hay xóa người; chỉ đặt được vai trò.</p>
            )}
            {adding && (
              <AddMembers
                channel={channel}
                existing={new Set(people.map((p) => p.id))}
                onCancel={() => setAdding(false)}
                onDone={(rows) => {
                  setPeople(rows);
                  setAdding(false);
                  void loadInfo();
                }}
              />
            )}
            {groups.map((group) => (
              <section key={group.role} className="wc-member-group">
                <h4>
                  {ROLE_LABEL[group.role]} · {group.rows.length}
                </h4>
                {group.rows.map((p) => {
                  const self = p.id === me.id;
                  return (
                    <div key={p.id} className="wc-member">
                      <Avatar id={p.id} name={p.name} />
                      <span className="wc-member-name">
                        <b>
                          {p.name}
                          {self && <em> (bạn)</em>}
                        </b>
                        <small>
                          {p.username}
                          {p.orgRole && ` · ${ORG_ROLE[p.orgRole] || p.orgRole}`}
                        </small>
                        <small className={presence.online.has(String(p.id)) ? "wc-status is-online" : "wc-status"}>
                          {presence.online.has(String(p.id)) ? "● Đang hoạt động" : lastSeenText(presence.lastSeen[p.id])}
                        </small>
                      </span>
                      {channel.canManage && (
                        <span className="wc-member-menu">
                          <button type="button" aria-label={`Thao tác với ${p.name}`} onClick={() => setMenuFor(menuFor === p.id ? "" : p.id)}>
                            ⋯
                          </button>
                          {menuFor === p.id && (
                            <div className="wc-popover wc-menu">
                              <span className="wc-menu-title">Vai trò trong phòng</span>
                              {(["manager", "member", "viewer"] as ChannelRole[]).map((role) => (
                                <button key={role} type="button" onClick={() => void act(api.updateMember(channel.id, p.id, role))}>
                                  {ROLE_LABEL[role]}
                                  {p.channelRole === role && <span className="wc-check">✓</span>}
                                </button>
                              ))}
                              {restricted && !self && (
                                <button type="button" className="danger" onClick={() => void act(api.removeMember(channel.id, p.id))}>
                                  Xóa khỏi phòng
                                </button>
                              )}
                            </div>
                          )}
                        </span>
                      )}
                    </div>
                  );
                })}
              </section>
            ))}
          </>
        )}

        {(tab === "files" || tab === "media") && (
          <>
            <div className="wc-info-toolbar">
              <input value={fileQuery} onChange={(e) => setFileQuery(e.target.value)} placeholder="Tìm theo tên tệp…" aria-label="Tìm theo tên tệp" />
              <select value={sender} onChange={(e) => setSender(e.target.value)} aria-label="Lọc theo người gửi">
                <option value="">Mọi người gửi</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            {tab === "files" && (
              <div className="wc-kind-chips">
                {(["", "document", "pdf", "sheet", "image", "archive", "other"] as (FileKind | "")[]).map((key) => {
                  const count = key ? files?.counts[key] || 0 : Object.values(files?.counts || {}).reduce((a, b) => a + (b || 0), 0);
                  if (key && !count) return null;
                  return (
                    <button key={key || "all"} type="button" className={`wc-chip${kind === key ? " is-on" : ""}`} onClick={() => setKind(key)}>
                      {KIND_LABEL[key]} <small>{count}</small>
                    </button>
                  );
                })}
              </div>
            )}
            {files && files.items.length === 0 && <p className="wc-muted">Chưa có {tab === "media" ? "ảnh" : "tệp"} phù hợp.</p>}
            {tab === "media" ? (
              <div className="wc-thumb-grid">
                {files?.items.map((file) => (
                  <Thumb key={file.id} file={file} onOpen={() => onPreview(file)} />
                ))}
              </div>
            ) : (
              <div className="wc-file-rows">
                {files?.items.map((file) => (
                  <div key={file.id} className="wc-file-row">
                    <span className={`wc-ext kind-${file.kind}`}>{file.name.split(".").pop()?.toUpperCase().slice(0, 4)}</span>
                    <span className="wc-file-meta">
                      <button type="button" className="wc-file-name" title={`Xem ${file.name}`} onClick={() => onPreview(file)}>
                        {file.name}
                      </button>
                      <small>
                        {fileSize(file.size)} · {file.actorName} · {shortDate(file.createdAt)}
                      </small>
                    </span>
                    <button type="button" title="Xem trong trình duyệt" onClick={() => onPreview(file)}>
                      👁
                    </button>
                    <button type="button" title="Xem trong trao đổi" onClick={() => onJump(file.messageId, file.parentMessageId)}>
                      ↗
                    </button>
                    <button type="button" title="Tải xuống" onClick={() => void api.downloadAttachment(file.id, file.name)}>
                      ⬇
                    </button>
                  </div>
                ))}
              </div>
            )}
            {files?.hasMore && (
              <button type="button" className="wc-older" onClick={() => void moreFiles().catch(fail)}>
                Xem thêm
              </button>
            )}
          </>
        )}

        {tab === "links" && (
          <div className="wc-link-rows">
            {links && links.length === 0 && <p className="wc-muted">Chưa có liên kết nào được chia sẻ.</p>}
            {links?.map((link, index) => (
              <div key={`${link.messageId}-${index}`} className="wc-link-row">
                <span className="wc-link-icon">🔗</span>
                <span className="wc-file-meta">
                  <a href={link.url} target="_blank" rel="noopener noreferrer" title={link.url}>
                    {link.url.replace(/^https?:\/\//, "")}
                  </a>
                  <small>
                    {link.actorName} · {shortDate(link.createdAt)}
                  </small>
                </span>
                <button type="button" title="Xem trong trao đổi" onClick={() => onJump(link.messageId, link.parentMessageId)}>
                  ↗
                </button>
              </div>
            ))}
          </div>
        )}

        {tab === "pinned" && (
          <div className="wc-pinned-rows">
            {pinned && pinned.length === 0 && <p className="wc-muted">Chưa có tin nào được ghim.</p>}
            {pinned?.map((m) => (
              <button key={m.id} type="button" className="wc-pinned-row" onClick={() => onJump(m.id, m.parentMessageId)}>
                <b>
                  📌 {m.actorName} <small>{shortDate(m.createdAt)}</small>
                </b>
                <span>{m.body || "📎 Tệp đính kèm"}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
