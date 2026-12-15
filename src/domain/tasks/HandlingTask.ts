// src/domain/tasks/HandlingTask.ts
import type { ForkSlotId } from "../crane/HoistCarriage";
import type { PalletUnit } from "../warehouse/PalletUnit";
import type { StorageLocation } from "../warehouse/StorageLocation";

export type HandlingTaskType = "INBOUND_STORE" | "OUTBOUND_RETRIEVE";

export type HandlingTaskStatus =
  | "PENDING"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export interface HandlingTaskProps {
  readonly taskId: string;
  readonly type: HandlingTaskType;
  readonly pallet: PalletUnit;
  readonly location: StorageLocation;
  readonly stationId: string;
  readonly forkSlot?: ForkSlotId;
  readonly priority?: number;
  /**
   * ตำแหน่งต้นทาง (pickup) สำหรับงาน transfer แบบ pick → place
   * ถ้ากำหนดค่านี้: crane จะไปรับพาเลทที่ `pickLocation` แล้วนำไปวางที่ `location` (place)
   * ถ้าไม่กำหนด: ใช้ flow เดิม (station-based store / retrieve)
   */
  readonly pickLocation?: StorageLocation;
}

export class HandlingTask {
  public readonly taskId: string;
  public readonly type: HandlingTaskType;
  public readonly pallet: PalletUnit;
  public readonly location: StorageLocation;
  public readonly stationId: string;
  public readonly forkSlot: ForkSlotId;
  public readonly priority: number;
  public readonly pickLocation: StorageLocation | null;

  private status: HandlingTaskStatus = "PENDING";
  private failureReason: string | null = null;

  constructor(props: HandlingTaskProps) {
    if (!props.taskId.trim()) {
      throw new Error("HandlingTask requires a non-empty taskId");
    }
    if (!props.stationId.trim()) {
      throw new Error("HandlingTask requires a non-empty stationId");
    }

    this.taskId = props.taskId;
    this.type = props.type;
    this.pallet = props.pallet;
    this.location = props.location;
    this.stationId = props.stationId;
    // arm slot ต้องตรงกับตำแหน่งพาเลทใน bay เสมอ: arm1 (z=−0.74) ↔ slotIndex 1,
    // arm2 (z=+0.74) ↔ slotIndex 2 — ไม่งั้นงาจะไปคนละช่องกับพาเลท (warp/วางผิดที่)
    if (props.location.slotIndex !== 1 && props.location.slotIndex !== 2) {
      throw new Error(
        `HandlingTask "${props.taskId}" requires location.slotIndex 1 or 2, got ${props.location.slotIndex}`,
      );
    }
    this.pickLocation = props.pickLocation ?? null;

    const isTransfer = this.pickLocation !== null;
    if (isTransfer) {
      const pickLoc = this.pickLocation as StorageLocation;
      if (pickLoc.slotIndex !== 1 && pickLoc.slotIndex !== 2) {
        throw new Error(
          `HandlingTask "${props.taskId}" pickLocation.slotIndex must be 1 or 2`,
        );
      }
      if (pickLoc.addressCode === this.location.addressCode) {
        throw new Error(
          `HandlingTask "${props.taskId}" pickLocation ต้องต่างจาก location (place)`,
        );
      }
      // transfer: ใช้ arm ตาม slot ของ "ต้นทาง" (pick) — controller ชดเชย travel ให้ทั้ง pick และ place
      this.forkSlot = pickLoc.slotIndex;
      if (
        props.forkSlot !== undefined &&
        props.forkSlot !== pickLoc.slotIndex
      ) {
        throw new Error(
          `HandlingTask "${props.taskId}" transfer forkSlot (${props.forkSlot}) must equal pickLocation.slotIndex (${pickLoc.slotIndex})`,
        );
      }
    } else {
      if (
        props.forkSlot !== undefined &&
        props.forkSlot !== props.location.slotIndex
      ) {
        throw new Error(
          `HandlingTask "${props.taskId}" forkSlot (${props.forkSlot}) must equal location.slotIndex (${props.location.slotIndex})`,
        );
      }
      this.forkSlot = props.location.slotIndex;
    }

    this.priority = props.priority ?? 1;
  }

  public getStatus(): HandlingTaskStatus {
    return this.status;
  }

  public getFailureReason(): string | null {
    return this.failureReason;
  }
  public markAssigned(): void {
    if (this.status !== "PENDING") {
      throw new Error(
        `Cannot assign HandlingTask "${this.taskId}" from status "${this.status}"`,
      );
    }
    this.status = "ASSIGNED";
  }

  public markInProgress(): void {
    if (this.status !== "ASSIGNED") {
      throw new Error(
        `Cannot start HandlingTask "${this.taskId}" from status "${this.status}"`,
      );
    }
    this.status = "IN_PROGRESS";
  }

  public markCompleted(): void {
    if (this.status !== "IN_PROGRESS") {
      throw new Error(
        `Cannot complete HandlingTask "${this.taskId}" from status "${this.status}"`,
      );
    }
    this.status = "COMPLETED";
  }

  public markFailed(reason: string): void {
    this.status = "FAILED";
    this.failureReason = reason;
  }

  public cancel(): void {
    if (this.status === "COMPLETED") {
      throw new Error(`Cannot cancel completed HandlingTask "${this.taskId}"`);
    }
    this.status = "CANCELLED";
  }
}
