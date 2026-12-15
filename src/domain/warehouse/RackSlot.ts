// src/domain/warehouse/RackSlot.ts
import type { PalletUnit } from "./PalletUnit";
import type { StorageLocation } from "./StorageLocation";

export type RackSlotStatus =
  | "EMPTY"
  | "OCCUPIED"
  | "RESERVED_IN"
  | "RESERVED_OUT";

export class RackSlot {
  public readonly location: StorageLocation;
  private status: RackSlotStatus;
  private pallet: PalletUnit | null;
  private reservedTaskId: string | null;

  constructor(
    location: StorageLocation,
    initialPallet: PalletUnit | null = null,
  ) {
    this.location = location;
    this.pallet = initialPallet;
    this.status = initialPallet ? "OCCUPIED" : "EMPTY";
    this.reservedTaskId = null;
  }

  public getStatus(): RackSlotStatus {
    return this.status;
  }

  public getPallet(): PalletUnit | null {
    return this.pallet;
  }

  public getReservedTaskId(): string | null {
    return this.reservedTaskId;
  }

  public isAvailableForInbound(): boolean {
    return (
      this.status === "EMPTY" &&
      this.pallet === null &&
      this.reservedTaskId === null
    );
  }

  public isAvailableForOutbound(): boolean {
    return (
      this.status === "OCCUPIED" &&
      this.pallet !== null &&
      this.reservedTaskId === null
    );
  }

  public reserveInbound(taskId: string): void {
    if (!this.isAvailableForInbound()) {
      throw new Error(
        `RackSlot ${this.location.addressCode} is not available for inbound reservation (status: ${this.status})`,
      );
    }
    this.status = "RESERVED_IN";
    this.reservedTaskId = taskId;
  }

  public reserveOutbound(taskId: string): void {
    if (!this.isAvailableForOutbound()) {
      throw new Error(
        `RackSlot ${this.location.addressCode} is not available for outbound reservation (status: ${this.status})`,
      );
    }
    this.status = "RESERVED_OUT";
    this.reservedTaskId = taskId;
  }

  public releaseReservation(taskId?: string): void {
    if (taskId && this.reservedTaskId && this.reservedTaskId !== taskId) {
      throw new Error(
        `RackSlot ${this.location.addressCode} is reserved by "${this.reservedTaskId}", cannot release with "${taskId}"`,
      );
    }
    this.reservedTaskId = null;
    this.status = this.pallet ? "OCCUPIED" : "EMPTY";
  }

  public placePallet(pallet: PalletUnit, taskId?: string): void {
    if (this.pallet !== null) {
      throw new Error(
        `RackSlot ${this.location.addressCode} already holds pallet "${this.pallet.id}"`,
      );
    }
    if (taskId && this.reservedTaskId && this.reservedTaskId !== taskId) {
      throw new Error(
        `RackSlot ${this.location.addressCode} is reserved by "${this.reservedTaskId}", cannot place with "${taskId}"`,
      );
    }
    this.pallet = pallet;
    this.reservedTaskId = null;
    this.status = "OCCUPIED";
  }

  public removePallet(taskId?: string): PalletUnit {
    if (this.pallet === null) {
      throw new Error(`RackSlot ${this.location.addressCode} is empty`);
    }
    if (taskId && this.reservedTaskId && this.reservedTaskId !== taskId) {
      throw new Error(
        `RackSlot ${this.location.addressCode} is reserved by "${this.reservedTaskId}", cannot remove with "${taskId}"`,
      );
    }
    const removed = this.pallet;
    this.pallet = null;
    this.reservedTaskId = null;
    this.status = "EMPTY";
    return removed;
  }
}
