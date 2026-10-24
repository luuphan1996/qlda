import { useEffect, useState } from "react";
import {
  api,
  type Bootstrap,
  type Channel,
  type ChannelMember,
  type WorkspaceUser,
} from "../api";

export function RoomDialog({
  boot,
  channel,
  onClose,
  onSaved,
}: {
  boot: Bootstrap;
  channel?: Channel;
  onClose: () => void;
  onSaved: () => void;
}) {
  const projects = Array.from(
    new Map(
      boot.channels
        .filter((item) => item.projectId && item.type === "project")
        .map((item) => [
          item.projectId!,
          item.name.replace(/ · Trao đổi chung$/, ""),
        ]),
    ),
  );
  const [scope, setScope] = useState(
    channel?.projectId ? "project" : "department",
  );
  const [projectId, setProjectId] = useState(
    channel?.projectId || projects[0]?.[0] || "",
  );
  const [name, setName] = useState(channel?.name || "");
  const [description, setDescription] = useState(channel?.description || "");
  const [mode, setMode] = useState<"open" | "restricted">(
    channel?.membershipMode || "restricted",
  );
  const [readOnly, setReadOnly] = useState(channel?.isReadOnly || false);
  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [selected, setSelected] = useState<
    Record<string, ChannelMember["role"]>
  >({});
  const [error, setError] = useState("");
  useEffect(() => {
    const targetProject = scope === "project" ? projectId : "";
    api
      .users(targetProject)
      .then(setUsers)
      .catch((reason) => setError(reason.message));
    if (channel)
      api
        .channelMembers(channel.id)
        .then((rows) =>
          setSelected(
            Object.fromEntries(rows.map((row) => [row.id, row.role])),
          ),
        );
  }, [scope, projectId, channel?.id]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const payload = {
        name,
        description,
        membershipMode: mode,
        isReadOnly: readOnly,
      };
      let saved = channel;
      if (channel) saved = await api.updateChannel(channel.id, payload);
      else
        saved = await api.createChannel({
          ...payload,
          type: scope === "project" ? "work_group" : "department",
          projectId: scope === "project" ? projectId : null,
          members: Object.entries(selected).map(([userId, role]) => ({
            userId,
            role,
          })),
        });
      if (saved && channel)
        await api.replaceChannelMembers(
          saved.id,
          Object.entries(selected).map(([userId, role]) => ({ userId, role })),
        );
      onSaved();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không thể lưu phòng",
      );
    }
  }
  return (
    <div className="modal-backdrop" role="presentation">
      <form className="room-dialog" onSubmit={save}>
        <header>
          <div>
            <span className="eyebrow">QUẢN TRỊ PHÒNG</span>
            <h2>{channel ? "Thiết lập phòng" : "Tạo phòng mới"}</h2>
          </div>
          <button type="button" onClick={onClose}>
            ×
          </button>
        </header>
        {!channel && (
          <label>
            <span>Phạm vi</span>
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="department">Toàn phòng TKDA</option>
              <option value="project">Theo dự án</option>
            </select>
          </label>
        )}
        {!channel && scope === "project" && (
          <label>
            <span>Dự án</span>
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              {projects.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span>Tên phòng</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={160}
          />
        </label>
        <label>
          <span>Mô tả</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className="room-options">
          <label>
            <span>Quyền truy cập</span>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as "open" | "restricted")}
            >
              <option value="restricted">Chỉ thành viên được chỉ định</option>
              <option value="open">Mọi người trong phạm vi</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={readOnly}
              onChange={(e) => setReadOnly(e.target.checked)}
            />{" "}
            Chỉ quản lý được đăng tin
          </label>
        </div>
        <section className="member-picker">
          <h3>Thành viên và quyền</h3>
          {users.map((user) => (
            <div key={user.id}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean(selected[user.id])}
                  onChange={(e) =>
                    setSelected((current) => {
                      const next = { ...current };
                      if (e.target.checked) next[user.id] = "member";
                      else delete next[user.id];
                      return next;
                    })
                  }
                />
                <span>
                  <b>{user.name}</b>
                  <small>
                    {user.username} · {user.role}
                  </small>
                </span>
              </label>
              {selected[user.id] && (
                <select
                  value={selected[user.id]}
                  onChange={(e) =>
                    setSelected({
                      ...selected,
                      [user.id]: e.target.value as ChannelMember["role"],
                    })
                  }
                >
                  <option value="manager">Quản lý</option>
                  <option value="member">Thành viên</option>
                  <option value="viewer">Chỉ xem</option>
                </select>
              )}
            </div>
          ))}
        </section>
        {error && <output>{error}</output>}
        <footer>
          <button type="button" className="secondary" onClick={onClose}>
            Hủy
          </button>
          <button>Lưu phòng</button>
        </footer>
      </form>
    </div>
  );
}
