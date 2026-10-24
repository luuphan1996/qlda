import React, { useCallback, useEffect, useMemo, useState } from "react";
import { askText } from "../ui/dialogs";
import { api, type Bootstrap, type Project } from "../api";
import { FileViewer, type ViewerFile } from "../chat/FileViewer";
import { PROJECT_STATUS, projectStatusOf } from "../projects/project-form";
import { navigate, type Route } from "../route";
import "../cost/cost.css";
import "../field/field.css";
import "../assets/assets.css";
import {
  GUIDE_SECTIONS,
  MILESTONES,
  SCOPE_CATEGORIES,
  SCOPE_LABEL,
  canWrite,
  categoryLabel,
  championCode,
  docCounts,
  docPayload,
  effectiveState,
  externalUrl,
  filterSurvey,
  formError,
  formOf,
  internalFileId,
  isAdminLike,
  levelHint,
  levelOf,
  milestoneName,
  monthLabel,
  monthRoute,
  routeMonthKey,
  routeOf,
  sortGuide,
  splitDocs,
  surveyGroups,
  surveyMonthKey,
  surveyOwner,
  uploadKind,
  visibleProjects,
  type DocForm,
  type HandbookDoc,
  type HandbookScope,
  type SurveyBoard,
  type SurveyGroup,
} from "./model";
import "./handbook.css";

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const ask = (question: string, fallback: string) => askText(question, { defaultValue: fallback });
const dmy = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : iso);
const MAX_FILE = 10 * 1024 * 1024;
// Mở khóa Tài liệu Phòng giữ 15 phút trong phiên trang, như QLDA (HANDBOOK_DEPT_UNLOCK_TTL).
const DEPT_TTL = 15 * 60 * 1000;
let deptUnlockedAt = 0;

type AddTarget = { scope: HandbookScope; category?: string; projectId?: string; doc?: HandbookDoc };

// Tài liệu phòng TKDA — thay màn #/handbook của QLDA: Sổ tay triển khai (4 danh mục) và
// Tài liệu công việc (Tài liệu Phòng có khóa mật khẩu, Báo cáo khảo sát, Tài liệu dự án).
export function HandbookPage({ boot, route }: { boot: Bootstrap; route: Route }) {
  const role = boot.actor.role;
  const r = routeOf(route.params);
  const [docs, setDocs] = useState<HandbookDoc[]>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [board, setBoard] = useState<SurveyBoard | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<AddTarget>();
  const [viewer, setViewer] = useState<ViewerFile>();

  useEffect(() => {
    let live = true;
    api
      .handbook()
      .then((list) => live && setDocs(list))
      .catch((e) => live && setError(errText(e, "Không tải được tài liệu")));
    // Danh hiệu khảo sát tính ở server; lỗi không chặn danh sách tài liệu.
    api
      .surveyChampion()
      .then((b) => live && setBoard(b))
      .catch(() => live && setBoard(null));
    return () => {
      live = false;
    };
  }, [version]);
  useEffect(() => {
    // Cần cho quyền ghi tài liệu dự án (access.manage), chọn dự án và danh sách Tài liệu dự án.
    api
      .projectList()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, []);

  // Đổi mục thì bỏ thông báo của thao tác trước (không để "Đã xóa…" treo sang mục khác).
  useEffect(() => setNotice(""), [r.tab, r.sub]);
  const parts = useMemo(() => splitDocs(docs || []), [docs]);
  const go = (params: Record<string, string | undefined>) => navigate("handbook", params);
  const open = useCallback((doc: HandbookDoc) => {
    const id = internalFileId(doc);
    if (id) setViewer({ id, name: doc.attachmentName || doc.title || "Tài liệu", type: "", size: 0, actorName: doc.ownerName || doc.updatedBy, source: "project" });
  }, []);
  async function remove(doc: HandbookDoc) {
    const reason = await ask(`Xóa tài liệu "${doc.title}" khỏi ${SCOPE_LABEL[doc.scope || "handbook"]}? Nhập lý do:`, "Thay thế phiên bản cũ");
    if (!reason) return;
    setError("");
    setNotice("");
    try {
      await api.deleteHandbookDoc(doc.id, reason);
      setNotice(`Đã xóa tài liệu "${doc.title}".`);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errText(e, "Không xóa được tài liệu"));
    }
  }
  const rowProps = { role, projects, onOpen: open, onEdit: (doc: HandbookDoc) => setEditing({ scope: doc.scope || "handbook", doc }), onDelete: (doc: HandbookDoc) => void remove(doc) };
  const loading = !docs && !error;
  const workSubs: [string, string][] = [
    ...(isAdminLike(role) ? ([["department", "Tài liệu Phòng"]] as [string, string][]) : []),
    ["survey", "Báo cáo khảo sát"],
    ["project", "Tài liệu dự án"],
  ];
  const sub = r.tab === "work" && r.sub === "department" && !isAdminLike(role) ? "survey" : r.sub;

  return (
    <section className="fd-page eq-page hb-page">
      <header className="as-head">
        <div>
          <small>Kho tài liệu phòng</small>
          <p>Sổ tay triển khai dùng chung và tài liệu công việc: tài liệu phòng, báo cáo khảo sát, hồ sơ theo từng dự án.</p>
        </div>
      </header>
      <div className="fd-viewtabs" role="tablist" aria-label="Nhóm tài liệu">
        {(
          [
            ["guide", "Sổ tay triển khai"],
            ["work", "Tài liệu công việc"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={r.tab === key} className={r.tab === key ? "is-on" : ""} onClick={() => go({ tab: key === "guide" ? undefined : key })}>
            {label}
          </button>
        ))}
      </div>
      <nav className="hb-subtabs" aria-label="Danh mục">
        {(r.tab === "guide" ? GUIDE_SECTIONS.map((s) => [s.key, s.tab] as [string, string]) : workSubs).map(([key, label]) => (
          <button key={key} type="button" className={sub === key ? "is-on" : ""} aria-current={sub === key ? "page" : undefined} onClick={() => go({ tab: r.tab === "guide" ? undefined : "work", sub: key })}>
            {label}
          </button>
        ))}
      </nav>
      {error && <output className="cr-error">{error}</output>}
      {notice && <output key={notice} className="pj-staff-notice">{notice}</output>}

      {r.tab === "guide" ? (
        <GuideSection sectionKey={sub} docs={parts.handbook} loading={loading} canAdd={isAdminLike(role)} onAdd={(category) => setEditing({ scope: "handbook", category })} {...rowProps} />
      ) : sub === "department" ? (
        <DepartmentSection docs={parts.department} loading={loading} onAdd={() => setEditing({ scope: "department" })} {...rowProps} />
      ) : sub === "project" ? (
        <ProjectDocsSection projectId={r.project} docs={parts.project} loading={loading} onAdd={(projectId) => setEditing({ scope: "project", projectId })} {...rowProps} />
      ) : (
        <SurveySection person={r.person} month={r.month} docs={parts.survey} board={board} loading={loading} onAdd={() => setEditing({ scope: "survey" })} {...rowProps} />
      )}

      {editing && (
        <DocDialog
          target={editing}
          role={role}
          projects={projects}
          onClose={() => setEditing(undefined)}
          onSaved={(message) => {
            setEditing(undefined);
            setError("");
            setNotice(message);
            setVersion((v) => v + 1);
          }}
        />
      )}
      {viewer && <FileViewer file={viewer} onClose={() => setViewer(undefined)} />}
    </section>
  );
}

type RowProps = {
  role: string;
  projects: Project[];
  onOpen: (doc: HandbookDoc) => void;
  onEdit: (doc: HandbookDoc) => void;
  onDelete: (doc: HandbookDoc) => void;
};

function DocList({ docs, empty, loading, ...row }: RowProps & { docs: HandbookDoc[]; empty: string; loading?: boolean }) {
  if (loading) return <p className="cr-muted">Đang tải tài liệu…</p>;
  return (
    <ul className="eq-list hb-list">
      {docs.map((doc) => (
        <DocRow key={doc.id} doc={doc} {...row} />
      ))}
      {!docs.length && <li className="fd-empty">{empty}</li>}
    </ul>
  );
}

function DocRow({ doc, role, projects, onOpen, onEdit, onDelete }: RowProps & { doc: HandbookDoc }) {
  const state = effectiveState(doc);
  const writable = canWrite(role, doc, projects);
  const internal = internalFileId(doc);
  const external = externalUrl(doc);
  const scope = doc.scope || "handbook";
  const meta = [
    doc.version || "v1",
    scope === "survey" ? (doc.effectiveDate ? `Ngày báo cáo ${dmy(doc.effectiveDate)}` : "") : doc.effectiveDate ? `Hiệu lực ${dmy(doc.effectiveDate)}` : "Hiệu lực ngay",
    scope === "handbook" ? (doc.milestoneCode ? milestoneName(doc.milestoneCode) : "Dùng chung") : "",
    doc.projectName,
    doc.updatedBy ? `Cập nhật bởi ${doc.updatedBy}` : "",
  ].filter(Boolean);
  return (
    <li className={`hb-doc hb-${doc.status || "active"}`}>
      <span className="eq-main">
        <span className="hb-badges">
          <i className="hb-cat">{categoryLabel(doc.category, scope)}</i>
          <i className={`hb-state hb-state-${state.key}`}>{state.label}</i>
        </span>
        <b>{doc.title}</b>
        <small>{doc.description || doc.attachmentName || "Chưa có mô tả"}</small>
        <small>{meta.join(" · ")}</small>
      </span>
      <span className="eq-side">
        <span className="eq-row-actions">
          {internal ? (
            <button type="button" onClick={() => onOpen(doc)}>
              Mở
            </button>
          ) : external ? (
            <a href={external} target="_blank" rel="noreferrer">
              Mở ↗
            </a>
          ) : doc.url ? (
            <small title={doc.url}>Liên kết nội bộ</small>
          ) : (
            <small>Chưa có tệp</small>
          )}
          {writable && (
            <button type="button" onClick={() => onEdit(doc)}>
              Sửa
            </button>
          )}
          {writable && (
            <button type="button" className="danger" onClick={() => onDelete(doc)}>
              Xóa
            </button>
          )}
        </span>
      </span>
    </li>
  );
}

function SectionHead({ eyebrow, title, hint, action }: { eyebrow: string; title: string; hint: string; action?: React.ReactNode }) {
  return (
    <div className="hb-head">
      <div>
        <small>{eyebrow}</small>
        <h3>{title}</h3>
        <p>{hint}</p>
      </div>
      {action}
    </div>
  );
}

function GuideSection({ sectionKey, docs, loading, canAdd, onAdd, ...row }: RowProps & { sectionKey: string; docs: HandbookDoc[]; loading: boolean; canAdd: boolean; onAdd: (category: string) => void }) {
  const section = GUIDE_SECTIONS.find((s) => s.key === sectionKey) || GUIDE_SECTIONS[0];
  const list = sortGuide(docs.filter((d) => (d.category || "forms") === section.key));
  return (
    <section className="hb-section">
      <SectionHead
        eyebrow={section.tab}
        title={section.title}
        hint={section.hint}
        action={
          canAdd && (
            <button type="button" className="cr-btn" onClick={() => onAdd(section.key)}>
              ＋ Tài liệu
            </button>
          )
        }
      />
      <DocList docs={list} empty={section.empty} loading={loading} {...row} />
    </section>
  );
}

function DepartmentSection({ docs, loading, onAdd, ...row }: RowProps & { docs: HandbookDoc[]; loading: boolean; onAdd: () => void }) {
  const [unlocked, setUnlocked] = useState(() => Date.now() - deptUnlockedAt < DEPT_TTL);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!unlocked) return;
    const t = window.setTimeout(() => setUnlocked(false), Math.max(0, DEPT_TTL - (Date.now() - deptUnlockedAt)));
    return () => window.clearTimeout(t);
  }, [unlocked]);
  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    if (!password) return setError("Vui lòng nhập mật khẩu.");
    setBusy(true);
    setError("");
    try {
      await api.reauth(password);
      deptUnlockedAt = Date.now();
      setPassword("");
      setUnlocked(true);
    } catch (reason) {
      setError(errText(reason, "Mật khẩu không đúng hoặc tài khoản không hợp lệ."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="hb-section">
      <SectionHead
        eyebrow="Khu vực hạn chế"
        title="Tài liệu Phòng"
        hint="Chỉ Admin dự án và Ban lãnh đạo phòng truy cập được. Cần xác thực lại mật khẩu trước khi xem."
        action={
          unlocked && (
            <span className="hb-head-actions">
              <button
                type="button"
                className="cr-btn ghost"
                onClick={() => {
                  deptUnlockedAt = 0;
                  setUnlocked(false);
                }}
              >
                Khóa lại
              </button>
              <button type="button" className="cr-btn" onClick={onAdd}>
                ＋ Tài liệu
              </button>
            </span>
          )
        }
      />
      {unlocked ? (
        <>
          <small className="cr-muted">Tổng {docs.length} tài liệu nội bộ phòng. Tự khóa lại sau 15 phút.</small>
          <DocList docs={docs} empty="Chưa có tài liệu nội bộ. Bấm “＋ Tài liệu” để bổ sung." loading={loading} {...row} />
        </>
      ) : (
        <form className="hb-lock" onSubmit={unlock}>
          <div>
            <b>Khu vực cần xác thực</b>
            <p>Nhập lại mật khẩu đăng nhập của bạn để mở khoá danh sách tài liệu phòng.</p>
          </div>
          <div className="hb-lock-form">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Mật khẩu đăng nhập" aria-label="Mật khẩu đăng nhập" />
            <button className="cr-btn" disabled={busy}>
              {busy ? "Đang kiểm tra…" : "Mở khoá"}
            </button>
          </div>
          {error && <output className="cr-error">{error}</output>}
        </form>
      )}
    </section>
  );
}

function LevelBadge({ board, code }: { board: SurveyBoard | null; code: string }) {
  const entry = levelOf(board, code);
  if (!entry) return null;
  return (
    <span className={`hb-level is-level-${entry.level}`} title={levelHint(entry)}>
      {entry.levelIcon} Cấp {entry.level} · {entry.levelName}
    </span>
  );
}

function LevelLegend({ board }: { board: SurveyBoard | null }) {
  const tiers = board?.levelTiers || [];
  if (!tiers.length) return null;
  return (
    <div className="hb-legend">
      <small>Thang cấp bậc khảo sát (luỹ kế, chỉ lên không xuống)</small>
      <div>
        {tiers.map((t) => (
          <span key={t.level} className={`hb-level is-level-${t.level}`}>
            {t.icon} {t.name} <em>từ {t.min}</em>
          </span>
        ))}
      </div>
    </div>
  );
}

function ChampionBanner({ board }: { board: SurveyBoard | null }) {
  if (!board?.monthKey) return null;
  const label = monthLabel(board.monthKey);
  if (board.tied?.length > 1)
    return (
      <div className="hb-champion is-tied">
        <span aria-hidden>🏆</span>
        <div>
          <b>Ông trùm khảo sát {label}: đang hoà</b>
          <small>
            {board.tied.map((e) => e.name).join(", ")} cùng {board.tied[0].count} file. Ai nộp thêm trước sẽ giữ danh hiệu.
          </small>
        </div>
      </div>
    );
  const champion = board.champion;
  if (!champion?.count)
    return (
      <div className="hb-champion is-empty">
        <span aria-hidden>🏆</span>
        <div>
          <b>Danh hiệu Ông trùm khảo sát {label} đang trống</b>
          <small>Nộp báo cáo khảo sát trong tháng để ghi tên lên bảng vàng.</small>
        </div>
      </div>
    );
  const runnerUp = board.ranking.find((e) => e.ownerKey !== champion.ownerKey && e.count > 0);
  return (
    <button type="button" className="hb-champion" onClick={() => navigate("handbook", { tab: "work", sub: "survey", person: champion.employeeCode, month: monthRoute(board.monthKey) })}>
      <span aria-hidden>🏆</span>
      <div>
        <b>
          Ông trùm khảo sát {label}: {champion.name}
        </b>
        <small>
          {champion.count} báo cáo khảo sát trong tháng
          {runnerUp ? ` · bám sát: ${runnerUp.name} (${runnerUp.count} file)` : ""}
        </small>
      </div>
      <em aria-hidden>›</em>
    </button>
  );
}

function SurveySection({ person, month, docs, board, loading, onAdd, ...row }: RowProps & { person: string; month: string; docs: HandbookDoc[]; board: SurveyBoard | null; loading: boolean; onAdd: () => void }) {
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("");
  const canAdd = canWrite(row.role, { scope: "survey" }, row.projects);
  const filtered = filterSurvey(docs, keyword, category);
  const allGroups = surveyGroups(docs);
  const groups = surveyGroups(filtered);
  const code = person.toUpperCase();
  const group = code ? allGroups.get(code) : undefined;
  const monthKey = routeMonthKey(month);
  const champion = championCode(board);
  const go = (params: Record<string, string | undefined>) => navigate("handbook", { tab: "work", sub: "survey", ...params });
  const filtering = Boolean(keyword.trim() || category);

  let crumb: React.ReactNode = <span aria-current="page">Danh sách nhân sự</span>;
  let meta = "";
  let body: React.ReactNode;
  if (loading) body = <p className="cr-muted">Đang tải tài liệu…</p>;
  else if (code && !group) {
    meta = `Không tìm thấy nhân sự có mã ${person}.`;
    body = <p className="fd-empty">Đường dẫn nhân sự không tồn tại hoặc bạn không có quyền xem dữ liệu này.</p>;
  } else if (!group) {
    meta = docs.length ? `${groups.size} nhân sự · ${new Set(filtered.map(surveyMonthKey)).size} tháng · ${filtered.length} tài liệu. Chọn nhân sự để theo dõi.` : "Chưa có báo cáo khảo sát nào.";
    body = groups.size ? (
      <>
        <ChampionBanner board={board} />
        <LevelLegend board={board} />
        <div className="hb-cards">
          {[...groups.values()]
            .sort((a, b) => a.owner.name.localeCompare(b.owner.name, "vi"))
            .map((g) => (
              <PersonCard key={g.owner.routeCode} group={g} board={board} champion={champion} onOpen={() => go({ person: g.owner.routeCode })} />
            ))}
        </div>
      </>
    ) : (
      <p className="fd-empty">{filtering ? "Không có nhân sự hoặc báo cáo khảo sát khớp bộ lọc." : "Chưa có báo cáo khảo sát. PM/Leader có thể thêm tài liệu tại đây."}</p>
    );
  } else {
    const scoped = filtered.filter((d) => surveyOwner(d).routeCode === code);
    const scopedGroup = surveyGroups(scoped).get(code);
    crumb = (
      <>
        <button type="button" onClick={() => go({})}>
          Báo cáo khảo sát
        </button>
        <span aria-hidden>›</span>
        {month ? (
          <button type="button" onClick={() => go({ person: group.owner.routeCode })}>
            {group.owner.name}
          </button>
        ) : (
          <span aria-current="page">{group.owner.name}</span>
        )}
        {month && monthKey && group.months.has(monthKey) && (
          <>
            <span aria-hidden>›</span>
            <span aria-current="page">{monthLabel(monthKey)}</span>
          </>
        )}
      </>
    );
    if (month && (!monthKey || !group.months.has(monthKey))) {
      meta = `Không tìm thấy kỳ báo cáo ${month}.`;
      body = <p className="fd-empty">Đường dẫn tháng không hợp lệ hoặc tháng này chưa có tài liệu.</p>;
    } else if (!month) {
      const level = levelOf(board, code);
      meta = `${group.owner.name} · ${scopedGroup?.months.size || 0} tháng · ${scoped.length} tài liệu. Chọn tháng để xem file.`;
      body = (
        <>
          {champion && champion === code && board?.champion && (
            <div className="hb-champion is-owner">
              <span aria-hidden>🏆</span>
              <div>
                <b>Đang giữ danh hiệu Ông trùm khảo sát {monthLabel(board.monthKey)}</b>
                <small>{board.champion.count} báo cáo khảo sát trong tháng.</small>
              </div>
            </div>
          )}
          {level && (
            <div className="hb-champion is-level">
              <span aria-hidden>{level.levelIcon || "🎖️"}</span>
              <div>
                <b>
                  Cấp {level.level} · {level.levelName}
                </b>
                <small>
                  {level.total} báo cáo khảo sát luỹ kế
                  {level.nextName ? ` · còn ${level.remaining} để lên "${level.nextName}"` : " · đã đạt cấp cao nhất"}
                </small>
              </div>
            </div>
          )}
          {scopedGroup?.months.size ? (
            <div className="hb-cards">
              {[...scopedGroup.months.entries()]
                .sort(([a], [b]) => b.localeCompare(a))
                .map(([key, list]) => (
                  <button key={key} type="button" className="hb-card" onClick={() => go({ person: group.owner.routeCode, month: monthRoute(key) })}>
                    <span className="hb-avatar is-month" aria-hidden>
                      📅
                    </span>
                    <span className="hb-card-copy">
                      <b>{monthLabel(key)}</b>
                      <small>{list.length} tài liệu khảo sát</small>
                    </span>
                    <em aria-hidden>›</em>
                  </button>
                ))}
            </div>
          ) : (
            <p className="fd-empty">{filtering ? "Không có tháng báo cáo khớp bộ lọc." : "Nhân sự này chưa có báo cáo khảo sát."}</p>
          )}
        </>
      );
    } else {
      const monthDocs = scoped.filter((d) => surveyMonthKey(d) === monthKey).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      meta = `${group.owner.name} · ${monthLabel(monthKey)} · ${monthDocs.length} tài liệu.`;
      body = <DocList docs={monthDocs} empty={filtering ? "Không có tài liệu trong tháng khớp bộ lọc." : "Tháng này chưa có tài liệu khảo sát."} {...row} />;
    }
  }

  return (
    <section className="hb-section">
      <SectionHead
        eyebrow="Tài liệu công việc"
        title="Báo cáo khảo sát"
        hint="Biên bản, báo cáo và dữ liệu hiện trường thu thập khi khảo sát, có thể gắn kèm dự án tương ứng."
        action={
          canAdd && (
            <button type="button" className="cr-btn" onClick={onAdd}>
              ＋ Tài liệu
            </button>
          )
        }
      />
      <div className="as-filters">
        <label className="cr-field">
          <span>Tìm</span>
          <input type="search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Nhân sự, tên tài liệu, dự án…" />
        </label>
        <label className="cr-field">
          <span>Danh mục</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Tất cả danh mục</option>
            {SCOPE_CATEGORIES.survey.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <nav className="hb-crumb" aria-label="Điều hướng báo cáo khảo sát">
        {crumb}
      </nav>
      {meta && <small className="cr-muted">{meta}</small>}
      {body}
    </section>
  );
}

function PersonCard({ group, board, champion, onOpen }: { group: SurveyGroup; board: SurveyBoard | null; champion: string; onOpen: () => void }) {
  const initials =
    group.owner.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(-2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "?";
  const isChampion = Boolean(champion) && group.owner.routeCode === champion;
  return (
    <button type="button" className={`hb-card${isChampion ? " is-champion" : ""}`} onClick={onOpen} aria-label={`Xem báo cáo của ${group.owner.name}`}>
      <span className="hb-avatar" aria-hidden>
        {initials}
      </span>
      <span className="hb-card-copy">
        <b>{group.owner.name}</b>
        <small>{group.owner.employeeCode || "Chưa có mã nhân viên"}</small>
        <span className="hb-badges">
          <LevelBadge board={board} code={group.owner.routeCode} />
          {isChampion && <span className="hb-crown">🏆 Ông trùm khảo sát</span>}
        </span>
      </span>
      <span className="hb-count">
        {group.docs.length} file · {group.months.size} tháng
      </span>
      <em aria-hidden>›</em>
    </button>
  );
}

function ProjectDocsSection({ projectId, docs, loading, onAdd, ...row }: RowProps & { projectId: string; docs: HandbookDoc[]; loading: boolean; onAdd: (projectId: string) => void }) {
  const [keyword, setKeyword] = useState("");
  const [showClosed, setShowClosed] = useState(false);
  const [category, setCategory] = useState("");
  const project = row.projects.find((p) => p.id === projectId);
  const go = (params: Record<string, string | undefined>) => navigate("handbook", { tab: "work", sub: "project", ...params });
  if (projectId && project) {
    const list = docs.filter((d) => d.projectId === project.id && (!category || d.category === category));
    return (
      <section className="hb-section">
        <div className="hb-head">
          <div>
            <button type="button" className="cr-btn small ghost" onClick={() => go({})}>
              ← Danh sách dự án
            </button>
            <h3>{project.name || "Tài liệu dự án"}</h3>
            <p>
              {project.projectCode || "Chưa có mã"} · PM {project.manager || "Chưa gán"} · {list.length} tài liệu
            </p>
          </div>
          {canWrite(row.role, { scope: "project", projectId: project.id }, row.projects) && (
            <button type="button" className="cr-btn" onClick={() => onAdd(project.id)}>
              ＋ Tài liệu
            </button>
          )}
        </div>
        <div className="as-filters">
          <label className="cr-field">
            <span>Danh mục</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Tất cả danh mục</option>
              {SCOPE_CATEGORIES.project.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <DocList docs={list} loading={loading} empty={category ? "Không có tài liệu thuộc danh mục này." : "Chưa có tài liệu cho dự án. Thêm báo cáo, văn bản hoặc công văn liên quan tại đây."} {...row} />
      </section>
    );
  }
  const counts = docCounts(docs);
  const visible = visibleProjects(row.projects, keyword, showClosed);
  return (
    <section className="hb-section">
      <SectionHead eyebrow="Tài liệu công việc" title="Tài liệu dự án" hint="Chọn dự án để xem và bổ sung báo cáo, văn bản, công văn liên quan của dự án đó." />
      <div className="as-filters">
        <label className="cr-field">
          <span>Tìm</span>
          <input type="search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Tên, mã dự án, PM…" />
        </label>
        <label className="hb-check">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Hiện cả dự án đã hoàn thành
        </label>
      </div>
      {projectId && !project && <p className="cr-muted">Không tìm thấy dự án trong danh sách bạn được xem.</p>}
      <div className="hb-cards">
        {visible.map((p) => {
          const status = projectStatusOf(p);
          return (
            <button key={p.id} type="button" className="hb-card hb-project" onClick={() => go({ project: p.id })}>
              <span className="hb-card-copy">
                <span className={`hb-pstatus is-${status}`}>{PROJECT_STATUS.find(([k]) => k === status)?.[1] || status}</span>
                <b>{p.name || "Dự án chưa đặt tên"}</b>
                <small>
                  {p.projectCode || "Chưa có mã"} · PM {p.manager || "Chưa gán"}
                </small>
              </span>
              <span className="hb-count">{counts[p.id] || 0} tài liệu</span>
            </button>
          );
        })}
      </div>
      {!visible.length && <p className="fd-empty">{row.projects.length ? "Không có dự án khớp bộ lọc hiện tại." : "Bạn chưa được phân công dự án nào."}</p>}
    </section>
  );
}

function DocDialog({ target, role, projects, onClose, onSaved }: { target: AddTarget; role: string; projects: Project[]; onClose: () => void; onSaved: (message: string) => void }) {
  const [form, setForm] = useState<DocForm>(() => formOf(target.doc || null, target.scope, target.category, target.projectId));
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof DocForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });
  const scope = form.scope;
  const needsProject = scope === "project" || scope === "survey";
  const selectable = projects.filter((p) => canWrite(role, { scope, projectId: p.id }, projects));
  // Đang sửa tài liệu của dự án ngoài danh sách chọn được: vẫn hiện đúng dự án hiện tại.
  const options = selectable.map((p) => ({ id: p.id, name: p.name || p.projectCode || p.id }));
  if (form.projectId && !options.some((p) => p.id === form.projectId)) options.unshift({ id: form.projectId, name: target.doc?.projectName || form.projectId });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const problem = formError(form, Boolean(file)) || (file && file.size > MAX_FILE ? `File ${file.name} vượt quá 10MB. Vui lòng nén hoặc dùng file nhẹ hơn.` : "");
    if (problem) return setError(problem);
    if (!canWrite(role, { scope, projectId: needsProject ? form.projectId : "" }, projects)) return setError("Bạn không có quyền cập nhật tài liệu ở mục này.");
    setBusy(true);
    setError("");
    try {
      const uploaded = file ? await api.uploadProjectFile(needsProject ? form.projectId : "", file, uploadKind(scope, needsProject ? form.projectId : "")) : null;
      const payload = docPayload(form, uploaded);
      await api.saveHandbookDoc(payload, form.id || undefined);
      onSaved(form.id ? `Đã cập nhật tài liệu "${payload.title}".` : `Đã thêm tài liệu "${payload.title}".`);
    } catch (reason) {
      setError(errText(reason, "Không lưu được tài liệu"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="cr-dialog cr-form" onSubmit={save} autoComplete="off">
        <header>
          <div>
            <small>{SCOPE_LABEL[scope]}</small>
            <h2>{form.id ? "Sửa tài liệu" : "Thêm tài liệu"}</h2>
          </div>
          <button type="button" className="cr-close" aria-label="Đóng" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="st-grid">
          <label className="cr-field">
            <span>Danh mục</span>
            <select value={form.category} onChange={set("category")}>
              {SCOPE_CATEGORIES[scope].map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {needsProject && (
            <label className="cr-field">
              <span>Dự án</span>
              <select value={form.projectId} onChange={set("projectId")} disabled={scope === "project"} required={scope === "project"}>
                {scope === "survey" && <option value="">Không gắn dự án</option>}
                {options.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="cr-field st-wide">
            <span>Tên tài liệu</span>
            <input value={form.title} onChange={set("title")} placeholder="VD: Biên bản nghiệm thu" required autoFocus />
          </label>
          <label className="cr-field st-wide">
            <span>Liên kết tài liệu</span>
            <input value={form.url} onChange={set("url")} placeholder="https://... hoặc /api/projects/files/..." />
          </label>
          <label className="cr-field st-wide">
            <span>Tải tệp lên{form.attachmentId && !file ? " (để trống nếu giữ tệp hiện tại)" : ""}</span>
            <input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </label>
          <label className="cr-field">
            <span>Version</span>
            <input value={form.version} onChange={set("version")} />
          </label>
          <label className="cr-field">
            <span>{scope === "survey" ? "Ngày báo cáo" : "Ngày hiệu lực"}</span>
            <input type="date" value={form.effectiveDate} onChange={set("effectiveDate")} />
          </label>
          {scope === "handbook" && (
            <label className="cr-field">
              <span>Milestone</span>
              <select value={form.milestoneCode} onChange={set("milestoneCode")}>
                <option value="">Không gắn milestone</option>
                {MILESTONES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="cr-field">
            <span>Trạng thái</span>
            <select value={form.status} onChange={set("status")}>
              <option value="active">Đang hiệu lực</option>
              <option value="draft">Nháp</option>
              <option value="archived">Lưu trữ</option>
            </select>
          </label>
          <label className="cr-field st-wide">
            <span>Mô tả</span>
            <textarea rows={3} value={form.description} onChange={set("description")} />
          </label>
        </div>
        {error && <output className="cr-error">{error}</output>}
        <footer className="cr-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose}>
            Hủy
          </button>
          <button className="cr-btn" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu tài liệu"}
          </button>
        </footer>
      </form>
    </div>
  );
}
