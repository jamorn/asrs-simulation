// src/domain/crane/BogieUnit.ts
import type { AxisProfileConfig } from "../../config/AxisKinematicsConfig";
import type { IMotionAxis } from "../../core/interfaces/IMotionAxis";
import type { IUpdatable } from "../../core/interfaces/IUpdatable";
import { TrapezoidalProfile } from "../../core/math/TrapezoidalProfile";

export interface BogieUnitProps {
  readonly id: string;
  readonly axisConfig: AxisProfileConfig;
  readonly wheelCount: number;
  readonly initialPositionMeters?: number;
}

export class BogieUnit implements IMotionAxis, IUpdatable {
  public readonly id: string;
  public readonly wheelCount: number;
  private readonly axisConfig: AxisProfileConfig;
  private readonly profile = new TrapezoidalProfile();

  private positionMeters: number;
  private velocityMetersPerSec = 0;
  private targetPositionMeters: number;
  private isMovingFlag = false;
  private elapsedInSegmentSec = 0;
  /** ตำแหน่ง ณ จุดเริ่ม segment (ใช้คำนวณตำแหน่งระหว่างวิ่ง) */
  private segmentStartMeters = 0;
  /** ทิศของ segment (+1/−1) */
  private segmentDirectionSign = 1;

  constructor(props: BogieUnitProps) {
    this.id = props.id;
    this.wheelCount = props.wheelCount;
    this.axisConfig = props.axisConfig;
    const startPos = this.clampPosition(
      props.initialPositionMeters ?? props.axisConfig.minPositionMeters,
    );
    this.positionMeters = startPos;
    this.targetPositionMeters = startPos;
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

  public setTargetPosition(targetMeters: number, accelScale = 1): void {
    const clampedTarget = this.clampPosition(targetMeters);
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

    // วิ่งจาก segmentStartMeters ไปตามทิศของ segment (ไม่ใช่ target−totalDistance
    // เพราะค่านั้นไม่ตรงกับจุดเริ่มจริง → ตำแหน่งกระโดด/clamped ผิด)
    this.positionMeters = this.clampPosition(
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

  private clampPosition(pos: number): number {
    return Math.min(
      this.axisConfig.maxPositionMeters,
      Math.max(this.axisConfig.minPositionMeters, pos),
    );
  }
}
