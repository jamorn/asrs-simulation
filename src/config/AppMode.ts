// src/config/AppMode.ts

/**
 * โหมดการแสดงผลของแอป
 * - development: แสดง telemetry panel + ข้อมูล diagnost/home/i ช่วย dev
 * - production : แสดงแค่ปุ่มสลับ dark/light (มุมซ้ายบน) เท่านั้น
 */
export type AppMode = "development" | "production";

export type AppTheme = "dark" | "light";

/** อ่านโหมดจาก URL (?mode=prod|production|dev|development) หรือ env แล้ว default = development */
export function resolveAppMode(): AppMode {
  const fromQuery =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("mode")
      : null;
  const raw = (fromQuery ?? import.meta.env.VITE_APP_MODE ?? "").toLowerCase();
  if (raw === "prod" || raw === "production") {
    return "production";
  }
  return "development";
}
