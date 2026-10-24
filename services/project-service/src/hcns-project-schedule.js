"use strict";
const DAY_MS = 24 * 60 * 60 * 1000;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

function nextVietnamMidnight(now = Date.now()) {
  return (Math.floor((now + VIETNAM_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - VIETNAM_OFFSET_MS;
}

function scheduleDailyHcnsSync(run) {
  const now = Date.now();
  const next = nextVietnamMidnight(now);
  console.log("hcns-auto-project-sync next-run", new Date(next).toISOString(), "(00:00 Asia/Ho_Chi_Minh)");
  return setTimeout(() => {
    scheduleDailyHcnsSync(run);
    run();
  }, next - now);
}

module.exports = { nextVietnamMidnight, scheduleDailyHcnsSync };
