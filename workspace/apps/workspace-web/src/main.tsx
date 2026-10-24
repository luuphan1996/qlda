import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, Bootstrap, clearSession, isPilot, logout, setEnvironment, setSession, type Capabilities, type Me } from "./api";
import { AccountDialog, ForcedPasswordChange } from "./account/Account";
import { Bell } from "./notify/Bell";
import { canCompose } from "./notify/compose";
import { DialogHost } from "./ui/dialogs";
import { initialsOf, roleLabel } from "./roles";
import { Chat } from "./chat/Chat";
import { navigate, useRoute, type View } from "./route";
import { WorkPage } from "./work/WorkPage";
import { ProjectsPage } from "./projects/ProjectsPage";
import { BotSettings } from "./bots/BotSettings";
import { TodayPage } from "./today/TodayPage";
import { ApprovalsPage } from "./today/ApprovalsPage";
import { AssetsPage } from "./assets/AssetsPage";
import { UsersPage } from "./users/UsersPage";
import { HandbookPage } from "./handbook/HandbookPage";
import { SettingsPage } from "./settings/SettingsPage";
import { ReportTemplatesPage } from "./report-templates/ReportTemplatesPage";
import { canOpen, groupedNav, mobileNav, navLabel, permissionsOf, visibleNav, type NavItem } from "./nav-catalog";
import { Icon } from "./ui/Icon";
import "./theme.css";
import "./styles.css";
import "./ui/design.css";

function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const result = await api.login(username, password);
      // Lưu phiên chung với web QLDA để chuyển qua lại không phải đăng nhập lại.
      setSession(result);
      location.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Đăng nhập thất bại");
    }
  }
  return (
    <main className="center">
      <form className="login" onSubmit={submit}>
        <div className="login-brand">
          <img src="/assets/logo.png" alt="FSI" />
          <span>Phòng Triển khai dự án</span>
        </div>
        <h1>Workspace TKDA</h1>
        <p>Đăng nhập bằng tài khoản phòng được cấp.</p>
        <input
          aria-label="Tên đăng nhập"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Tên đăng nhập"
          autoComplete="username"
          required
        />
        <input
          aria-label="Mật khẩu"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Mật khẩu"
          autoComplete="current-password"
          required
        />
        {error && <output>{error}</output>}
        <button type="submit">Đăng nhập</button>
        <a className="login-forgot" href="/recovery.html">
          Quên mật khẩu?
        </a>
      </form>
    </main>
  );
}

// crypto.randomUUID chỉ có trong secure context (pilot còn mở qua http://<IP-LAN>).
function clientKey() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

function NoAccess({ view }: { view: View }) {
  return (
    <section className="placeholder">
      <h2>{navLabel(view)}</h2>
      <p>Vai trò của bạn không dùng màn này.</p>
      <button type="button" className="td-link" onClick={() => navigate("today")}>Về màn Hôm nay →</button>
    </section>
  );
}

function BottomNav({ items, view, unread, onAccount }: { items: NavItem[]; view: View; unread: number; onAccount: () => void }) {
  const [open, setOpen] = useState(false);
  const { primary, more } = mobileNav(items);
  const inMore = more.some((item) => item.view === view);
  const go = (next: View) => {
    setOpen(false);
    navigate(next);
  };
  return (
    <>
      {open && (
        <div className="bn-sheet" role="dialog" aria-label="Thêm" onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            {groupedNav(more).map((g) => (
              <section key={g.key}>
                <small>{g.label}</small>
                {g.items.map((item) => (
                  <button key={item.view} type="button" className={view === item.view ? "active" : ""} onClick={() => go(item.view)}>
                    <Icon name={item.icon} size={20} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </section>
            ))}
            <section>
              <small>Cá nhân</small>
              <button type="button" onClick={() => { setOpen(false); onAccount(); }}>
                <Icon name="user" size={20} />
                <span>Tài khoản của tôi</span>
              </button>
              <button type="button" className="bn-logout" onClick={() => void logout().then(() => location.reload())}>
                <Icon name="logout" size={20} />
                <span>Đăng xuất</span>
              </button>
            </section>
          </div>
        </div>
      )}
      <nav className="bottom-nav" aria-label="Điều hướng chính">
        {primary.map((item) => (
          <button
            key={item.view}
            type="button"
            className={view === item.view ? "active" : ""}
            aria-current={view === item.view ? "page" : undefined}
            onClick={() => go(item.view)}
          >
            <Icon name={item.icon} size={22} />
            <span>{item.label === "Việc của tôi" ? "Việc" : item.label}</span>
            {item.view === "chat" && unread > 0 && <b>{unread > 99 ? "99+" : unread}</b>}
          </button>
        ))}
        <button type="button" className={inMore || open ? "active" : ""} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="more" size={22} />
          <span>Thêm</span>
        </button>
      </nav>
    </>
  );
}

// Thu gọn thanh bên thành dải biểu tượng (nhớ theo trình duyệt; lỗi lưu trữ thì mặc định mở rộng).
const RAIL_KEY = "ws.sidebar.rail";
function useRail(): [boolean, () => void] {
  const [rail, setRail] = useState(() => {
    try {
      return localStorage.getItem(RAIL_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setRail((value) => {
      try {
        localStorage.setItem(RAIL_KEY, value ? "0" : "1");
      } catch {
        /* chế độ riêng tư: chỉ nhớ trong phiên */
      }
      return !value;
    });
  return [rail, toggle];
}

function Sidebar({ items, view, unread, rail, onToggle }: { items: NavItem[]; view: View; unread: number; rail: boolean; onToggle: () => void }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-logo">
          <img src="/assets/logo.png" alt="FSI" />
        </span>
        <div>
          <strong>Workspace TKDA</strong>
          <small>Phòng Triển khai dự án</small>
        </div>
      </div>
      <nav aria-label="Điều hướng chính">
        {groupedNav(items).map((g) => (
          <section key={g.key} className="nav-group">
            <small>{g.label}</small>
            {g.items.map((item) => (
              <button
                key={item.view}
                type="button"
                className={view === item.view ? "active" : ""}
                aria-current={view === item.view ? "page" : undefined}
                title={rail ? item.label : undefined}
                onClick={() => navigate(item.view)}
              >
                <Icon name={item.icon} />
                <span>{item.label}</span>
                {item.view === "chat" && unread > 0 && <b>{unread > 99 ? "99+" : unread}</b>}
              </button>
            ))}
          </section>
        ))}
      </nav>
      <div className="sidebar-foot">
        {isPilot() && (
          <div className="pilot-box" title="Dữ liệu thử nghiệm — không dùng cho vận hành thật">
            <span>● PILOT</span>
            <small>Dữ liệu thử nghiệm, không dùng cho vận hành thật</small>
          </div>
        )}
        <button type="button" className="rail-toggle" onClick={onToggle} aria-label={rail ? "Mở rộng thanh bên" : "Thu gọn thanh bên"} title={rail ? "Mở rộng" : "Thu gọn"}>
          <Icon name={rail ? "expand" : "collapse"} size={16} />
          <span>Thu gọn</span>
        </button>
      </div>
    </aside>
  );
}

function UserMenu({ name, role, onAccount }: { name: string; role: string; onAccount: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="actor-wrap">
      <button type="button" className="actor" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{initialsOf(name)}</span>
        <div>
          <strong>{name}</strong>
          <small>{roleLabel(role)}</small>
        </div>
        <i aria-hidden>
          <Icon name="expand" size={14} />
        </i>
      </button>
      {open && (
        <>
          <div className="actor-scrim" onClick={() => setOpen(false)} />
          <div className="actor-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onAccount(); }}>
              <Icon name="user" size={16} /> Tài khoản của tôi
            </button>
            <button type="button" role="menuitem" className="danger" onClick={() => void logout().then(() => location.reload())}>
              <Icon name="logout" size={16} /> Đăng xuất
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function App() {
  const [boot, setBoot] = useState<Bootstrap>();
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [error, setError] = useState<{ message: string; status: number }>();
  // Tài khoản mới/được đặt lại mật khẩu: server chặn dữ liệu (403) tới khi đổi mật khẩu.
  const [mustChange, setMustChange] = useState<Me>();
  const [accountOpen, setAccountOpen] = useState(false);
  const route = useRoute();
  const view = route.view;
  const [rail, toggleRail] = useRail();
  useEffect(() => {
    api
      .bootstrap()
      .then((data) => {
        setEnvironment(data.environment);
        setBoot(data);
      })
      .catch((e) => {
        // Phiên ghi nhớ đã hết hạn: xóa để hiện màn đăng nhập thay vì lỗi lặp lại.
        if (e instanceof ApiError && e.status === 401) clearSession();
        if (e instanceof ApiError && e.status === 403)
          api
            .me()
            .then((me) => me.mustChangePassword && setMustChange(me))
            .catch(() => undefined);
        setError({ message: e.message, status: e instanceof ApiError ? e.status : 0 });
      });
    // Lỗi capabilities không chặn app: nav-catalog dùng ma trận vai trò dự phòng.
    api.capabilities().then(setCaps).catch(() => setCaps(null));
  }, []);
  async function refreshBootstrap() {
    setBoot(await api.bootstrap());
  }
  const role = boot?.actor.role || "";
  // Leader được gán làm PM dự án (manager_user_id) cấu hình được biểu mẫu báo cáo như PM.
  const [managesProject, setManagesProject] = useState(false);
  useEffect(() => {
    if (role !== "project-leader") return;
    api
      .projectList()
      .then((list) => setManagesProject(list.some((p) => p.access?.role === "manager")))
      .catch(() => setManagesProject(false));
  }, [role]);
  const items = useMemo(() => visibleNav(caps, role, managesProject), [caps, role, managesProject]);
  const title = navLabel(view);
  useEffect(() => {
    document.title = title ? `${title} · Workspace TKDA` : "Workspace TKDA";
  }, [title]);
  if (error?.status === 401 || error?.message.includes("Phiên")) return <Login />;
  if (mustChange) return <ForcedPasswordChange me={mustChange} onLogout={() => void logout().then(() => location.reload())} />;
  if (error)
    return (
      <main className="center">
        <div className="login">
          <h2>Không thể mở workspace</h2>
          <p>{error.message}</p>
        </div>
      </main>
    );
  if (!boot) return <main className="center">Đang tải workspace…</main>;
  const allowed = canOpen(view, caps, role, managesProject);
  return (
    <main className={`shell${rail ? " is-rail" : ""}`}>
      <Sidebar items={items} view={view} unread={boot.counters.unread} rail={rail} onToggle={toggleRail} />
      <section className="main">
        <header className="top">
          <h1>{title}</h1>
          <div className="top-actions">
            {isPilot() && (
              <span className="top-pilot" title="Dữ liệu thử nghiệm — không dùng cho vận hành thật">
                PILOT
              </span>
            )}
            <Bell role={role} canCompose={canCompose(role, managesProject)} />
            <UserMenu name={boot.actor.name} role={role} onAccount={() => setAccountOpen(true)} />
          </div>
        </header>
        <div className={`content view-${view}`}>
          {!allowed ? (
            <NoAccess view={view} />
          ) : view === "chat" ? (
            <Chat boot={boot} onRefresh={refreshBootstrap} route={route} />
          ) : view === "work" ? (
            <WorkPage boot={boot} route={route} />
          ) : view === "projects" ? (
            <ProjectsPage boot={boot} route={route} />
          ) : view === "approvals" ? (
            <ApprovalsPage boot={boot} />
          ) : view === "handbook" ? (
            <HandbookPage boot={boot} route={route} />
          ) : view === "assets" ? (
            <AssetsPage boot={boot} route={route} />
          ) : view === "users" ? (
            <UsersPage boot={boot} perms={permissionsOf(caps, role)} route={route} />
          ) : view === "report-templates" ? (
            <ReportTemplatesPage boot={boot} />
          ) : view === "settings" ? (
            <SettingsPage boot={boot} />
          ) : view === "bots" ? (
            <BotSettings />
          ) : (
            <TodayPage boot={boot} caps={caps} route={route} />
          )}
        </div>
      </section>
      <BottomNav items={items} view={view} unread={boot.counters.unread} onAccount={() => setAccountOpen(true)} />
      {accountOpen && <AccountDialog onClose={() => setAccountOpen(false)} />}
      <DialogHost />
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
