import React, { useCallback, useEffect, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, type Bootstrap } from "../api";
import "../cost/cost.css";
import "../field/field.css";
import { roleLabel } from "../roles";
import { navigate, type Route } from "../route";
import {
  EMPTY_FILTERS,
  USER_PAGE_SIZE,
  canManageRole,
  canManageUsers,
  emptyForm,
  formError,
  formOf,
  grantableRoles,
  permissionTable,
  statusChanged,
  togglePayload,
  userPayload,
  userQuery,
  type AccountUser,
  type Filters,
  type Role,
  type UserForm,
  type UserPage,
} from "./model";
import "../assets/assets.css";
import "./users.css";

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const ask = (question: string, fallback: string) => askText(question, { defaultValue: fallback });
const ROLE_ORDER = ["department-leadership", "project-admin", "project-manager", "project-leader", "project-support"];

function storedFilters(): Filters {
  try {
    return { ...EMPTY_FILTERS, ...JSON.parse(localStorage.getItem("tkda.userTableFilters") || "{}") };
  } catch {
    return EMPTY_FILTERS;
  }
}

// Quản trị tài khoản — thay màn #/users của QLDA. Admin quản trị mọi vai; BLĐ chỉ xem;
// PM xem và quản trị Leader/Support (server identity-service kiểm lại từng thao tác).
export function UsersPage({ boot, perms, route }: { boot: Bootstrap; perms: string[]; route: Route }) {
  const tab = route.params.get("tab") === "permissions" ? "permissions" : "directory";
  const [roles, setRoles] = useState<Role[]>([]);
  const [filters, setFilters] = useState<Filters>(storedFilters);
  const [search, setSearch] = useState(filters.q);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<UserPage>();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<AccountUser | null | undefined>(undefined);
  const canManage = canManageUsers(perms);

  useEffect(() => {
    api
      .roles()
      .then((list) => setRoles([...list].sort((a, b) => ROLE_ORDER.indexOf(a.key) - ROLE_ORDER.indexOf(b.key))))
      .catch((e) => setError(errText(e, "Không tải được vai trò")));
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("tkda.userTableFilters", JSON.stringify(filters));
    } catch {
      /* bỏ qua */
    }
    let live = true;
    api
      .accountUsers(userQuery(filters, page))
      .then((d) => live && setData(d))
      .catch((e) => live && setError(errText(e, "Không tải được danh sách tài khoản")));
    return () => {
      live = false;
    };
  }, [filters, page, version]);
  useEffect(() => {
    if (search === filters.q) return;
    const t = window.setTimeout(() => {
      setPage(1);
      setFilters((f) => ({ ...f, q: search }));
    }, 300);
    return () => window.clearTimeout(t);
  }, [search, filters.q]);

  const act = useCallback(async (fn: () => Promise<unknown>, message: string) => {
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(message);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errText(e, "Thao tác thất bại"));
    }
  }, []);

  const set = (patch: Partial<Filters>) => {
    setPage(1);
    setFilters({ ...filters, ...patch });
  };
  const offered = grantableRoles(roles, perms);
  // BLĐ chỉ xem (user:read): lọc theo mọi vai; người quản trị: chỉ các vai mình cấp được (như QLDA).
  const filterRoles = canManage ? offered : roles;
  const total = data?.total || 0;
  const pageSize = data?.pageSize || USER_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, pages);
  const filtered = Boolean(filters.q.trim()) || filters.role !== "all" || filters.status !== "all";
  const summary = data?.summary || {};

  return (
    <section className="fd-page eq-page us-page">
      <header className="as-head us-head">
        <div>
          <small>Quản trị truy cập</small>
          <p>{canManage && !perms.includes("user:manage") ? "PM xem và quản trị tài khoản Leader, Support." : "Tài khoản đăng nhập của nhân sự phòng TKDA."}</p>
        </div>
        {canManage && (
          <button type="button" className="cr-btn" onClick={() => setEditing(null)}>
            ＋ Tài khoản
          </button>
        )}
      </header>
      <div className="fd-viewtabs" role="tablist" aria-label="Quản trị tài khoản">
        {(
          [
            ["directory", "Danh sách tài khoản"],
            ["permissions", "Quyền theo vai trò"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-on" : ""} onClick={() => navigate("users", { tab: key === "directory" ? undefined : key })}>
            {label}
          </button>
        ))}
      </div>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}

      {tab === "permissions" ? (
        <PermissionMatrix roles={roles} />
      ) : (
        <>
          <div className="eq-kpis us-kpis">
            <article>
              <span>Tổng tài khoản</span>
              <b>{total}</b>
            </article>
            <article>
              <span>Đang hoạt động</span>
              <b>{summary.active ?? 0}</b>
            </article>
            <article className={summary.locked ? "is-warn" : ""}>
              <span>Đã khóa</span>
              <b>{summary.locked ?? 0}</b>
            </article>
          </div>
          <div className="us-roles">
            {roles.map((r) => (
              <span key={r.key} className={`us-role us-role-${r.key}`}>
                <b>{summary.activeByRole?.[r.key] ?? 0}</b> {r.name}
              </span>
            ))}
          </div>
          <div className="as-filters">
            <label className="cr-field">
              <span>Tìm</span>
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên, mã nhân viên, email, tên đăng nhập" />
            </label>
            <label className="cr-field">
              <span>Vai trò</span>
              <select value={filterRoles.some((r) => r.key === filters.role) ? filters.role : "all"} onChange={(e) => set({ role: e.target.value })}>
                <option value="all">Tất cả</option>
                {filterRoles.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="cr-field">
              <span>Trạng thái</span>
              <select value={filters.status} onChange={(e) => set({ status: e.target.value })}>
                <option value="all">Tất cả</option>
                <option value="attention">Cần xử lý</option>
                <option value="active">Đang hoạt động</option>
                <option value="locked">Đã khóa</option>
              </select>
            </label>
          </div>
          <small className="cr-muted">
            {!data
              ? "Đang tải…"
              : total
                ? `Đang xem ${(current - 1) * pageSize + 1}–${Math.min(current * pageSize, total)} / ${total} tài khoản${filtered ? " theo bộ lọc" : ""}. Cần xử lý: ${summary.attention ?? 0}.`
                : filtered
                  ? "Không có tài khoản theo bộ lọc hiện tại."
                  : "Chưa có tài khoản."}
          </small>
          <ul className="eq-list">
            {data?.rows.map((u) => {
              const mine = u.id === boot.actor.id;
              const manageable = canManageRole(perms, u.roleKey);
              return (
                <li key={u.id}>
                  <span className="eq-main">
                    <b>{u.fullName}</b>
                    <small>
                      {u.employeeCode} · @{u.username}
                    </small>
                    <small>
                      {u.email}
                      {u.phone ? ` · ${u.phone}` : " · Chưa có SĐT"}
                    </small>
                    <small>
                      {u.title} · {u.department}
                    </small>
                  </span>
                  <span className="eq-side">
                    <span className={`us-role us-role-${u.roleKey}`}>{u.role?.name || roleLabel(u.roleKey)}</span>
                    <i className={u.status === "active" ? "ok" : "warn"}>{u.status === "active" ? "Đang hoạt động" : "Đã khóa"}</i>
                    {u.mustChangePassword && <i className="warn">Cần đổi mật khẩu</i>}
                    {manageable ? (
                      <span className="eq-row-actions">
                        <button type="button" onClick={() => setEditing(u)}>
                          Sửa
                        </button>
                        {!mine && (
                          <button
                            type="button"
                            onClick={async () => {
                              const locking = u.status === "active";
                              const reason = await ask(
                                `${locking ? "Khóa" : "Mở khóa"} tài khoản "${u.fullName}"? Nhập lý do:`,
                                locking ? "Tạm khóa theo rà soát quyền truy cập" : "Mở lại sau khi xác minh quyền truy cập",
                              );
                              if (reason) void act(() => api.saveUser(togglePayload(u, reason), u.id), `${locking ? "Đã khóa" : "Đã mở khóa"} tài khoản "${u.fullName}".`);
                            }}
                          >
                            {u.status === "active" ? "Khóa" : "Mở khóa"}
                          </button>
                        )}
                        {!mine && (
                          <button
                            type="button"
                            className="danger"
                            onClick={async () => {
                              const reason = await ask(`Xóa tài khoản "${u.fullName}"? Nhập lý do:`, "Nhân sự không còn sử dụng hệ thống");
                              if (reason) void act(() => api.deleteUser(u.id, reason), `Đã xóa tài khoản "${u.fullName}".`);
                            }}
                          >
                            Xóa
                          </button>
                        )}
                      </span>
                    ) : (
                      <small>Chỉ xem</small>
                    )}
                  </span>
                </li>
              );
            })}
            {data && data.rows.length === 0 && <li className="fd-empty">{filtered ? "Không có tài khoản phù hợp." : "Chưa có tài khoản."}</li>}
          </ul>
          {pages > 1 && (
            <nav className="as-pager" aria-label="Phân trang">
              <button type="button" className="cr-btn small ghost" disabled={current <= 1} onClick={() => setPage(current - 1)}>
                ‹ Trước
              </button>
              <span>
                Trang {current}/{pages}
              </span>
              <button type="button" className="cr-btn small ghost" disabled={current >= pages} onClick={() => setPage(current + 1)}>
                Sau ›
              </button>
            </nav>
          )}
        </>
      )}

      {editing !== undefined && (
        <UserDialog
          user={editing}
          roles={offered}
          perms={perms}
          onClose={() => setEditing(undefined)}
          onSaved={(message) => {
            setEditing(undefined);
            setNotice(message);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}

function PermissionMatrix({ roles }: { roles: Role[] }) {
  if (!roles.length) return <p className="cr-muted">Đang tải…</p>;
  const mark = { full: ["us-full", "✓"], scoped: ["us-scoped", "◐"], none: ["us-none", "—"] } as const;
  return (
    <section className="us-matrix">
      <p className="cr-muted">
        <span className="us-full">✓</span> toàn quyền · <span className="us-scoped">◐</span> chỉ trong dự án mình phụ trách · <span className="us-none">—</span> không có quyền
      </p>
      <div className="us-matrix-wrap">
        <table>
          <thead>
            <tr>
              <th>Quyền</th>
              {roles.map((r) => (
                <th key={r.key}>{r.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {permissionTable(roles).map((g) => (
              <React.Fragment key={g.group}>
                <tr className="us-group">
                  <td colSpan={roles.length + 1}>{g.group}</td>
                </tr>
                {g.rows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      {row.label}
                      {row.note && <small>{row.note}</small>}
                    </td>
                    {row.states.map((s, i) => (
                      <td key={roles[i].key} className={mark[s][0]}>
                        {mark[s][1]}
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function UserDialog({ user, roles, perms, onClose, onSaved }: { user: AccountUser | null; roles: Role[]; perms: string[]; onClose: () => void; onSaved: (m: string) => void }) {
  const [form, setForm] = useState<UserForm>(() => (user ? formOf(user) : emptyForm(roles[0]?.key || "")));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof UserForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
  // Đang sửa người có vai ngoài danh sách cấp được (vd. BLĐ xem PM): vẫn hiện đúng vai hiện tại.
  const options = user && !roles.some((r) => r.key === user.roleKey) ? [...roles, { key: user.roleKey, name: user.role?.name || roleLabel(user.roleKey) }] : roles;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const payload: ReturnType<typeof userPayload> & { reason?: string } = userPayload(form);
    const problem = formError(perms, payload, user);
    if (problem) return setError(problem);
    if (statusChanged(user, payload)) {
      const reason = await ask(`${payload.status === "locked" ? "Khóa" : "Mở khóa"} tài khoản "${payload.fullName}"? Nhập lý do:`, payload.status === "locked" ? "Tạm khóa theo rà soát quyền truy cập" : "Mở lại sau khi xác minh quyền truy cập");
      if (!reason) return;
      payload.reason = reason;
    }
    setBusy(true);
    setError("");
    try {
      await api.saveUser(payload, user?.id);
      onSaved(user ? `Đã cập nhật tài khoản "${payload.fullName}".` : `Đã tạo tài khoản "${payload.fullName}".`);
    } catch (reason) {
      setError(errText(reason, "Không lưu được tài khoản"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save} autoComplete="off">
        <header>
          <div>
            <small>Nhân sự</small>
            <h2>{user ? "Sửa tài khoản" : "Tạo tài khoản"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="st-grid">
          <label className="cr-field">
            <span>Họ và tên</span>
            <input value={form.fullName} onChange={set("fullName")} placeholder="VD: Nguyễn Văn A" required />
          </label>
          <label className="cr-field">
            <span>Mã nhân viên</span>
            <input value={form.employeeCode} onChange={set("employeeCode")} placeholder="VD: TKDA025" required />
          </label>
          <label className="cr-field">
            <span>Tên đăng nhập</span>
            <input value={form.username} onChange={set("username")} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="VD: nva" required />
          </label>
          <label className="cr-field">
            <span>{user ? "Đặt lại mật khẩu" : "Mật khẩu ban đầu"}</span>
            <input type="password" value={form.password} onChange={set("password")} autoComplete="new-password" placeholder={user ? "Để trống nếu không đổi" : "Tối thiểu 6 ký tự"} required={!user} />
          </label>
          <label className="cr-field">
            <span>Email</span>
            <input type="email" value={form.email} onChange={set("email")} placeholder="VD: nva@tkda.local" required />
          </label>
          <label className="cr-field">
            <span>Chức vụ</span>
            <input value={form.title} onChange={set("title")} placeholder="VD: Leader dự án" required />
          </label>
          <label className="cr-field">
            <span>Phòng ban</span>
            <input value={form.department} onChange={set("department")} required />
          </label>
          <label className="cr-field">
            <span>Vai trò</span>
            <select value={form.roleKey} onChange={set("roleKey")} required>
              {options.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Trạng thái</span>
            <select value={form.status} onChange={set("status")}>
              <option value="active">Đang hoạt động</option>
              <option value="locked">Đã khóa</option>
            </select>
          </label>
          <label className="cr-field">
            <span>Số điện thoại</span>
            <input type="tel" value={form.phone} onChange={set("phone")} placeholder="VD: 090xxxxxxx" />
          </label>
          <label className="cr-field st-wide">
            <span>Ghi chú</span>
            <textarea rows={2} value={form.note} onChange={set("note")} />
          </label>
        </div>
        {user?.mustChangePassword && <p className="cr-muted">Tài khoản đang chờ người dùng đổi mật khẩu lần đầu.</p>}
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu tài khoản"}
          </button>
        </footer>
      </form>
    </div>
  );
}
