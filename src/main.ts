// src/main.ts
import { EventBus, type AsrsEventMap } from "./core/events/EventBus";
import { StateMachine } from "./core/state/StateMachine";
import {
  DEFAULT_AXIS_KINEMATICS,
  type AxisKinematicsConfig,
  type AxisProfileConfig,
} from "./config/AxisKinematicsConfig";
import {
  DEFAULT_CRANE_SPEC,
  type CraneSpecConfig,
} from "./config/CraneSpecConfig";
import {
  DEFAULT_WAREHOUSE_LAYOUT,
  type WarehouseLayoutConfig,
} from "./config/WarehouseLayoutConfig";
import { resolveAppMode, type AppMode, type AppTheme } from "./config/AppMode";

import { StackerCrane } from "./domain/crane/StackerCrane";
import { HandlingTask } from "./domain/tasks/HandlingTask";
import { PalletUnit } from "./domain/warehouse/PalletUnit";
import { StorageLocation } from "./domain/warehouse/StorageLocation";
import { WarehouseGrid } from "./domain/warehouse/WarehouseGrid";
import { AsrsSceneRenderer } from "./rendering/AsrsSceneRenderer";
import { AsrsSimulationEngine } from "./simulation/AsrsSimulationEngine";
import {
  CraneCycleController,
  type CraneCycleState,
  type CraneCycleEvent,
} from "./simulation/CraneCycleController";
import { TaskQueueScheduler } from "./simulation/TaskQueueScheduler";
import { TelemetryHudOverlay } from "./ui/TelemetryHudOverlay";

type TransferProgramId = "program_a" | "program_b";

function buildCraneSpec(): CraneSpecConfig {
  // ยึดค่า default ที่ประกาศใน config แล้ว override เฉพาะที่ต้องการ
  return {
    ...DEFAULT_CRANE_SPEC,
    craneId: "STC-01",
  };
}

function buildKinematics(layout: WarehouseLayoutConfig): AxisKinematicsConfig {
  const bayWidth = layout.rack.bayWidthMeters ?? 3.0;
  const railLength = layout.rack.bays * bayWidth; // รางกลางยาว = bays*bayWidth (กึ่งกลาง z=0)
  // buffer อยู่ที่ z = ±(railLength/2 - 0.25), หนา 0.42 → กันชนที่ ±(railLength/2 - 0.46)
  // ตั้งพิกัด travel ให้ตรงกับช่วง z ของราง (กึ่งกลาง 0) + เว้น stopper margin
  const stopperMargin = 0.55;
  const maxTravelMeters = railLength / 2 - stopperMargin;
  const maxHoistMeters =
    layout.rack.baseLevelHeightMeters +
    (layout.rack.levels - 1) * layout.rack.levelHeightMeters +
    1.0;

  const travelX: AxisProfileConfig = {
    ...DEFAULT_AXIS_KINEMATICS.travelX,
    // travel axis ซิงก์กับ z ของฉาก (กึ่งกลาง 0): -max .. +max ภายในขอบราง/stopper
    minPositionMeters: -maxTravelMeters,
    maxPositionMeters: maxTravelMeters,
  };
  const hoistY: AxisProfileConfig = {
    ...DEFAULT_AXIS_KINEMATICS.hoistY,
    minPositionMeters: 0.4,
    maxPositionMeters: maxHoistMeters,
  };

  return {
    ...DEFAULT_AXIS_KINEMATICS,
    travelX,
    hoistY,
  };
}

function bootstrapAsrsSimulation(): void {
  const container = document.getElementById("app") as HTMLElement | null;
  if (!container) {
    throw new Error("Missing #app mount element in DOM");
  }

  container.style.position = "relative";
  container.style.width = "100vw";
  container.style.height = "100vh";
  container.style.overflow = "hidden";

  const eventBus = new EventBus<AsrsEventMap>();

  const layoutConfig: WarehouseLayoutConfig = DEFAULT_WAREHOUSE_LAYOUT;
  const craneSpec = buildCraneSpec();
  const kinematics = buildKinematics(layoutConfig);

  const grid = new WarehouseGrid(layoutConfig);
  const crane = new StackerCrane({
    spec: craneSpec,
    kinematics,
    initialTravelMeters: kinematics.travelX.minPositionMeters,
    initialHoistMeters: kinematics.hoistY.minPositionMeters,
    slotPitchMeters: grid.getSlotPitchZMeters(),
  });

  // สร้าง transition map แบบ linear flow + FAULT จากทุกสถานะ
  const cycleTransitions: Record<
    CraneCycleState,
    Partial<Record<CraneCycleEvent, CraneCycleState>>
  > = {
    IDLE: { START: "TRAVEL_TO_PICK", FAULT: "FAULT" },
    // ---- Transfer flow (pick → lift → retract → travel → extend → lower → retract) ----
    TRAVEL_TO_PICK: { NEXT: "EXTEND_PICK", FAULT: "FAULT" },
    EXTEND_PICK: { NEXT: "LIFT_PICK", FAULT: "FAULT" },
    LIFT_PICK: { NEXT: "RETRACT_PICK", FAULT: "FAULT" },
    RETRACT_PICK: { NEXT: "TRAVEL_TO_PLACE", FAULT: "FAULT" },
    TRAVEL_TO_PLACE: { NEXT: "EXTEND_PLACE", FAULT: "FAULT" },
    EXTEND_PLACE: { NEXT: "LOWER_PLACE", FAULT: "FAULT" },
    LOWER_PLACE: { NEXT: "RETRACT_PLACE", FAULT: "FAULT" },
    RETRACT_PLACE: { NEXT: "JOB_DONE", FAULT: "FAULT" },
    JOB_DONE: { RESET: "IDLE", FAULT: "FAULT" },
    // ---- Legacy store/retrieve flow ----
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
    cycleTransitions,
  );

  const scheduler = new TaskQueueScheduler({
    eventBus,
    preferDualCombined: true,
    defaultStationId: "IO-STATION-01",
  });

  // ---- Transfer programs (back-and-forth loop ระหว่าง 2 ตำแหน่ง) ----
  // ลำดับการทำงาน: รับจาก A → ไปส่ง B → รับกลับ B → ส่ง A → ...
  // แต่ละ program = 2 ฝั่ง (A ↔ B) แต่ละฝั่งมี 1–2 slot (dual = สอง slot ต่างกันใน bay เดียวกัน)
  interface TransferProgram {
    readonly id: TransferProgramId;
    readonly sideA: readonly StorageLocation[];
    readonly sideB: readonly StorageLocation[];
  }

  /**
   * program_a (default, dual-pallet cross-side far-end):
   *   [A1-L-B01-S2-L0] [A1-L-B01-S1-L0]  →  [A1-R-B10-S2-L4] [A1-R-B10-S1-L4]
   *   LEFT  Bay 01 ชั้นล่างสุด (L0) 2 slot  →  RIGHT Bay 10 ชั้นบนสุด (L4) 2 slot
   *   หมายเหตุ: address ในโปรเจกต์คือ side-B{bay}-S{slot}-L{level} ; level 1..5
   *             (L0 = level 1, L4 = level 5)
   */
  const PROGRAM_A: TransferProgram = {
    id: "program_a",
    sideA: [
      new StorageLocation({ side: "LEFT", bay: 1, level: 1, slotIndex: 2 }),
      new StorageLocation({ side: "LEFT", bay: 1, level: 1, slotIndex: 1 }),
    ],
    sideB: [
      new StorageLocation({ side: "RIGHT", bay: 10, level: 5, slotIndex: 2 }),
      new StorageLocation({ side: "RIGHT", bay: 10, level: 5, slotIndex: 1 }),
    ],
  };

  // program_b: logic เดิม (LEFT bay4 L3 S1 ↔ RIGHT bay7 L2 S2) — single pallet
  const PROGRAM_B: TransferProgram = {
    id: "program_b",
    sideA: [
      new StorageLocation({ side: "LEFT", bay: 4, level: 3, slotIndex: 1 }),
    ],
    sideB: [
      new StorageLocation({ side: "RIGHT", bay: 7, level: 2, slotIndex: 2 }),
    ],
  };

  const resolveProgramId = (): TransferProgramId => {
    const fromQuery =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("program")
        : null;
    return fromQuery === "program_b" ? "program_b" : "program_a";
  };

  /** program ที่เลือกใช้อยู่ (default = program_a) */
  const activeProgram: TransferProgram =
    resolveProgramId() === "program_b" ? PROGRAM_B : PROGRAM_A;

  let transferCounter = 1;
  /** true = หยุด transfer loop ชั่วคราว (เช่นระหว่างรัน legacy dual-cycle จากปุ่ม HUD) */
  let transferLoopPaused = false;

  const controller = new CraneCycleController({
    crane,
    grid,
    stateMachine,
    forkExtensionMeters: craneSpec.dimensions.forkReachMeters,
    // ปลายทาง (drop) = ล่างสุด ปลายทางอีกฝั่งของทางเดิน (ในขอบราง ไม่ชน stopper)
    stationTravelMeters: kinematics.travelX.maxPositionMeters,
    stationHoistMeters: kinematics.hoistY.minPositionMeters,
    liftClearanceMeters: 0.06,
    onTransferComplete: () => {
      // วนกลับ: รับจากที่เพิ่งวาง แล้วนำกลับไปส่งที่เดิม
      scheduleNextTransfer();
    },
  });

  /**
   * เริ่ม transfer ถัดไปแบบ back-and-forth:
   * ถ้าพาเลทอยู่ที่ A → รับ A ไปส่ง B ; ถ้าอยู่ที่ B → รับ B ไปส่ง A
   * รองรับทั้ง single (1 slot) และ dual (2 slot ต่างกันใน bay/level เดียวกัน)
   */
  const scheduleNextTransfer = (): void => {
    if (transferLoopPaused) {
      return; // legacy dual-cycle กำลังรันอยู่ — ค่อยกลับมาเล่นต่อเมื่อจบ
    }
    const sideA = activeProgram.sideA;
    const sideB = activeProgram.sideB;
    const sideAHasPallets = sideA.some((loc) => grid.getPalletAt(loc) !== null);
    const sideBHasPallets = sideB.some((loc) => grid.getPalletAt(loc) !== null);
    const pickSide = sideAHasPallets ? sideA : sideBHasPallets ? sideB : null;
    const placeSide = sideAHasPallets ? sideB : sideBHasPallets ? sideA : null;
    if (!pickSide || !placeSide) {
      return; // ไม่มีพาเลทให้ย้ายแล้ว (จบ)
    }

    // สร้าง task ต่อ slot ที่มีพาเลทอยู่จริง (1–2 task)
    const tasks: HandlingTask[] = [];
    for (let i = 0; i < pickSide.length; i++) {
      const pickLoc = pickSide[i];
      const placeLoc = placeSide[i];
      const pallet = grid.getPalletAt(pickLoc);
      if (!pallet) {
        continue;
      }
      tasks.push(
        new HandlingTask({
          taskId: `TSK-XFER-${transferCounter}-S${pickLoc.slotIndex}`,
          type: "INBOUND_STORE",
          pallet,
          // location = place (ปลายทาง), pickLocation = ต้นทาง
          location: placeLoc,
          pickLocation: pickLoc,
          stationId: scheduler.getDefaultStationId(),
          forkSlot: pickLoc.slotIndex as 1 | 2,
          priority: 5,
        }),
      );
    }
    if (tasks.length === 0) {
      return;
    }
    transferCounter += 1;
    controller.startTransfer(tasks.length === 1 ? tasks[0] : tasks);
  };

  const engine = new AsrsSimulationEngine({
    crane,
    grid,
    controller,
    scheduler,
    eventBus,
  });

  let taskCounter = 1;
  const injectDualCyclePair = (): void => {
    const storeLoc = new StorageLocation({
      side: "LEFT",
      bay: 4,
      level: 2,
      slotIndex: 1,
    });
    const retrieveLoc = new StorageLocation({
      side: "RIGHT",
      bay: 8,
      level: 3,
      slotIndex: 2,
    });

    const existingRetrievePallet = grid.getPalletAt(retrieveLoc);
    if (!existingRetrievePallet) {
      grid.placePallet(
        retrieveLoc,
        new PalletUnit({
          id: `PLT-PRE-${taskCounter}`,
          sku: "SKU-RESIN-A",
          weightKg: 850,
          dimensions: {
            widthMeters: 1.2,
            lengthMeters: 1.0,
            heightMeters: 1.1,
          },
        }),
      );
    }

    const storePallet = new PalletUnit({
      id: `PLT-IN-${taskCounter}`,
      sku: "SKU-PELLET-B",
      weightKg: 920,
      dimensions: {
        widthMeters: 1.2,
        lengthMeters: 1.0,
        heightMeters: 1.1,
      },
    });

    const retrievePallet =
      grid.getPalletAt(retrieveLoc) ??
      new PalletUnit({
        id: `PLT-OUT-${taskCounter}`,
        sku: "SKU-RESIN-A",
        weightKg: 850,
        dimensions: {
          widthMeters: 1.2,
          lengthMeters: 1.0,
          heightMeters: 1.1,
        },
      });

    const storeTask = new HandlingTask({
      taskId: `TSK-S-${taskCounter}`,
      type: "INBOUND_STORE",
      pallet: storePallet,
      location: storeLoc,
      stationId: scheduler.getDefaultStationId(),
      forkSlot: 1,
      priority: 2,
    });

    const retrieveTask = new HandlingTask({
      taskId: `TSK-R-${taskCounter}`,
      type: "OUTBOUND_RETRIEVE",
      pallet: retrievePallet,
      location: retrieveLoc,
      stationId: scheduler.getDefaultStationId(),
      forkSlot: 2,
      priority: 2,
    });

    taskCounter += 1;
    scheduler.enqueueBatch([storeTask, retrieveTask]);
  };

  /**
   * Seed: วางพาเลทไว้ที่ฝั่ง A ทุก slot แล้วเริ่ม transfer loop (A→B→A→B ...)
   */
  const seedTransferScenario = (): void => {
    for (const seedLocation of activeProgram.sideA) {
      if (!grid.getPalletAt(seedLocation)) {
        grid.placePallet(
          seedLocation,
          new PalletUnit({
            id: `PLT-XFER-${taskCounter}`,
            sku: "SKU-GREEN-TOP",
            weightKg: 850,
            dimensions: {
              widthMeters: 1.2,
              lengthMeters: 1.0,
              heightMeters: 1.1,
            },
          }),
        );
        taskCounter += 1;
      }
    }
    scheduleNextTransfer();
  };

  // เริ่ม transfer loop: พาเลทอยู่ที่ A → รับ A ไปส่ง B → รับ B กลับมาส่ง A → ...
  seedTransferScenario();
  // สั่งเริ่ม simulation ทันที เพื่อเล่น animation
  engine.start();

  const sceneRenderer = new AsrsSceneRenderer({
    container,
    engine,
    crane,
    grid,
  });

  // ---- App mode (development / production) + theme (dark / light) ----
  const appMode: AppMode = resolveAppMode();
  let appTheme: AppTheme = "dark";
  let rackStructureVisible = true;
  sceneRenderer.setTheme(appTheme);

  const hudOverlay = new TelemetryHudOverlay({
    container,
    engine,
    crane,
    grid,
    scheduler,
    mode: appMode,
    theme: appTheme,
    onToggleTheme: () => {
      appTheme = appTheme === "dark" ? "light" : "dark";
      hudOverlay.setTheme(appTheme);
      // ปรับ three.js environment/แสง/พื้น ให้เข้ากับ theme ด้วย
      sceneRenderer.setTheme(appTheme);
    },
    onToggleRackStructure: (visible: boolean) => {
      rackStructureVisible = visible;
      sceneRenderer.setRackStructureVisible(rackStructureVisible);
    },
    onToggleCameraFollow: (enabled: boolean) => {
      sceneRenderer.setCameraFollow(enabled);
    },
    onFitScreen: () => {
      sceneRenderer.setCameraFollow(false);
      sceneRenderer.fitToScene();
    },
    onInjectSampleDualCycle: () => {
      // หยุด transfer loop ชั่วคราว เพื่อให้ engine dispatch legacy dual-cycle ได้
      transferLoopPaused = true;
      injectDualCyclePair();
      if (engine.isRunning()) {
        engine.update(0.016);
      }
    },
  });

  eventBus.on("CYCLE_COMPLETED", () => hudOverlay.render());
  eventBus.on("CYCLE_FAULTED", () => hudOverlay.render());
  eventBus.on("TASK_ENQUEUED", () => hudOverlay.render());

  // หลังจบ legacy dual-cycle (จากปุ่ม HUD) ถ้าไม่มี transfer ค้างอยู่ → กลับมาเล่น transfer loop ต่อ
  eventBus.on("CYCLE_COMPLETED", () => {
    if (transferLoopPaused) {
      transferLoopPaused = false;
      // ค่อยเริ่ม transfer รอบถัดไปในเฟรมถัดไป (ให้ state machine เห็นlegacy CYCLE_COMPLETE ก่อน)
      setTimeout(() => scheduleNextTransfer(), 0);
    } else if (!controller.getActiveTransfer()) {
      scheduleNextTransfer();
    }
  });

  sceneRenderer.startLoop();

  window.addEventListener("beforeunload", () => {
    hudOverlay.dispose();
    sceneRenderer.dispose();
  });
}

bootstrapAsrsSimulation();
