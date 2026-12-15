// src/domain/warehouse/WarehouseGrid.ts
import {
  resolveBayWidthMeters,
  resolveRackDepthMeters,
  type RackSide,
  type WarehouseLayoutConfig,
} from "../../config/WarehouseLayoutConfig";
import type { PalletUnit } from "./PalletUnit";
import { RackSlot, type RackSlotStatus } from "./RackSlot";
import { StorageLocation } from "./StorageLocation";

/**
 * พิกัดโลกของช่องเก็บ (สอดคล้องกับ ref-code/rack.html)
 *   travelZMeters = ตำแหน่งตามทางเดินเครน (แกน Z)
 *   hoistYMeters  = ความสูง (แกน Y)
 *   forkXMeters   = ระยะยื่นไปหา rack ฝั่งนั้น (แกน X; LEFT ลบ / RIGHT บวก)
 */
export interface SlotWorldCoordinates {
  readonly travelZMeters: number;
  readonly hoistYMeters: number;
  readonly forkXMeters: number;
}

/**
 * ตารางช่องเก็บสินค้าตามโมเดล ref-code/rack.html
 * แกนพิกัด (Three.js):
 *   X = ความลึกเข้าไปใน rack (LEFT = −, RIGHT = +)  -> fork
 *   Y = ความสูง (level)                              -> hoist
 *   Z = แนวทางเดินของเครน (bay)                      -> travel
 */
export class WarehouseGrid {
  private readonly layout: WarehouseLayoutConfig;
  private readonly slots = new Map<string, RackSlot>();
  private readonly bayWidthMeters: number;
  private readonly rackDepthMeters: number;

  constructor(layout: WarehouseLayoutConfig) {
    this.layout = layout;
    this.bayWidthMeters = resolveBayWidthMeters(layout.rack);
    this.rackDepthMeters = resolveRackDepthMeters(layout.rack);
    this.initializeSlots();
  }

  private initializeSlots(): void {
    const { levels, bays, palletsPerBay } = this.layout.rack;
    const sides: readonly RackSide[] = ["LEFT", "RIGHT"];

    for (const side of sides) {
      for (let bay = 1; bay <= bays; bay++) {
        for (let level = 1; level <= levels; level++) {
          for (let slotIndex = 1; slotIndex <= palletsPerBay; slotIndex++) {
            const loc = new StorageLocation({ side, bay, level, slotIndex });
            this.slots.set(loc.addressCode, new RackSlot(loc));
          }
        }
      }
    }
  }

  public getSlot(location: StorageLocation): RackSlot {
    const slot = this.slots.get(location.addressCode);
    if (!slot) {
      throw new Error(
        `StorageLocation ${location.addressCode} does not exist in WarehouseGrid`,
      );
    }
    return slot;
  }

  public getAllSlots(): RackSlot[] {
    return Array.from(this.slots.values());
  }

  public getTotalSlotCount(): number {
    return this.slots.size;
  }

  public getOccupancyRate(): number {
    if (this.slots.size === 0) {
      return 0;
    }
    let occupied = 0;
    for (const slot of this.slots.values()) {
      if (slot.getPallet() !== null) {
        occupied += 1;
      }
    }
    return occupied / this.slots.size;
  }

  public findSlotsByStatus(status: RackSlotStatus): RackSlot[] {
    return this.getAllSlots().filter((slot) => slot.getStatus() === status);
  }

  public findFirstAvailableInboundSlot(
    preferredSide?: RackSide,
  ): RackSlot | null {
    for (const slot of this.slots.values()) {
      if (preferredSide && slot.location.side !== preferredSide) {
        continue;
      }
      if (slot.isAvailableForInbound()) {
        return slot;
      }
    }
    return null;
  }

  // ---- Pallet accessors ที่ชั้น simulation / rendering เรียกใช้ ----

  public getPalletAt(location: StorageLocation): PalletUnit | null {
    return this.getSlot(location).getPallet();
  }

  public placePallet(location: StorageLocation, pallet: PalletUnit): void {
    this.getSlot(location).placePallet(pallet);
  }

  public removePallet(location: StorageLocation): PalletUnit {
    return this.getSlot(location).removePallet();
  }

  public seedPallet(location: StorageLocation, pallet: PalletUnit): void {
    this.getSlot(location).placePallet(pallet);
  }

  // ---- Coordinate resolution (อิงเรขาคณิตตาม rack.html) ----

  public getSlotWorldCoordinates(
    location: StorageLocation,
  ): SlotWorldCoordinates {
    const { rack } = this.layout;
    const totalLength = this.bayWidthMeters * rack.bays;
    const startZ = -totalLength / 2;

    // rack.html: zCenter = startZ + (bay-1)*bayWidth + bayWidth/2
    const bayCenterZ =
      startZ +
      (location.bay - 1) * this.bayWidthMeters +
      this.bayWidthMeters / 2;

    // แยกพาเลทภายใน bay ตาม Z (palletsPerBay ช่องต่อ bay)
    const lateralZ = this.getSlotLateralOffsetZMeters(location);
    const travelZMeters = bayCenterZ + lateralZ;

    // ความสูงของชั้นตามแนว Y
    const hoistYMeters =
      rack.baseLevelHeightMeters +
      (location.level - 1) * rack.levelHeightMeters;

    // ระยะยื่นตาม X ไปยังกึ่งกลาง rack ฝั่งนั้น (halfAisle + rackDepth/2)
    const sideSign = location.side === "RIGHT" ? 1 : -1;
    const forkXMeters =
      sideSign * (rack.aisleWidthMeters / 2 + this.rackDepthMeters / 2);

    return { travelZMeters, hoistYMeters, forkXMeters };
  }

  /** ระยะเยื้องภายใน bay ตามแนว Z สำหรับแต่ละ slotIndex (rack.html slotCenterZ) */
  public getSlotLateralOffsetZMeters(location: StorageLocation): number {
    const { palletsPerBay } = this.layout.rack;
    const spanZ = this.bayWidthMeters - 0.16;
    const slotPitchZ = spanZ / palletsPerBay;
    return -spanZ / 2 + (location.slotIndex - 0.5) * slotPitchZ;
  }

  /** ระยะระหว่าง 2 slot ภายใน bay ตามแนว Z */
  public getSlotPitchZMeters(): number {
    const { palletsPerBay } = this.layout.rack;
    const spanZ = this.bayWidthMeters - 0.16;
    return spanZ / palletsPerBay;
  }

  public getBayWidthMeters(): number {
    return this.bayWidthMeters;
  }

  public getRackDepthMeters(): number {
    return this.rackDepthMeters;
  }

  public getLayoutConfig(): WarehouseLayoutConfig {
    return this.layout;
  }
}
