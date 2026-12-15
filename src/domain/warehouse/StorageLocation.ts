// src/domain/warehouse/StorageLocation.ts
import type { RackSide } from "../../config/WarehouseLayoutConfig";

export interface StorageLocationProps {
  readonly side: RackSide;
  readonly bay: number;
  readonly level: number;
  /** ตำแหน่งพาเลทภายใน bay (1..palletsPerBay) เรียงตามแนวลึก Z */
  readonly slotIndex: number;
}

export class StorageLocation {
  public readonly side: RackSide;
  public readonly bay: number;
  public readonly level: number;
  public readonly slotIndex: number;
  public readonly addressCode: string;
  constructor(props: StorageLocationProps) {
    if (props.bay < 1) {
      throw new Error(`StorageLocation bay must be >= 1, got ${props.bay}`);
    }
    if (props.level < 1) {
      throw new Error(`StorageLocation level must be >= 1, got ${props.level}`);
    }
    if (!Number.isInteger(props.slotIndex) || props.slotIndex < 1) {
      throw new Error(
        `StorageLocation slotIndex must be an integer >= 1, got ${props.slotIndex}`,
      );
    }

    this.side = props.side;
    this.bay = props.bay;
    this.level = props.level;
    this.slotIndex = props.slotIndex;
    const sideCode = props.side === "LEFT" ? "L" : "R";
    const bayStr = String(props.bay).padStart(2, "0");
    const levelStr = String(props.level).padStart(2, "0");
    this.addressCode = `${sideCode}-B${bayStr}-L${levelStr}-S${props.slotIndex}`;
  }

  public equals(other: StorageLocation): boolean {
    return this.addressCode === other.addressCode;
  }
}
