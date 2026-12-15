// src/domain/crane/DualForkAssembly.ts
import type { AxisProfileConfig } from "../../config/AxisKinematicsConfig";
import type { RackSide } from "../../config/WarehouseLayoutConfig";
import type { IUpdatable } from "../../core/interfaces/IUpdatable";
import { TrapezoidalProfile } from "../../core/math/TrapezoidalProfile";
import type { ForkSlotId } from "./HoistCarriage";

export type ForkSideDirection = "CENTER" | RackSide;

export interface ForkArmSnapshot {
  readonly slotId: ForkSlotId;
  /** ตำแหน่ง Z ของแขนภายใน bay (−slotPitch/2 สำหรับ slot1, +slotPitch/2 สำหรับ slot2) */
  readonly travelZOffsetMeters: number;
  readonly extensionMeters: number;
  /** ทิศที่แขนยื่นอยู่ (CENTER = หดกลับ) */
  readonly direction: ForkSideDirection;
  /** ระยะยื่นแบบ signed ตามแกน X (LEFT −, RIGHT +) */
  readonly signedExtensionMeters: number;
  readonly moving: boolean;
  readonly extended: boolean;
}

/**
 * แขน fork เดี่ยว (1 ชุด) ผูกกับ slot (ตำแหน่ง Z ภายใน bay)
 * - ตำแหน่ง Z คงที่ตาม slot: slot1 = −slotPitch/2, slot2 = +slotPitch/2
 * - ยื่นออกตามแกน X ไปทางซ้าย (−X) หรือขวา (+X) ตาม direction
 *
 * แขนทั้งสองวางคู่กันตามแนว Z และยื่นไปฝั่งเดียวกันเพื่อรับ 2 พาเลทจาก bay เดียวกัน
 */
class ForkArm implements IUpdatable {
  private readonly axisConfig: AxisProfileConfig;
  private readonly maxReachMeters: number;
  private readonly profile = new TrapezoidalProfile();

  public readonly slotId: ForkSlotId;
  public readonly travelZOffsetMeters: number;

  private direction: ForkSideDirection = "CENTER";
  private extensionMeters = 0;
  private velocityMetersPerSec = 0;
  private targetExtensionMeters = 0;
  private moving = false;
  private elapsedInSegmentSec = 0;
  /** ระยะยื่น ณ จุดเริ่ม segment (ใช้คำนวณ extension ระหว่างวิ่งทั้ง extend และ retract) */
  private segmentStartMeters = 0;
  /** ทิศของ segment นี้ (+1 = ยื่นออก, −1 = หดเข้า) */
  private segmentDirectionSign = 1;

  constructor(params: {
    slotId: ForkSlotId;
    travelZOffsetMeters: number;
    axisConfig: AxisProfileConfig;
    maxReachMeters: number;
  }) {
    this.slotId = params.slotId;
    this.travelZOffsetMeters = params.travelZOffsetMeters;
    this.axisConfig = params.axisConfig;
    this.maxReachMeters = Math.min(
      params.maxReachMeters,
      params.axisConfig.maxPositionMeters,
    );
  }

  public getDirection(): ForkSideDirection {
    return this.direction;
  }

  public getExtensionMeters(): number {
    return this.extensionMeters;
  }

  public getVelocity(): number {
    return this.velocityMetersPerSec;
  }

  public getSignedExtensionMeters(): number {
    if (this.direction === "CENTER") {
      return 0;
    }
    const sideSign = this.direction === "RIGHT" ? 1 : -1;
    return this.extensionMeters * sideSign;
  }

  public isMoving(): boolean {
    return this.moving;
  }

  public isExtended(): boolean {
    return this.extensionMeters > this.axisConfig.positionToleranceMeters;
  }

  public extendTowards(
    side: RackSide,
    targetMeters: number,
    accelScale = 1,
  ): void {
    this.direction = side;
    this.setTarget(targetMeters, accelScale);
  }

  public retract(accelScale = 1): void {
    this.setTarget(0, accelScale);
  }

  public stop(): void {
    this.targetExtensionMeters = this.extensionMeters;
    this.velocityMetersPerSec = 0;
    this.moving = false;
    this.elapsedInSegmentSec = 0;
  }

  public update(deltaTimeSec: number): void {
    if (!this.moving || deltaTimeSec <= 0) {
      return;
    }
    this.elapsedInSegmentSec += deltaTimeSec;
    const sample = this.profile.sample(this.elapsedInSegmentSec);
    // วิ่งจาก segmentStartMeters ไปตามทิศของ segment (extend = +, retract = −)
    // IMPORTANT: ห้ามใช้ (target − totalDistance) เป็น base เพราะจะได้ค่าติดลบ
    // แล้วถูก clampExtension ตัดเป็น 0 → งาหดกลับ "กระโดด" ทันทีใน tick เดียว (warp)
    this.extensionMeters = this.clampExtension(
      this.segmentStartMeters +
        this.segmentDirectionSign * sample.positionMeters,
    );
    this.velocityMetersPerSec = sample.velocityMetersPerSec;

    if (
      sample.completed ||
      Math.abs(this.targetExtensionMeters - this.extensionMeters) <=
        this.axisConfig.positionToleranceMeters
    ) {
      this.extensionMeters = this.targetExtensionMeters;
      this.velocityMetersPerSec = 0;
      this.moving = false;
      if (this.extensionMeters <= this.axisConfig.positionToleranceMeters) {
        this.extensionMeters = 0;
        this.direction = "CENTER";
      }
    }
  }

  private setTarget(targetMeters: number, accelScale: number): void {
    const clamped = this.clampExtension(targetMeters);
    this.targetExtensionMeters = clamped;
    this.elapsedInSegmentSec = 0;

    const delta = clamped - this.extensionMeters;
    if (Math.abs(delta) <= this.axisConfig.positionToleranceMeters) {
      this.extensionMeters = clamped;
      this.velocityMetersPerSec = 0;
      this.moving = false;
      if (this.extensionMeters <= this.axisConfig.positionToleranceMeters) {
        this.extensionMeters = 0;
        this.direction = "CENTER";
      }
      return;
    }

    // จำจุดเริ่ม segment + ทิศ (ใช้ทั้ง extend และ retract)
    this.segmentStartMeters = this.extensionMeters;
    this.segmentDirectionSign = delta >= 0 ? 1 : -1;

    const safeScale = Math.max(0.1, accelScale);
    this.profile.plan({
      distanceMeters: Math.abs(delta),
      maxSpeed: this.axisConfig.maxSpeedMetersPerSec,
      accel: this.axisConfig.accelMetersPerSec2 * safeScale,
      decel: this.axisConfig.decelMetersPerSec2 * safeScale,
    });
    this.moving = true;
  }

  private clampExtension(extension: number): number {
    const upper = Math.min(
      this.maxReachMeters,
      this.axisConfig.maxPositionMeters,
    );
    return Math.min(
      upper,
      Math.max(this.axisConfig.minPositionMeters, extension),
    );
  }
}

export interface DualForkAssemblyProps {
  readonly id: string;
  readonly axisConfig: AxisProfileConfig;
  readonly maxReachMeters: number;
  /** ระยะระหว่าง 2 arm ตามแนว Z (ปกติ = slotPitch ของ bay) */
  readonly slotPitchMeters?: number;
  readonly initialExtensionMeters?: number;
}

/**
 * ชุด fork คู่: 2 arm ผูกกับ slot 1 / slot 2 วางคู่กันตามแนว Z
 *
 * - แขนทั้งสองอยู่ที่ Z ต่างกัน (slot1 = −pitch/2, slot2 = +pitch/2)
 * - ยื่นได้ทั้งสองฝั่ง (LEFT/RIGHT) ตามงานที่รับ
 * - รับ 2 พาเลทพร้อมกันฝั่งเดียวกันได้ด้วย extendBoth(side)
 */
export class DualForkAssembly implements IUpdatable {
  public readonly id: string;
  public readonly maxReachMeters: number;
  public readonly slotPitchMeters: number;
  private readonly armSlot1: ForkArm;
  private readonly armSlot2: ForkArm;

  constructor(props: DualForkAssemblyProps) {
    this.id = props.id;
    this.maxReachMeters = Math.min(
      props.maxReachMeters,
      props.axisConfig.maxPositionMeters,
    );
    this.slotPitchMeters = props.slotPitchMeters ?? 0.82;
    const halfPitch = this.slotPitchMeters / 2;

    this.armSlot1 = new ForkArm({
      slotId: 1,
      travelZOffsetMeters: -halfPitch,
      axisConfig: props.axisConfig,
      maxReachMeters: this.maxReachMeters,
    });
    this.armSlot2 = new ForkArm({
      slotId: 2,
      travelZOffsetMeters: halfPitch,
      axisConfig: props.axisConfig,
      maxReachMeters: this.maxReachMeters,
    });

    const initial = props.initialExtensionMeters ?? 0;
    if (initial > 0) {
      this.armSlot1.extendTowards("LEFT", initial);
      this.armSlot2.extendTowards("LEFT", initial);
      this.armSlot1.update(0.001);
      this.armSlot2.update(0.001);
    }
  }

  private armForSlot(slot: ForkSlotId): ForkArm {
    return slot === 1 ? this.armSlot1 : this.armSlot2;
  }

  public getArmBySlot(slot: ForkSlotId): ForkArmSnapshot {
    const arm = this.armForSlot(slot);
    return {
      slotId: arm.slotId,
      travelZOffsetMeters: arm.travelZOffsetMeters,
      extensionMeters: arm.getExtensionMeters(),
      direction: arm.getDirection(),
      signedExtensionMeters: arm.getSignedExtensionMeters(),
      moving: arm.isMoving(),
      extended: arm.isExtended(),
    };
  }

  public getDirectionForSlot(slot: ForkSlotId): ForkSideDirection {
    return this.armForSlot(slot).getDirection();
  }

  /** ยื่นทั้ง 2 arm ไปทางฝั่งเดียวกันพร้อมกัน (รับ 2 พาเลทจาก bay เดียวกัน) */
  public extendBoth(
    side: RackSide,
    targetMeters: number,
    accelScale = 1,
  ): void {
    this.armSlot1.extendTowards(side, targetMeters, accelScale);
    this.armSlot2.extendTowards(side, targetMeters, accelScale);
  }

  /** ยื่น arm เดียวตาม slot (รับพาเลทเดี่ยว) */
  public extendSlot(
    slot: ForkSlotId,
    side: RackSide,
    targetMeters: number,
    accelScale = 1,
  ): void {
    this.armForSlot(slot).extendTowards(side, targetMeters, accelScale);
  }

  /** หดทั้ง 2 arm */
  public retractAll(accelScale = 1): void {
    this.armSlot1.retract(accelScale);
    this.armSlot2.retract(accelScale);
  }

  /** หด arm เดียว */
  public retractSlot(slot: ForkSlotId, accelScale = 1): void {
    this.armForSlot(slot).retract(accelScale);
  }

  public stop(): void {
    this.armSlot1.stop();
    this.armSlot2.stop();
  }

  public isMoving(): boolean {
    return this.armSlot1.isMoving() || this.armSlot2.isMoving();
  }

  public isAnyExtended(): boolean {
    return this.armSlot1.isExtended() || this.armSlot2.isExtended();
  }

  public update(deltaTimeSec: number): void {
    this.armSlot1.update(deltaTimeSec);
    this.armSlot2.update(deltaTimeSec);
  }
}
