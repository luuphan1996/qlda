import { useEffect, useState } from "react";
import { api, type OpsBotChannel } from "../api";

const HINT: Record<string, string> = {
  health_digest: "Cảnh báo mức cao từ Phòng điều hành: thiếu sản lượng, chờ xác nhận, thiết bị, chấm công, CR. Mỗi loại tối đa một lần mỗi ngày.",
  work_due: "Nhắc trong luồng gốc khi việc giao từ tin nhắn sắp đến hạn hoặc quá hạn, gọi tên người nhận.",
  report_reminder: "Sau 16:00 ngày làm việc, gọi tên Leader/Support chưa có báo cáo tiến độ nào được nhập. Mặc định tắt.",
};

// Bot nghiệp vụ không dùng AI: bật/tắt theo kênh Báo cáo của từng dự án (thẻ cảnh báo, nhắc báo cáo đăng ở đó;
// nhắc hạn việc trả lời ngay trong luồng gốc).
export function OpsBotSettings() {
  const [channels, setChannels] = useState<OpsBotChannel[]>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState("");

  useEffect(() => {
    api.opsBots().then(setChannels).catch((reason) => setError(reason.message));
  }, []);

  async function toggle(channel: OpsBotChannel, key: string, enabled: boolean) {
    setSaving(`${channel.channelId}:${key}`);
    setError("");
    try {
      await api.setOpsBot(channel.channelId, key, enabled);
      setChannels((list) =>
        list?.map((c) =>
          c.channelId === channel.channelId ? { ...c, bots: c.bots.map((b) => (b.key === key ? { ...b, enabled } : b)) } : c,
        ),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không lưu được cấu hình bot");
    } finally {
      setSaving("");
    }
  }

  return (
    <section className="ops-bot-settings">
      <header>
        <h3>Bot nghiệp vụ</h3>
        <p>Trợ lý vận hành chỉ nhắc và đưa nút mở màn xử lý, không tự thay đổi dữ liệu và không gửi dữ liệu ra ngoài.</p>
      </header>
      {error && <output className="bot-error">{error}</output>}
      {!channels ? (
        !error && <p>Đang tải…</p>
      ) : channels.length === 0 ? (
        <p>Anh/chị chưa quản lý kênh dự án nào.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Dự án</th>
              {channels[0].bots.map((b) => (
                <th key={b.key} title={HINT[b.key]}>{b.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {channels.map((channel) => (
              <tr key={channel.channelId}>
                <td>{channel.projectName}</td>
                {channel.bots.map((b) => (
                  <td key={b.key}>
                    <label className="bot-toggle">
                      <input
                        type="checkbox"
                        checked={b.enabled}
                        disabled={saving === `${channel.channelId}:${b.key}`}
                        aria-label={`${b.label} – ${channel.projectName}`}
                        onChange={(e) => void toggle(channel, b.key, e.target.checked)}
                      />
                      <span>{b.enabled ? "Bật" : "Tắt"}</span>
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl>
        {Object.entries(HINT).map(([key, hint]) => (
          <div key={key}>
            <dt>{channels?.[0]?.bots.find((b) => b.key === key)?.label || key}</dt>
            <dd>{hint}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
