// src/domain/crane/HoistCarriage.ts
import type { AxisProfileConfig } from "../../config/AxisKinematicsConfig";
import type { PayloadSpec } from "../../config/CraneSpecConfig";
import type { IMotionAxis } from "../../core/interfaces/IMotionAxis";
import type { IUpdatable } from "../../core/interfaces/IUpdatable";
import { TrapezoidalProfile } from "../../core/math/TrapezoidalProfile";
import type { PalletUnit } from "../warehouse/PalletUnit";

export type ForkSlotId = 1 | 2;

export interface HoistCarriageProps {
  readonly id: string;
  readonly axisConfig: AxisProfileConfig;
  readonly payloadSpec: PayloadSpec;
  readonly initialHeightMeters?: number;
}

export interface LoadBalanceSummary {
  readonly palletCount: number;
  readonly totalPayloadKg: number;
  readonly netCgOffsetRatio: number;
  readonly isBalanced: boolean;
  readonly isWithinMaxWeight: boolean;
}

export class HoistCarriage implements IMotionAxis, IUpdatable {
  public readonly id: string;
  private readonly axisConfig: AxisProfileConfig;
  private readonly payloadSpec: PayloadSpec;
  private readonly profile = new TrapezoidalProfile();

  private readonly slotPallets = new Map<ForkSlotId, PalletUnit | null>([
    [1, null],
    [2, null],
  ]);

  private positionMeters: number;
  private velocityMetersPerSec = 0;
  private targetPositionMeters: number;
  private isMovingFlag = false;
  private elapsedInSegmentSec = 0;
  /** ตำแหน่ง ณ จุดเริ่ม segment (ใช้คำนวณตำแหน่งระหว่างวิ่ง) */
  private segmentStartMeters = 0;
  /** ทิศของ segment (+1/−1) */
  private segmentDirectionSign = 1;

  constructor(props: HoistCarriageProps) {
    this.id = props.id;
    this.axisConfig = props.axisConfig;
    this.payloadSpec = props.payloadSpec;
    const startHeight = this.clampHeight(
      props.initialHeightMeters ?? props.axisConfig.minPositionMeters,
    );
    this.positionMeters = startHeight;
    this.targetPositionMeters = startHeight;
  }

  public getPosition(): number {
    return this.positionMeters;
  }

  public getVelocity(): number {
    return this.velocityMetersPerSec;
  }

  public getTargetPosition(): number {
    return this.targetPositionMeters;
  }

  public isMoving(): boolean {
    return this.isMovingFlag;
  }

  public isAtTarget(): boolean {
    return (
      Math.abs(this.targetPositionMeters - this.positionMeters) <=
      this.axisConfig.positionToleranceMeters
    );
  }

  public getPallet(slot: ForkSlotId): PalletUnit | null {
    return this.slotPallets.get(slot) ?? null;
  }

  public attachPallet(slot: ForkSlotId, pallet: PalletUnit): void {
    const current = this.getPallet(slot);
    if (current !== null) {
      throw new Error(
        `HoistCarriage "${this.id}" slot ${slot} already holds pallet "${current.id}"`,
      );
    }
    if (pallet.weightKg > this.payloadSpec.maxWeightPerPalletKg) {
      throw new Error(
        `Pallet "${pallet.id}" weight (${pallet.weightKg} kg) exceeds per-pallet limit (${this.payloadSpec.maxWeightPerPalletKg} kg)`,
      );
    }

    const nextTotalKg = this.getTotalPayloadKg() + pallet.weightKg;
    if (nextTotalKg > this.payloadSpec.maxTotalPayloadKg) {
      throw new Error(
        `Combined payload (${nextTotalKg} kg) exceeds carriage limit (${this.payloadSpec.maxTotalPayloadKg} kg)`,
      );
    }

    this.slotPallets.set(slot, pallet);
  }

  public detachPallet(slot: ForkSlotId): PalletUnit {
    const current = this.getPallet(slot);
    if (current === null) {
      throw new Error(`HoistCarriage "${this.id}" slot ${slot} is empty`);
    }
    this.slotPallets.set(slot, null);
    return current;
  }

  public getTotalPayloadKg(): number {
    let total = 0;
    for (const pallet of this.slotPallets.values()) {
      if (pallet) {
        total += pallet.weightKg;
      }
    }
    return total;
  }

  public getLoadBalanceSummary(): LoadBalanceSummary {
    const p1 = this.getPallet(1);
    const p2 = this.getPallet(2);
    const totalPayloadKg = this.getTotalPayloadKg();
    const palletCount = (p1 ? 1 : 0) + (p2 ? 1 : 0);

    let netCgOffsetRatio = 0;
    if (totalPayloadKg > 0) {
      const m1 = p1 ? p1.weightKg : 0;
      const m2 = p2 ? p2.weightKg : 0;
      // Slot 1 represents front/left offset (-0.5) and Slot 2 represents rear/right offset (+0.5)
      const slotMoment = (-0.5 * m1 + 0.5 * m2) / totalPayloadKg;
      const internalCgMoment =
        ((p1 ? p1.weightKg * p1.cgOffsetXRatio : 0) +
          (p2 ? p2.weightKg * p2.cgOffsetXRatio : 0)) /
        totalPayloadKg;
      netCgOffsetRatio = Math.abs(slotMoment + internalCgMoment);
    }

    const isWithinMaxWeight =
      totalPayloadKg <= this.payloadSpec.maxTotalPayloadKg;
    const isBalanced =
      netCgOffsetRatio <= this.payloadSpec.maxCenterOfGravityOffsetRatio;

    return {
      palletCount,
      totalPayloadKg,
      netCgOffsetRatio,
      isBalanced,
      isWithinMaxWeight,
    };
  }

  public setTargetPosition(targetMeters: number, accelScale = 1): void {
    const clampedTarget = this.clampHeight(targetMeters);
    this.targetPositionMeters = clampedTarget;
    this.elapsedInSegmentSec = 0;

    const delta = clampedTarget - this.positionMeters;
    if (Math.abs(delta) <= this.axisConfig.positionToleranceMeters) {
      this.positionMeters = clampedTarget;
      this.velocityMetersPerSec = 0;
      this.isMovingFlag = false;
      return;
    }

    const safeScale = Math.max(0.1, accelScale);
    this.profile.plan({
      distanceMeters: Math.abs(delta),
      maxSpeed: this.axisConfig.maxSpeedMetersPerSec,
      accel: this.axisConfig.accelMetersPerSec2 * safeScale,
      decel: this.axisConfig.decelMetersPerSec2 * safeScale,
    });
    this.segmentStartMeters = this.positionMeters;
    this.segmentDirectionSign = delta >= 0 ? 1 : -1;
    this.isMovingFlag = true;
  }

  public stop(): void {
    this.targetPositionMeters = this.positionMeters;
    this.velocityMetersPerSec = 0;
    this.isMovingFlag = false;
    this.elapsedInSegmentSec = 0;
  }

  public update(deltaTimeSec: number): void {
    if (!this.isMovingFlag || deltaTimeSec <= 0) {
      return;
    }

    this.elapsedInSegmentSec += deltaTimeSec;
    const sample = this.profile.sample(this.elapsedInSegmentSec);

    // วิ่งจาก segmentStartMeters ไปตามทิศของ segment (ไม่ใช่ target−totalDistance)
    this.positionMeters = this.clampHeight(
      this.segmentStartMeters +
        this.segmentDirectionSign * sample.positionMeters,
    );
    this.velocityMetersPerSec = sample.velocityMetersPerSec;

    if (sample.completed || this.isAtTarget()) {
      this.positionMeters = this.targetPositionMeters;
      this.velocityMetersPerSec = 0;
      this.isMovingFlag = false;
    }
  }

  private clampHeight(height: number): number {
    return Math.min(
      this.axisConfig.maxPositionMeters,
      Math.max(this.axisConfig.minPositionMeters, height),
    );
  }
}
