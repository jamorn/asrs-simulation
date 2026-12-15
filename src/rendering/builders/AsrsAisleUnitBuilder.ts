// src/rendering/builders/AsrsAisleUnitBuilder.ts
import * as THREE from "three";
import type { RackDimensionsConfig } from "../../config/WarehouseLayoutConfig";
import { CenterCraneTrackBuilder } from "./CenterCraneTrackBuilder";
import { RackBankBuilder } from "./RackBankBuilder";

/**
 * พอร์ตตรงจาก ref-code/rack.html — คลาส ASRSAisleUnit
 * ประกอบ 1 เลน AS/RS: Rack ซ้าย (mirror) + รางวิ่งกลาง + Rack ขวา
 */
export interface AsrsAisleUnitOptions {
  readonly rack: RackDimensionsConfig;
}

export class AsrsAisleUnitBuilder {
  public readonly group: THREE.Group;
  private readonly rightRack: RackBankBuilder;
  private readonly leftRack: RackBankBuilder;

  constructor(options: AsrsAisleUnitOptions) {
    this.group = new THREE.Group();
    const halfAisle = options.rack.aisleWidthMeters / 2;

    this.rightRack = new RackBankBuilder({
      rack: options.rack,
      mirrorX: 1,
    });
    this.rightRack.group.position.x = halfAisle;
    this.group.add(this.rightRack.group);

    this.leftRack = new RackBankBuilder({
      rack: options.rack,
      mirrorX: -1,
    });
    this.leftRack.group.position.x = -halfAisle;
    this.group.add(this.leftRack.group);

    const totalLength = this.rightRack.getTotalLength();
    const totalHeight = this.rightRack.getTotalHeight();

    const centerTrack = new CenterCraneTrackBuilder({
      length: totalLength + 3.0,
      height: totalHeight,
      aisleWidth: options.rack.aisleWidthMeters,
    });
    this.group.add(centerTrack.group);
  }

  public getTotalLength(): number {
    return this.rightRack.getTotalLength();
  }

  public getTotalHeight(): number {
    return this.rightRack.getTotalHeight();
  }

  public getTotalWidth(): number {
    return this.leftRack.group.scale.x === -1 ? 0 : 0;
  }

  /** แสดง/ซ่อนเฉพาะโครงสร้างrack (เสา/คาน) — L-rail ยังแสดงเสมอ */
  public setStructureVisible(visible: boolean): void {
    this.rightRack.setStructureVisible(visible);
    this.leftRack.setStructureVisible(visible);
  }

  public dispose(): void {
    this.rightRack.dispose();
    this.leftRack.dispose();
  }
}
