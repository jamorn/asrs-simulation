// src/core/interfaces/IMotionAxis.ts
import type { IUpdatable } from "./IUpdatable";

/**
 * สัญญาของแกนขับเคลื่อน 1 แกน (X travel / Y hoist / Z fork)
 * ยึดตาม implementation จริงของ BogieUnit / HoistCarriage / DualForkAssembly
 */
export interface IMotionAxis extends IUpdatable {
  readonly id: string;
  getPosition(): number;
  getVelocity(): number;
  getTargetPosition(): number;
  isMoving(): boolean;
  isAtTarget(): boolean;

  setTargetPosition(positionMeters: number, accelScale?: number): void;
  stop(): void;
}
