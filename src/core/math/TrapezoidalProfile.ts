// src/core/math/TrapezoidalProfile.ts
export interface MotionProfilePlan {
  readonly distanceMeters: number;
  readonly maxSpeed: number;
  readonly accel: number;
  readonly decel: number;
}

export interface MotionProfileSample {
  /** ระยะที่เคลื่อนที่ไปแล้วนับจากจุดเริ่ม segment */
  readonly positionMeters: number;
  readonly velocityMetersPerSec: number;
  readonly completed: boolean;
}

/**
 * Trapezoidal (accel–cruise–decel) motion profile แบบ precompute segment
 * 1 อินสแตนซ์ใช้ซ้ำได้: เรียก plan() หนึ่งครั้งต่อ segment แล้ว sample(t) ทุกเฟรม
 */
export class TrapezoidalProfile {
  private totalDistance = 0;
  private maxSpeed = 0;
  private accel = 0;
  private decel = 0;

  private accelPhaseSec = 0;
  private cruisePhaseSec = 0;
  private decelPhaseSec = 0;
  private totalDurationSec = 0;
  private peakSpeed = 0;

  public plan(plan: MotionProfilePlan): void {
    const distance = Math.abs(plan.distanceMeters);
    const maxSpeed = Math.max(0, plan.maxSpeed);
    const accel = Math.max(0.0001, plan.accel);
    const decel = Math.max(0.0001, plan.decel);

    this.totalDistance = distance;
    this.accel = accel;
    this.decel = decel;

    if (distance <= 1e-9 || maxSpeed <= 0) {
      this.maxSpeed = maxSpeed;
      this.peakSpeed = 0;
      this.accelPhaseSec = 0;
      this.cruisePhaseSec = 0;
      this.decelPhaseSec = 0;
      this.totalDurationSec = 0;
      return;
    }

    // ระยะที่ต้องใช้ในการเร่งให้ถึง maxSpeed และหน่วงจาก maxSpeed ลงเป็น 0
    const accelDist = (maxSpeed * maxSpeed) / (2 * accel);
    const decelDist = (maxSpeed * maxSpeed) / (2 * decel);

    if (accelDist + decelDist <= distance) {
      // มีช่วง cruise (trapezoid เต็มรูป)
      this.maxSpeed = maxSpeed;
      this.peakSpeed = maxSpeed;
      this.accelPhaseSec = maxSpeed / accel;
      this.decelPhaseSec = maxSpeed / decel;
      const cruiseDist = distance - accelDist - decelDist;
      this.cruisePhaseSec = cruiseDist / maxSpeed;
    } else {
      // ระยะสั้นเกินไป: เป็นสามเหลี่ยม (ไม่ถึง maxSpeed)
      const peak = Math.sqrt((2 * distance * accel * decel) / (accel + decel));
      this.maxSpeed = maxSpeed;
      this.peakSpeed = peak;
      this.accelPhaseSec = peak / accel;
      this.decelPhaseSec = peak / decel;
      this.cruisePhaseSec = 0;
    }

    this.totalDurationSec =
      this.accelPhaseSec + this.cruisePhaseSec + this.decelPhaseSec;
  }

  public sample(elapsedSec: number): MotionProfileSample {
    const t = Math.max(0, elapsedSec);
    const maxSpeed = this.maxSpeed;
    const accel = this.accel;
    const decel = this.decel;

    if (this.totalDistance <= 1e-9 || this.totalDurationSec <= 0) {
      return { positionMeters: 0, velocityMetersPerSec: 0, completed: true };
    }

    if (t >= this.totalDurationSec) {
      return {
        positionMeters: this.totalDistance,
        velocityMetersPerSec: 0,
        completed: true,
      };
    }

    const accelDist = 0.5 * accel * this.accelPhaseSec * this.accelPhaseSec;
    const cruiseDist = this.peakSpeed * this.cruisePhaseSec;
    //const decelDist = this.totalDistance - accelDist - cruiseDist;

    // Phase 1: accel
    if (t <= this.accelPhaseSec) {
      const v = accel * t;
      return {
        positionMeters: 0.5 * accel * t * t,
        velocityMetersPerSec: Math.min(v, maxSpeed),
        completed: false,
      };
    }

    // Phase 2: cruise
    const cruiseEnd = this.accelPhaseSec + this.cruisePhaseSec;
    if (t <= cruiseEnd) {
      const dt = t - this.accelPhaseSec;
      return {
        positionMeters: accelDist + this.peakSpeed * dt,
        velocityMetersPerSec: this.peakSpeed,
        completed: false,
      };
    }

    // Phase 3: decel
    const dt = t - cruiseEnd;
    const v = this.peakSpeed - decel * dt;
    return {
      positionMeters:
        accelDist + cruiseDist + this.peakSpeed * dt - 0.5 * decel * dt * dt,
      velocityMetersPerSec: Math.max(0, v),
      completed: false,
    };
  }

  public getTotalDistance(): number {
    return this.totalDistance;
  }

  public getTotalDurationSec(): number {
    return this.totalDurationSec;
  }
}
