import type { OpsCard } from "../api";
import { openLink } from "../links";
import { navigate } from "../route";

// Thẻ của "Trợ lý vận hành": mỗi dòng một việc cần xử lý, nút mở đúng màn nghiệp vụ
// (backend kiểm quyền lại khi bấm, bot không tự thay đổi dữ liệu).
export function OpsCardView({ card }: { card: OpsCard }) {
  return (
    <div className={`wc-ops-card bot-${card.bot}`}>
      <strong>{card.title}</strong>
      {card.items.length > 0 && (
        <ul>
          {card.items.map((item, index) => (
            <li key={index} className={`sev-${item.severity}`}>
              <span>
                <b>{item.title}</b>
                {item.detail && <small>{item.detail}</small>}
              </span>
              {item.link && (
                <button type="button" onClick={() => openLink(item.link, navigate)}>
                  {item.actionLabel || "Mở"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {card.actions?.length ? (
        <div className="wc-ops-actions">
          {card.actions.map((action) => (
            <button key={action.link} type="button" onClick={() => openLink(action.link, navigate)}>
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
