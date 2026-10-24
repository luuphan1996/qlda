import React, { useEffect, useMemo, useState } from "react";
import { api, type DirectoryUser, type Project } from "../api";
import type { Role } from "../users/model";
import { roleLabel } from "../roles";
import "../cost/cost.css";
import { EXPIRY_DAYS, PRIORITIES, composePayload, emptyForm, isPrivileged, previewText, projectsFor, scopesFor, type ComposeForm, type ComposeScope } from "./compose";

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

// Hộp "Gửi thông báo" — thay hộp soạn thông báo trong menu tài khoản của QLDA.
export function ComposeDialog({ role, onClose, onSent }: { role: string; onClose: () => void; onSent: (message: string) => void }) {
  const [form, setForm] = useState<ComposeForm>(() => emptyForm(role));
  const [projects, setProjects] = useState<Project[]>();
  const [roles, setRoles] = useState<Role[]>([]);
  const [people, setPeople] = useState<DirectoryUser[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const privileged = isPrivileged(role);
  const set = <K extends keyof ComposeForm>(key: K, value: ComposeForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    api
      .projectList()
      .then((list) => {
        const own = projectsFor(role, list);
        setProjects(own);
        setForm((f) => (f.projectId ? f : { ...f, projectId: own[0]?.id || "" }));
      })
      .catch(() => setProjects([]));
    if (!privileged) return;
    api
      .roles()
      .then((list) => {
        setRoles(list);
        setForm((f) => (f.roleKey ? f : { ...f, roleKey: list[0]?.key || "" }));
      })
      .catch(() => setRoles([]));
    api
      .directory()
      .then((list) => setPeople(list.filter((u) => u.status === "active").sort((a, b) => a.fullName.localeCompare(b.fullName, "vi"))))
      .catch(() => setPeople([]));
  }, [role, privileged]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? people.filter((u) => [u.fullName, u.employeeCode, u.title].some((v) => String(v || "").toLowerCase().includes(q))) : people;
  }, [people, search]);
  const roleName = roles.find((r) => r.key === form.roleKey)?.name || roleLabel(form.roleKey);
  const toggle = (id: string) => set("userIds", form.userIds.includes(id) ? form.userIds.filter((x) => x !== id) : [...form.userIds, id]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const result = composePayload(form);
    if (result.error || !result.payload) return setError(result.error || "");
    setBusy(true);
    setError("");
    try {
      const sent = await api.sendNotification(result.payload);
      onSent(`Đã gửi thông báo đến ${sent.recipients} người.`);
    } catch (reason) {
      setError(errText(reason, "Không gửi được thông báo"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form nt-compose" onSubmit={send} autoComplete="off" aria-label="Gửi thông báo">
        <header>
          <div>
            <small>Thông báo</small>
            <h2>Gửi thông báo</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="nt-grid">
          <label className="cr-field">
            <span>Phạm vi gửi</span>
            <select value={form.scope} onChange={(e) => set("scope", e.target.value as ComposeScope)} disabled={!privileged}>
              {scopesFor(role).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          {form.scope === "project" && (
            <label className="cr-field">
              <span>Chọn dự án</span>
              <select value={form.projectId} onChange={(e) => set("projectId", e.target.value)}>
                {!projects && <option value="">Đang tải…</option>}
                {projects?.length === 0 && <option value="">Bạn chưa phụ trách dự án nào</option>}
                {projects?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {form.scope === "role" && (
            <label className="cr-field">
              <span>Chọn vai trò</span>
              <select value={form.roleKey} onChange={(e) => set("roleKey", e.target.value)}>
                {roles.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="cr-field">
            <span>Mức độ</span>
            <select value={form.priority} onChange={(e) => set("priority", e.target.value as ComposeForm["priority"])}>
              {PRIORITIES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="cr-field">
            <span>Hết hạn sau</span>
            <select value={String(form.expiresInDays)} onChange={(e) => set("expiresInDays", Number(e.target.value))}>
              {EXPIRY_DAYS.map(([d, l]) => (
                <option key={d} value={d}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>
        {form.scope === "personal" && (
          <fieldset className="nt-people">
            <legend>
              Chọn người nhận <b>{form.userIds.length ? `· đã chọn ${form.userIds.length}` : ""}</b>
            </legend>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm theo tên, mã nhân viên, chức vụ" aria-label="Tìm người nhận" />
            <div className="nt-people-list">
              {shown.map((u) => (
                <label key={u.id} className={form.userIds.includes(u.id) ? "is-on" : ""}>
                  <input type="checkbox" checked={form.userIds.includes(u.id)} onChange={() => toggle(u.id)} />
                  <span>
                    <b>{u.fullName}</b>
                    <small>{u.title || roleLabel(u.roleKey)}</small>
                  </span>
                </label>
              ))}
              {!shown.length && <small className="cr-muted">Không có người phù hợp.</small>}
            </div>
          </fieldset>
        )}
        <label className="cr-field">
          <span>Tiêu đề</span>
          <input value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={160} required autoFocus />
        </label>
        <label className="cr-field">
          <span>Nội dung</span>
          <textarea rows={4} value={form.body} onChange={(e) => set("body", e.target.value)} maxLength={1000} />
        </label>
        <p className="cr-muted">{previewText(form, roleName)}</p>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang gửi…" : "Gửi thông báo"}
          </button>
        </footer>
      </form>
    </div>
  );
}
