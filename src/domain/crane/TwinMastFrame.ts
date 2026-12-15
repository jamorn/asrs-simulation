// src/domain/crane/TwinMastFrame.ts
import type { TwinMastDimensions } from "../../config/CraneSpecConfig";
import type { IUpdatable } from "../../core/interfaces/IUpdatable";
import { Vector3D } from "../../core/math/Vector3D";

export interface TwinMastFrameProps {
  readonly id: string;
  readonly dimensions: TwinMastDimensions;
  readonly travelAxisPositionMeters?: number;
  readonly hoistHeightMeters?: number;
  readonly payloadMassKg?: number;
  readonly cgOffsetRatio?: number;
}

export interface MastDeflectionMetrics {
  readonly tipDeflectionXMeters: number;
  readonly carriageDeflectionXMeters: number;
  readonly torsionalTwistRad: number;
}

export class TwinMastFrame implements IUpdatable {
  public readonly id: string;
  public readonly dimensions: TwinMastDimensions;

  private travelPositionMeters = 0;
  private hoistHeightMeters = 0;
  private payloadMassKg = 0;
  private cgOffsetRatio = 0;
  private deflectionMetrics: MastDeflectionMetrics = {
    tipDeflectionXMeters: 0,
    carriageDeflectionXMeters: 0,
    torsionalTwistRad: 0,
  };

  constructor(props: TwinMastFrameProps) {
    this.id = props.id;
    this.dimensions = props.dimensions;
    this.travelPositionMeters = props.travelAxisPositionMeters ?? 0;
    this.hoistHeightMeters = props.hoistHeightMeters ?? 0;
    this.payloadMassKg = props.payloadMassKg ?? 0;
    this.cgOffsetRatio = props.cgOffsetRatio ?? 0;
    this.recomputeDeflection();
  }

  public syncKinematics(params: {
    travelPositionMeters: number;
    hoistHeightMeters: number;
    payloadMassKg: number;
    cgOffsetRatio: number;
  }): void {
    this.travelPositionMeters = Math.max(0, params.travelPositionMeters);
    this.hoistHeightMeters = Math.max(
      0,
      Math.min(this.dimensions.mastHeightMeters, params.hoistHeightMeters),
    );
    this.payloadMassKg = Math.max(0, params.payloadMassKg);
    this.cgOffsetRatio = Math.max(0, params.cgOffsetRatio);
    this.recomputeDeflection();
  }

  public getBaseOrigin(): Vector3D {
    return new Vector3D(this.travelPositionMeters, 0, 0);
  }

  public getMastTopCenter(): Vector3D {
    return new Vector3D(
      this.travelPositionMeters + this.deflectionMetrics.tipDeflectionXMeters,
      this.dimensions.mastHeightMeters,
      0,
    );
  }

  public getDeflectionMetrics(): MastDeflectionMetrics {
    return this.deflectionMetrics;
  }

  public update(_deltaTimeSec: number): void {
    this.recomputeDeflection();
  }

  private recomputeDeflection(): void {
    const heightRatio =
      this.dimensions.mastHeightMeters > 0
        ? this.hoistHeightMeters / this.dimensions.mastHeightMeters
        : 0;
    const loadFactor = this.payloadMassKg / 3000;

    // Lightweight structural approximation for visual sway feedback
    const tipDeflectionXMeters =
      loadFactor * 0.012 * (0.35 + 0.65 * heightRatio);
    const carriageDeflectionXMeters =
      tipDeflectionXMeters * Math.pow(heightRatio, 1.5);
    const torsionalTwistRad =
      this.cgOffsetRatio * loadFactor * 0.008 * Math.max(0.15, heightRatio);

    this.deflectionMetrics = {
      tipDeflectionXMeters,
      carriageDeflectionXMeters,
      torsionalTwistRad,
    };
  }
}
