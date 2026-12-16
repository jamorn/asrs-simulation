// src/config/AppMode.ts

/**
 * โหมดการแสดงผลของแอป
 * - development: แสดง telemetry panel เต็ม (ปุ่ม کنترل + view tools อยู่ใน panel)
 * - production : ซ่อน panel เหลือแถบลอยมุมซ้ายบน (theme / rack / follow / fit)
 */
export type AppMode = "development" | "production";

export type AppTheme = "dark" | "light";

/**
 * อ่านโหมดตามลำดับความสำคัญ:
 *   1) URL query  ?mode=prod|production|dev|development   (override ได้ทุกที่)
 *   2) env         VITE_APP_MODE (ตั้งใน Vercel dashboard หรือ .env ได้)
 *   3) default     ตาม build ของ Vite:
 *                   import.meta.env.PROD = true  (vite build / deploy) → production
 *                   import.meta.env.PROD = false (vite dev / localhost) → development
 *
 * ทำให้ deploy ขึ้น Vercel ได้ production อัตโนมัติ และ dev บนเครื่องได้ development
 */
export function resolveAppMode(): AppMode {
  const fromQuery =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("mode")
      : null;
  const raw = (fromQuery ?? import.meta.env.VITE_APP_MODE ?? "").toLowerCase();

  if (raw === "prod" || raw === "production") {
    return "production";
  }
  if (raw === "dev" || raw === "development") {
    return "development";
  }

  // ไม่ได้ระบุชัดเจน → ใช้ build flag ของ Vite (PROD = ตอน build/deploy)
  return import.meta.env.PROD ? "production" : "development";
}
