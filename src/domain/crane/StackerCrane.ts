// src/domain/crane/StackerCrane.ts
import type { AxisKinematicsConfig } from "../../config/AxisKinematicsConfig";
import type { CraneSpecConfig } from "../../config/CraneSpecConfig";
import type { IRenderable } from "../../core/interfaces/IRenderable";
import type { IUpdatable } from "../../core/interfaces/IUpdatable";
import { Vector3D } from "../../core/math/Vector3D";
import { BogieUnit } from "./BogieUnit";
import { DualForkAssembly } from "./DualForkAssembly";
import { HoistCarriage } from "./HoistCarriage";
import { TwinMastFrame } from "./TwinMastFrame";

export interface StackerCraneProps {
  readonly spec: CraneSpecConfig;
  readonly kinematics: AxisKinematicsConfig;
  readonly initialTravelMeters?: number;
  readonly initialHoistMeters?: number;
  /** ระยะระหว่าง 2 arm ตามแนว Z (ปกติ = slotPitch ของ bay) */
  readonly slotPitchMeters?: number;
}

export class StackerCrane implements IUpdatable, IRenderable {
  public readonly id: string;
  public readonly spec: CraneSpecConfig;
  public readonly kinematics: AxisKinematicsConfig;

  public readonly bogie: BogieUnit;
  public readonly carriage: HoistCarriage;
  public readonly forks: DualForkAssembly;
  public readonly mast: TwinMastFrame;

  constructor(props: StackerCraneProps) {
    this.id = props.spec.craneId;
    this.spec = props.spec;
    this.kinematics = props.kinematics;

    this.bogie = new BogieUnit({
      id: `${this.id}-BOGIE-X`,
      axisConfig: props.kinematics.travelX,
      wheelCount: 4,
      initialPositionMeters:
        props.initialTravelMeters ?? props.kinematics.travelX.minPositionMeters,
    });

    this.carriage = new HoistCarriage({
      id: `${this.id}-HOIST-Y`,
      axisConfig: props.kinematics.hoistY,
      payloadSpec: props.spec.payload,
      initialHeightMeters:
        props.initialHoistMeters ?? props.kinematics.hoistY.minPositionMeters,
    });

    this.forks = new DualForkAssembly({
      id: `${this.id}-FORK`,
      axisConfig: props.kinematics.forkZ,
      maxReachMeters: props.spec.dimensions.forkReachMeters,
      slotPitchMeters: props.slotPitchMeters,
      initialExtensionMeters: 0,
    });

    this.mast = new TwinMastFrame({
      id: `${this.id}-TWIN-MAST`,
      dimensions: props.spec.dimensions,
      travelAxisPositionMeters: this.bogie.getPosition(),
      hoistHeightMeters: this.carriage.getPosition(),
    });
  }

  public getEffectiveAccelScale(): number {
    const balance = this.carriage.getLoadBalanceSummary();
    let scale = 1;
    if (balance.totalPayloadKg > 0) {
      scale *= this.kinematics.loadedAccelFactor;
    }
    if (!balance.isBalanced) {
      scale *= this.kinematics.imbalanceAccelFactor;
    }
    return scale;
  }

  /** ตำแหน่ง carriage ในโลก (X=depth, Y=hoist, Z=travel) */
  public getCarriageWorldPosition(): Vector3D {
    const deflection = this.mast.getDeflectionMetrics();
    return new Vector3D(
      deflection.carriageDeflectionXMeters,
      this.carriage.getPosition(),
      this.bogie.getPosition(),
    );
  }

  /** ตำแหน่งปลายแขน fork ของ slot ที่ระบุ ในโลก (X=depth signed, Y=hoist, Z=travel+slotOffset) */
  public getForkArmWorldPosition(slot: 1 | 2): Vector3D {
    const base = this.getCarriageWorldPosition();
    const arm = this.forks.getArmBySlot(slot);
    return new Vector3D(
      base.x + arm.signedExtensionMeters,
      base.y,
      base.z + arm.travelZOffsetMeters,
    );
  }

  public stopAllAxes(): void {
    this.bogie.stop();
    this.carriage.stop();
    this.forks.stop();
  }

  public isAnyAxisMoving(): boolean {
    return (
      this.bogie.isMoving() || this.carriage.isMoving() || this.forks.isMoving()
    );
  }

  public update(deltaTimeSec: number): void {
    this.bogie.update(deltaTimeSec);
    this.carriage.update(deltaTimeSec);
    this.forks.update(deltaTimeSec);

    const balance = this.carriage.getLoadBalanceSummary();
    this.mast.syncKinematics({
      travelPositionMeters: this.bogie.getPosition(),
      hoistHeightMeters: this.carriage.getPosition(),
      payloadMassKg: balance.totalPayloadKg,
      cgOffsetRatio: balance.netCgOffsetRatio,
    });
    this.mast.update(deltaTimeSec);
  }

  public render(): void {
    // Rendering handled by Three.js / 2.5D scene renderer consuming getCarriageWorldPosition() and mast metrics
  }

  public dispose(): void {
    // ไม่มีทรัพยากรที่ต้องคืนในระดับ domain entity
  }
}
