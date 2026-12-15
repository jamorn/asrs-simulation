// src/config/AxisKinematicsConfig.ts
export interface AxisProfileConfig {
  readonly maxSpeedMetersPerSec: number;
  readonly accelMetersPerSec2: number;
  readonly decelMetersPerSec2: number;
  readonly minPositionMeters: number;
  readonly maxPositionMeters: number;
  readonly positionToleranceMeters: number;
}

export interface AxisKinematicsConfig {
  readonly travelX: AxisProfileConfig;
  readonly hoistY: AxisProfileConfig;
  readonly forkZ: AxisProfileConfig;
  readonly loadedAccelFactor: number;
  readonly imbalanceAccelFactor: number;
}

export const DEFAULT_AXIS_KINEMATICS: AxisKinematicsConfig = {
  travelX: {
    maxSpeedMetersPerSec: 3.0,
    accelMetersPerSec2: 0.5,
    decelMetersPerSec2: 0.6,
    minPositionMeters: 0,
    maxPositionMeters: 54.0,
    positionToleranceMeters: 0.005,
  },
  hoistY: {
    maxSpeedMetersPerSec: 0.8,
    accelMetersPerSec2: 0.35,
    decelMetersPerSec2: 0.45,
    // ต่ำสุด = ระดับผิวบนงา (fork top) ที่ Level 0 = 0.55 (ต่ำกว่า pallet underside 0.562 เล็กน้อย)
    minPositionMeters: 0.55,
    maxPositionMeters: 22.0,
    positionToleranceMeters: 0.004,
  },
  forkZ: {
    maxSpeedMetersPerSec: 0.75,
    accelMetersPerSec2: 0.5,
    decelMetersPerSec2: 0.6,
    minPositionMeters: 0,
    // ต้องยืดถึงช่องพาเลท: forkXMeters = halfAisle(1.3)+rackDepth/2(0.85)=2.15
    // เผื่อเลยเข้าไปอีก (pocket อยู่กลางพาเลท) → ~2.6 m
    maxPositionMeters: 2.6,
    positionToleranceMeters: 0.003,
  },
  loadedAccelFactor: 0.82,
  imbalanceAccelFactor: 0.7,
};
