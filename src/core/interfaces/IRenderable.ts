// src/core/interfaces/IRenderable.ts
/**
 * สัญญาของวัตถุที่วาด/อัปเดตภาพได้
 * ยึดตาม implementation จริง: StackerCrane, AsrsSceneRenderer, TelemetryHudOverlay
 * ใช้ render() สำหรับวาดหนึ่งเฟรม และ dispose() สำหรับคืนทรัพยากร
 */
export interface IRenderable {
  render(): void;
  dispose(): void;
}
