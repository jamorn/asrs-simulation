// src/config/WarehouseLayoutConfig.ts
export type RackSide = "LEFT" | "RIGHT";

/**
 * โมเดลผังคลังยึดตาม ref-code/rack.html
 * แต่ละฝั่ง (LEFT/RIGHT) เป็น RackBank มี levels × bays และแต่ละ bay
 * บรรจุพาเลทได้ palletsPerBay ตำแหน่ง (เรียงตามแนวลึก Z)
 */
export interface RackDimensionsConfig {
  readonly levels: number;
  readonly bays: number;
  readonly palletsPerBay: number;
  readonly palletWidthMeters: number;
  readonly palletDepthMeters: number;
  readonly sideClearanceMeters: number;
  readonly depthClearanceMeters: number;
  /** ระยะห่างระหว่างเบย์ (คำนวณจาก pallet + clearance อัตโนมัติถ้าไม่ระบุ) */
  readonly bayWidthMeters?: number;
  readonly levelHeightMeters: number;
  readonly rackDepthMeters?: number;
  readonly aisleWidthMeters: number;
  /** ระยะเผื่อจากขอบท้าย rack ถึงกึ่งกลาง bay แรก (สำหรับพิกัดเครน) */
  readonly frontOffsetMeters: number;
  /** ความสูงจากพื้นถึงระดับวางพาเลทชั้นล่างสุด */
  readonly baseLevelHeightMeters: number;
}

export interface IoStationPointConfig {
  readonly stationId: string;
  readonly side: RackSide;
  readonly travelXMeters: number;
  readonly hoistYMeters: number;
  readonly forkZOffsetMeters: number;
}

export interface WarehouseLayoutConfig {
  readonly warehouseName: string;
  readonly rack: RackDimensionsConfig;
  readonly inboundStations: readonly IoStationPointConfig[];
  readonly outboundStations: readonly IoStationPointConfig[];
}

export const DEFAULT_WAREHOUSE_LAYOUT: WarehouseLayoutConfig = {
  warehouseName: "ASRS High-Bay Twin-Mast Aisle",
  rack: {
    levels: 5,
    bays: 10,
    palletsPerBay: 2,
    palletWidthMeters: 1.25,
    palletDepthMeters: 1.25,
    sideClearanceMeters: 0.14,
    depthClearanceMeters: 0.45,
    levelHeightMeters: 2.55,
    aisleWidthMeters: 2.6,
    frontOffsetMeters: 0.6,
    // pallet underside บน L-rail ชั้นล่าง = beam 0.45 + beamHeight/2(0.08) + railThick(0.032) = 0.562
    baseLevelHeightMeters: 0.562,
  },
  inboundStations: [
    {
      stationId: "IN-01",
      side: "LEFT",
      travelXMeters: 1.2,
      hoistYMeters: 0.5,
      forkZOffsetMeters: 1.1,
    },
    {
      stationId: "IN-02",
      side: "RIGHT",
      travelXMeters: 1.2,
      hoistYMeters: 0.5,
      forkZOffsetMeters: 1.1,
    },
  ],
  outboundStations: [
    {
      stationId: "OUT-01",
      side: "LEFT",
      travelXMeters: 1.2,
      hoistYMeters: 0.5,
      forkZOffsetMeters: 1.1,
    },
    {
      stationId: "OUT-02",
      side: "RIGHT",
      travelXMeters: 1.2,
      hoistYMeters: 0.5,
      forkZOffsetMeters: 1.1,
    },
  ],
};

/** คำนวณความกว้างต่อ bay แบบ rack.html: (palletWidth + sideClearance) * palletsPerBay + 0.34 */
export function resolveBayWidthMeters(rack: RackDimensionsConfig): number {
  if (rack.bayWidthMeters !== undefined) {
    return rack.bayWidthMeters;
  }
  const slotWidth = rack.palletWidthMeters + rack.sideClearanceMeters;
  return Number((slotWidth * rack.palletsPerBay + 0.34).toFixed(2));
}

/** คำนวณความลึก rack แบบ rack.html: palletDepth + depthClearance */
export function resolveRackDepthMeters(rack: RackDimensionsConfig): number {
  if (rack.rackDepthMeters !== undefined) {
    return rack.rackDepthMeters;
  }
  return Number(
    (rack.palletDepthMeters + rack.depthClearanceMeters).toFixed(2),
  );
}
