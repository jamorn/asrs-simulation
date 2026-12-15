// Node globals (script-only; avoids requiring @types/node)
declare const process: { exitCode?: number };

import { StateMachine } from "../src/core/state/StateMachine";
import {
  DEFAULT_AXIS_KINEMATICS,
  type AxisKinematicsConfig,
  type AxisProfileConfig,
} from "../src/config/AxisKinematicsConfig";
import { DEFAULT_CRANE_SPEC } from "../src/config/CraneSpecConfig";
import { DEFAULT_WAREHOUSE_LAYOUT } from "../src/config/WarehouseLayoutConfig";
import { StackerCrane } from "../src/domain/crane/StackerCrane";
import { HandlingTask } from "../src/domain/tasks/HandlingTask";
import { PalletUnit } from "../src/domain/warehouse/PalletUnit";
import { StorageLocation } from "../src/domain/warehouse/StorageLocation";
import { WarehouseGrid } from "../src/domain/warehouse/WarehouseGrid";
import {
  CraneCycleController,
  type CraneCycleState,
  type CraneCycleEvent,
} from "../src/simulation/CraneCycleController";

const layoutConfig = DEFAULT_WAREHOUSE_LAYOUT;
const bayWidth = layoutConfig.rack.bayWidthMeters ?? 3.0;
const railLength = layoutConfig.rack.bays * bayWidth;
const maxTravel = railLength / 2 - 0.55;
const maxHoist =
  layoutConfig.rack.baseLevelHeightMeters +
  (layoutConfig.rack.levels - 1) * layoutConfig.rack.levelHeightMeters +
  1.0;

const kinematics: AxisKinematicsConfig = {
  ...DEFAULT_AXIS_KINEMATICS,
  travelX: {
    ...DEFAULT_AXIS_KINEMATICS.travelX,
    minPositionMeters: -maxTravel,
    maxPositionMeters: maxTravel,
  } as AxisProfileConfig,
  hoistY: {
    ...DEFAULT_AXIS_KINEMATICS.hoistY,
    minPositionMeters: 0.4,
    maxPositionMeters: maxHoist,
  } as AxisProfileConfig,
};

const grid = new WarehouseGrid(layoutConfig);
const crane = new StackerCrane({
  spec: DEFAULT_CRANE_SPEC,
  kinematics,
  initialTravelMeters: kinematics.travelX.minPositionMeters,
  initialHoistMeters: kinematics.hoistY.minPositionMeters,
  slotPitchMeters: grid.getSlotPitchZMeters(),
});

const transitions: Record<
  CraneCycleState,
  Partial<Record<CraneCycleEvent, CraneCycleState>>
> = {
  IDLE: { START: "TRAVEL_TO_PICK", FAULT: "FAULT" },
  TRAVEL_TO_PICK: { NEXT: "EXTEND_PICK", FAULT: "FAULT" },
  EXTEND_PICK: { NEXT: "LIFT_PICK", FAULT: "FAULT" },
  LIFT_PICK: { NEXT: "RETRACT_PICK", FAULT: "FAULT" },
  RETRACT_PICK: { NEXT: "TRAVEL_TO_PLACE", FAULT: "FAULT" },
  TRAVEL_TO_PLACE: { NEXT: "EXTEND_PLACE", FAULT: "FAULT" },
  EXTEND_PLACE: { NEXT: "LOWER_PLACE", FAULT: "FAULT" },
  LOWER_PLACE: { NEXT: "RETRACT_PLACE", FAULT: "FAULT" },
  RETRACT_PLACE: { NEXT: "JOB_DONE", FAULT: "FAULT" },
  JOB_DONE: { RESET: "IDLE", FAULT: "FAULT" },
  TRAVEL_TO_STORE_PICK: { NEXT: "EXTEND_FORK_STORE_PICK", FAULT: "FAULT" },
  EXTEND_FORK_STORE_PICK: { NEXT: "RETRACT_FORK_STORE_PICK", FAULT: "FAULT" },
  RETRACT_FORK_STORE_PICK: { NEXT: "TRAVEL_TO_STORE_DROP", FAULT: "FAULT" },
  TRAVEL_TO_STORE_DROP: { NEXT: "EXTEND_FORK_STORE_DROP", FAULT: "FAULT" },
  EXTEND_FORK_STORE_DROP: { NEXT: "RETRACT_FORK_STORE_DROP", FAULT: "FAULT" },
  RETRACT_FORK_STORE_DROP: {
    NEXT: "TRAVEL_TO_RETRIEVE_PICK",
    COMPLETE: "CYCLE_COMPLETE",
    FAULT: "FAULT",
  },
  TRAVEL_TO_RETRIEVE_PICK: {
    NEXT: "EXTEND_FORK_RETRIEVE_PICK",
    FAULT: "FAULT",
  },
  EXTEND_FORK_RETRIEVE_PICK: {
    NEXT: "RETRACT_FORK_RETRIEVE_PICK",
    FAULT: "FAULT",
  },
  RETRACT_FORK_RETRIEVE_PICK: {
    NEXT: "TRAVEL_TO_RETRIEVE_DROP",
    FAULT: "FAULT",
  },
  TRAVEL_TO_RETRIEVE_DROP: {
    NEXT: "EXTEND_FORK_RETRIEVE_DROP",
    FAULT: "FAULT",
  },
  EXTEND_FORK_RETRIEVE_DROP: {
    NEXT: "RETRACT_FORK_RETRIEVE_DROP",
    FAULT: "FAULT",
  },
  RETRACT_FORK_RETRIEVE_DROP: { COMPLETE: "CYCLE_COMPLETE", FAULT: "FAULT" },
  CYCLE_COMPLETE: { RESET: "IDLE" },
  FAULT: { RESET: "IDLE" },
};

const stateMachine = new StateMachine<CraneCycleState, CraneCycleEvent>(
  "IDLE",
  transitions,
);

const SLOT_A = new StorageLocation({
  side: "LEFT",
  bay: 4,
  level: 3,
  slotIndex: 1,
});
const SLOT_B = new StorageLocation({
  side: "RIGHT",
  bay: 7,
  level: 2,
  slotIndex: 2,
});

let counter = 1;
let completions = 0;
const controller = new CraneCycleController({
  crane,
  grid,
  stateMachine,
  forkExtensionMeters: DEFAULT_CRANE_SPEC.dimensions.forkReachMeters,
  stationTravelMeters: kinematics.travelX.maxPositionMeters,
  stationHoistMeters: kinematics.hoistY.minPositionMeters,
  liftClearanceMeters: 0.06,
  onTransferComplete: () => {
    completions += 1;
    scheduleNext();
  },
});

function scheduleNext(): void {
  const pA = grid.getPalletAt(SLOT_A);
  const pB = grid.getPalletAt(SLOT_B);
  const pick = pA ? SLOT_A : pB ? SLOT_B : null;
  const place = pA ? SLOT_B : pB ? SLOT_A : null;
  if (!pick || !place) return;
  const pallet = grid.getPalletAt(pick);
  if (!pallet) return;
  const task = new HandlingTask({
    taskId: `TSK-XFER-${counter++}`,
    type: "INBOUND_STORE",
    pallet,
    location: place,
    pickLocation: pick,
    stationId: "IO-1",
    forkSlot: pick.slotIndex as 1 | 2,
    priority: 5,
  });
  controller.startTransfer(task);
}

grid.placePallet(
  SLOT_A,
  new PalletUnit({
    id: "PLT-1",
    sku: "SKU-X",
    weightKg: 850,
    dimensions: { widthMeters: 1.2, lengthMeters: 1.0, heightMeters: 1.1 },
  }),
);
scheduleNext();

const dt = 1 / 60;
let elapsed = 0;
const records: string[] = [];

// --- warp/continuity check: pallet world position every tick must not jump ---
type P = { x: number; y: number; z: number };
function palletWorldPos(): P | null {
  const pos = crane.getCarriageWorldPosition();
  const travelZ = crane.bogie.getPosition();
  for (const slotId of [1, 2] as const) {
    const p = crane.carriage.getPallet(slotId);
    if (!p) continue;
    const arm = crane.forks.getArmBySlot(slotId);
    return {
      x: arm.signedExtensionMeters,
      y: Math.max(0.55, pos.y),
      z: travelZ + arm.travelZOffsetMeters,
    };
  }
  for (const loc of [SLOT_A, SLOT_B]) {
    const p = grid.getPalletAt(loc);
    if (!p) continue;
    const c = grid.getSlotWorldCoordinates(loc);
    return { x: c.forkXMeters, y: c.hoistYMeters, z: c.travelZMeters };
  }
  return null;
}

let prev: P | null = null;
let maxJump = 0;
let maxJumpAt = 0;

while (elapsed < 120 && completions < 3) {
  controller.update(dt);
  elapsed += dt;
  const cur = palletWorldPos();
  if (prev && cur) {
    const d = Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
    if (d > maxJump) {
      maxJump = d;
      maxJumpAt = elapsed;
    }
    if (d > 0.35) {
      console.log(
        `JUMP ${d.toFixed(2)}m @${elapsed.toFixed(2)}s state=${controller.getState()} ` +
          `prev=(${prev.x.toFixed(2)},${prev.y.toFixed(2)},${prev.z.toFixed(2)}) ` +
          `cur=(${cur.x.toFixed(2)},${cur.y.toFixed(2)},${cur.z.toFixed(2)})`,
      );
    }
  }
  prev = cur;
  if (controller.getState() === "FAULT") {
    console.error("FAULT:", controller.getLastError());
    break;
  }
}
records.push(`state=${controller.getState()} completions=${completions}`);
records.push(
  `pallet@A=${grid.getPalletAt(SLOT_A)?.id ?? "none"} pallet@B=${grid.getPalletAt(SLOT_B)?.id ?? "none"}`,
);
records.push(`elapsed=${elapsed.toFixed(1)}s`);
records.push(`maxJumpPerTick=${maxJump.toFixed(3)}m @${maxJumpAt.toFixed(2)}s`);
console.log(records.join("\n"));
if (completions < 3) {
  process.exitCode = 1;
}
if (maxJump > 0.35) {
  console.error("WARP DETECTED: pallet jumped > 0.35m in one tick");
  process.exitCode = 1;
}
