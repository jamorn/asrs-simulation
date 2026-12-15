// src/config/CraneSpecConfig.ts
export interface TwinMastDimensions {
  readonly mastHeightMeters: number;
  readonly mastSpacingMeters: number;
  readonly baseLengthMeters: number;
  readonly baseWidthMeters: number;
  readonly carriageHeightMeters: number;
  readonly forkReachMeters: number;
}

export interface PayloadSpec {
  readonly maxPalletsPerCycle: 2;
  readonly maxWeightPerPalletKg: number;
  readonly maxTotalPayloadKg: number;
  readonly maxCenterOfGravityOffsetRatio: number;
}

export interface CraneAppearanceSpec {
  readonly safetyYellowHex: string;
  readonly structuralDarkHex: string;
  readonly forkSteelHex: string;
}

export interface CraneSpecConfig {
  readonly craneId: string;
  readonly modelName: string;
  readonly dimensions: TwinMastDimensions;
  readonly payload: PayloadSpec;
  readonly appearance: CraneAppearanceSpec;
}

export const DEFAULT_CRANE_SPEC: CraneSpecConfig = {
  craneId: "SRM-DBL-01",
  modelName: "ASRS Double-Mast Stacker Crane (Dual-Pallet)",
  dimensions: {
    // ความสูงเสาต้องต่ำกว่าคานบน (CenterCraneTrack.height = levels*levelHeight+0.8 = 13.55)
    mastHeightMeters: 13.0,
    // ตาม ref5: mastInnerSpanZ = 3.55 (inner clear span ระหว่างเสา), mast radius 0.18
    // mastSpacingMeters = ระยะ center-to-center ของเสาทั้ง 2 = mastInnerSpanZ + 2*mastRadius = 3.55 + 0.36 = 3.91
    mastSpacingMeters: 3.91,
    // base ยาวตามแนว Z ให้คร่อม 2 พาเลท + ระยะเผื่อ
    baseLengthMeters: 5.4,
    baseWidthMeters: 2.6,
    carriageHeightMeters: 1.6,
    // ยื่นถึงช่อง rack: halfAisle(1.3) + rackDepth/2(0.85) = 2.15 m (rackDepth = 1.70)
    // + overtravel 0.15 m ให้งาเข้าไปลึกกลางพาเลท (pallet ไม่นั่งที่ปลายงาพอดี)
    forkReachMeters: 2.3,
  },
  payload: {
    maxPalletsPerCycle: 2,
    maxWeightPerPalletKg: 1500,
    maxTotalPayloadKg: 3000,
    maxCenterOfGravityOffsetRatio: 0.25,
  },
  appearance: {
    safetyYellowHex: "#F5B800",
    structuralDarkHex: "#252A34",
    forkSteelHex: "#8D99AE",
  },
};
