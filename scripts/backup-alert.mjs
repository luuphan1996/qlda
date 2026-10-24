#!/usr/bin/env node
// Canh gác backup: chạy sau ca backup đêm, đọc `backup-daily.sh --status` rồi
// bắn Telegram nếu KHÔNG healthy. Lý do tồn tại: 25/07-10/08/2026 backup hỏng
// 18 ngày liên tiếp mà không ai biết, vì trạng thái chỉ nằm im trong file JSON.
//
//   node scripts/backup-alert.mjs             # im lặng khi tốt, báo khi hỏng
//   node scripts/backup-alert.mjs --always    # báo cả khi tốt (dùng để thử)
//   node scripts/backup-alert.mjs --dry-run   # in ra màn hình, không gửi
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const always = args.includes("--always");
const dataRoot = process.env.QLDA_DATA_ROOT || "/home/tkdahcm/NAS_Data/QLDA_TKDA";
const configPath = process.env.OPENCLAW_CONFIG_PATH || resolve(homedir(), ".openclaw/openclaw.json");

function formatAge(seconds) {
  if (!Number.isFinite(seconds)) return "không rõ";
  const hours = Math.floor(seconds / 3600);
  if (hours < 48) return `${hours} giờ trước`;
  return `${Math.floor(hours / 24)} ngày trước`;
}

// Trả {healthy, text}. Mọi nhánh lỗi đều coi là KHÔNG healthy — thà báo động
// thừa còn hơn im lặng như lần hỏng 18 ngày.
async function checkBackup() {
  let status;
  try {
    const { stdout } = await run("bash", [resolve(rootDir, "scripts/backup-daily.sh"), "--status"], {
      env: { ...process.env, QLDA_DATA_ROOT: dataRoot },
      timeout: 120000,
    });
    status = JSON.parse(stdout);
  } catch (error) {
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").pop();
    return {
      healthy: false,
      text: `🔴 BACKUP QLDA HỎNG\n\nKhông lấy được trạng thái backup.\nChi tiết: ${detail || "không rõ"}\n\nKiểm tra: logs/backup-daily.log`,
    };
  }

  if (status.status !== "healthy") {
    return {
      healthy: false,
      text: `🔴 BACKUP QLDA QUÁ HẠN\n\nBản gần nhất: ${status.snapshot || "không có"} (${formatAge(status.age_seconds)}).\nNgưỡng cho phép: ${Math.round((status.maximum_age_seconds || 0) / 3600)} giờ.\n\nKiểm tra: logs/backup-daily.log`,
    };
  }

  // Healthy mới chỉ nghĩa là "có bản mới". Verify thêm để chắc file không hỏng.
  try {
    await run("bash", [resolve(rootDir, "scripts/backup-daily.sh"), "--verify", "latest"], {
      env: { ...process.env, QLDA_DATA_ROOT: dataRoot },
      timeout: 600000,
    });
  } catch (error) {
    const detail = String(error.stderr || error.stdout || error.message).trim().split("\n").pop();
    return {
      healthy: false,
      text: `🔴 BACKUP QLDA LỖI DỮ LIỆU\n\nCó bản ${status.snapshot} nhưng kiểm tra checksum/archive KHÔNG đạt.\nChi tiết: ${detail || "không rõ"}\n\nBản backup này không phục hồi được.`,
    };
  }

  return {
    healthy: true,
    text: `🟢 Backup QLDA bình thường\n\nBản gần nhất: ${status.snapshot} (${formatAge(status.age_seconds)}).\nĐã kiểm tra checksum và archive: đạt.`,
  };
}

async function sendTelegram(text) {
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const owner = (config?.commands?.ownerAllowFrom || []).find((value) => String(value).startsWith("telegram:"));
  const chatId = process.env.QL_TKDA_BRIEF_CHAT || (owner ? String(owner).replace(/^telegram:/, "") : "");
  if (!chatId) throw new Error("Không xác định được chat đích");
  const token = config?.channels?.telegram?.botToken;
  if (!token) throw new Error("Không tìm thấy channels.telegram.botToken");

  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    throw new Error(`Telegram lỗi: ${response.status} ${JSON.stringify(result).slice(0, 200)}`);
  }
}

const report = await checkBackup();
process.stdout.write(`${report.text}\n`);
if (dryRun) process.exit(report.healthy ? 0 : 1);
if (report.healthy && !always) process.exit(0);

try {
  await sendTelegram(report.text);
  process.stdout.write("Đã gửi cảnh báo Telegram.\n");
} catch (error) {
  process.stderr.write(`Không gửi được Telegram: ${error.message}\n`);
  process.exitCode = 1;
}
process.exitCode = report.healthy ? 0 : 1;
