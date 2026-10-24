const pad = (n: number) => String(n).padStart(2, "0");

// "14:00–15:00 · Thứ Năm 02/10" theo giờ máy người dùng.
export function meetingWhen(startsAt: string, endsAt?: string | null) {
  const start = new Date(startsAt);
  const days = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
  const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const end = endsAt ? `–${hm(new Date(endsAt))}` : "";
  return `${hm(start)}${end} · ${days[start.getDay()]} ${pad(start.getDate())}/${pad(start.getMonth() + 1)}`;
}

export function meetingHost(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host.includes("meet.google")) return "Google Meet";
    if (host.includes("teams.")) return "Microsoft Teams";
    if (host.includes("zoom.")) return "Zoom";
    if (host.includes("zalo")) return "Zalo";
    return host;
  } catch {
    return "";
  }
}

// Mặc định: giờ chẵn kế tiếp, kéo dài 1 giờ.
export function nextSlot(now = new Date()) {
  const start = new Date(now);
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  return { start, end: new Date(start.getTime() + 3600_000) };
}
