// src/simulation/CraneCycleController.ts
import type { IUpdatable } from "../core/interfaces/IUpdatable";
import type { StateMachine } from "../core/state/StateMachine";
import type { ForkSlotId } from "../domain/crane/HoistCarriage";
import type { StackerCrane } from "../domain/crane/StackerCrane";
import type { DualCyclePlan } from "../domain/tasks/DualCyclePlan";
import type { HandlingTask } from "../domain/tasks/HandlingTask";
import type { StorageLocation } from "../domain/warehouse/StorageLocation";
import type { WarehouseGrid } from "../domain/warehouse/WarehouseGrid";

export type CraneCycleState =
  | "IDLE"
  // ---- Transfer flow (pick → lift → retract → travel → extend → lower → retract) ----
  | "TRAVEL_TO_PICK"
  | "EXTEND_PICK"
  | "LIFT_PICK"
  | "RETRACT_PICK"
  | "TRAVEL_TO_PLACE"
  | "EXTEND_PLACE"
  | "LOWER_PLACE"
  | "RETRACT_PLACE"
  | "JOB_DONE"
  // ---- Legacy store/retrieve flow (kept for compatibility) ----
  | "TRAVEL_TO_STORE_PICK"
  | "EXTEND_FORK_STORE_PICK"
  | "RETRACT_FORK_STORE_PICK"
  | "TRAVEL_TO_STORE_DROP"
  | "EXTEND_FORK_STORE_DROP"
  | "RETRACT_FORK_STORE_DROP"
  | "TRAVEL_TO_RETRIEVE_PICK"
  | "EXTEND_FORK_RETRIEVE_PICK"
  | "RETRACT_FORK_RETRIEVE_PICK"
  | "TRAVEL_TO_RETRIEVE_DROP"
  | "EXTEND_FORK_RETRIEVE_DROP"
  | "RETRACT_FORK_RETRIEVE_DROP"
  | "CYCLE_COMPLETE"
  | "FAULT";

/** เหตุการณ์ที่ drive state machine (ตรงกับ transition map ใน main.ts) */
export type CraneCycleEvent = "START" | "NEXT" | "COMPLETE" | "RESET" | "FAULT";

export interface CraneCycleControllerProps {
  readonly crane: StackerCrane;
  readonly grid: WarehouseGrid;
  readonly stateMachine: StateMachine<CraneCycleState, CraneCycleEvent>;
  readonly forkExtensionMeters?: number;
  readonly stationTravelMeters?: number;
  readonly stationHoistMeters?: number;
  /** clearance ที่ยกพาเลทพ้น L-rail หลัง pick / ก่อนวาง (default 0.06 m) */
  readonly liftClearanceMeters?: number;
  /** ระยะสอดงาเข้าไปเกินกึ่งกลางพาเลท (default 0.15 m) — ให้พาเลทนั่งบนงาพอดี */
  readonly forkInsetMeters?: number;
  /** เรียกเมื่อ transfer จบ (JOB_DONE) — ใช้驅動 back-and-forth loop */
  readonly onTransferComplete?: (task: HandlingTask) => void;
}

/** ขาของงาน transfer 1 พาเลท (pick ที่ต้นทาง → place ที่ปลายทาง) */
interface TransferLeg {
  readonly task: HandlingTask;
  readonly forkSlot: ForkSlotId;
  readonly pickLocation: StorageLocation;
  readonly placeLocation: StorageLocation;
}

interface TransferSpec {
  /** 1 พาเลท (single) หรือ 2 พาเลท (dual — งาสอดทั้งสองพร้อมกัน) */
  readonly legs: readonly TransferLeg[];
  /** ขาแรก (สำหรับ compatibility กับโค้ดเดิม) */
  readonly task: HandlingTask;
  readonly pickLocation: StorageLocation;
  readonly placeLocation: StorageLocation;
}

export class CraneCycleController implements IUpdatable {
  private readonly crane: StackerCrane;
  private readonly grid: WarehouseGrid;
  private readonly stateMachine: StateMachine<CraneCycleState, CraneCycleEvent>;
  private readonly stationTravelMeters: number;
  private readonly stationHoistMeters: number;
  private readonly liftClearanceMeters: number;
  private readonly forkInsetMeters: number;
  private readonly onTransferComplete?: (task: HandlingTask) => void;

  private activePlan: DualCyclePlan | null = null;
  private activeTransfer: TransferSpec | null = null;
  private lastError: string | null = null;

  constructor(props: CraneCycleControllerProps) {
    this.crane = props.crane;
    this.grid = props.grid;
    this.stateMachine = props.stateMachine;
    this.stationTravelMeters =
      props.stationTravelMeters ??
      props.crane.kinematics.travelX.minPositionMeters;
    this.stationHoistMeters =
      props.stationHoistMeters ??
      props.crane.kinematics.hoistY.minPositionMeters;
    this.liftClearanceMeters = props.liftClearanceMeters ?? 0.06;
    this.forkInsetMeters = props.forkInsetMeters ?? 0.15;
    this.onTransferComplete = props.onTransferComplete;
  }

  public getState(): CraneCycleState {
    return this.stateMachine.getState();
  }

  public getActivePlan(): DualCyclePlan | null {
    return this.activePlan;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public getActiveTransfer(): TransferSpec | null {
    return this.activeTransfer;
  }

  /**
   * เริ่มงาน transfer (pick → lift → retract → travel → extend → lower → retract)
   * ใช้ task ที่มี `pickLocation` (ต้นทาง) และ `location` (ปลายทาง)
   * ไม่ลบพาเลทเมื่อวาง — พาเลทจะอยู่ที่ปลายทางจนกว่าจะมี transfer รอบถัดไปมารับ
   *
   * รองรับทั้ง 1 พาเลท (single) และ 2 พาเลทพร้อมกัน (dual — ส่งเป็น array ของ 2 task
   * ที่อยู่ bay/level เดียวกัน แต่ slot ต่างกัน → งาทั้ง 2 แฉกสอด–ยก–หด–วิ่ง–สอด–ลดพร้อมกัน)
   */
  public startTransfer(
    taskOrTasks: HandlingTask | readonly HandlingTask[],
  ): void {
    const tasks = Array.isArray(taskOrTasks)
      ? (taskOrTasks as readonly HandlingTask[])
      : [taskOrTasks as HandlingTask];

    if (tasks.length === 0) {
      throw new Error("startTransfer requires at least one task");
    }
    if (this.activeTransfer && this.getState() !== "FAULT") {
      throw new Error(
        `CraneCycleController is already executing transfer "${this.activeTransfer.task.taskId}"`,
      );
    }

    const legs: TransferLeg[] = [];
    const seenSlots = new Set<ForkSlotId>();
    for (const task of tasks) {
      if (!task.pickLocation) {
        throw new Error(
          `startTransfer requires task "${task.taskId}" to have pickLocation`,
        );
      }
      if (seenSlots.has(task.forkSlot)) {
        throw new Error(
          `startTransfer got duplicate forkSlot ${task.forkSlot} (task "${task.taskId}")`,
        );
      }
      seenSlots.add(task.forkSlot);
      legs.push({
        task,
        forkSlot: task.forkSlot,
        pickLocation: task.pickLocation,
        placeLocation: task.location,
      });
    }
    if (legs.length > 2) {
      throw new Error(
        `startTransfer supports at most 2 pallets per transfer, got ${legs.length}`,
      );
    }
    if (legs.length === 2) {
      // dual: ต้องเป็น bay/level เดียวกัน (ทั้ง 2 slot อยู่ bay เดียวกัน แล้วงาสอดพร้อมกัน)
      const [a, b] = legs;
      const sameBayLevel = (p: StorageLocation, q: StorageLocation) =>
        p.side === q.side && p.bay === q.bay && p.level === q.level;
      if (!sameBayLevel(a.pickLocation, b.pickLocation)) {
        throw new Error(
          "startTransfer dual: pickLocation of both tasks must share side/bay/level",
        );
      }
      if (!sameBayLevel(a.placeLocation, b.placeLocation)) {
        throw new Error(
          "startTransfer dual: placeLocation of both tasks must share side/bay/level",
        );
      }
    }

    this.lastError = null;
    this.activePlan = null;
    this.activeTransfer = {
      legs,
      task: legs[0].task,
      pickLocation: legs[0].pickLocation,
      placeLocation: legs[0].placeLocation,
    };
    for (const leg of legs) {
      leg.task.markAssigned();
      leg.task.markInProgress();
    }

    this.transitionTo("TRAVEL_TO_PICK");
    this.issueLocationMotion(legs[0].pickLocation, legs[0].forkSlot);
  }

  public startCycle(plan: DualCyclePlan, nowMs = Date.now()): void {
    if (
      this.activePlan &&
      !this.activePlan.isCompleted() &&
      this.getState() !== "FAULT"
    ) {
      throw new Error(
        `CraneCycleController is already executing plan "${this.activePlan.cycleId}"`,
      );
    }

    this.lastError = null;
    this.activePlan = plan;
    plan.markStarted(nowMs);

    for (const task of plan.getAllTasks()) {
      task.markAssigned();
      task.markInProgress();
    }

    if (plan.storeTask) {
      this.transitionTo("TRAVEL_TO_STORE_PICK");
      this.issueTravelAndHoist(
        this.stationTravelMeters,
        this.stationHoistMeters,
      );
    } else if (plan.retrieveTask) {
      this.transitionTo("TRAVEL_TO_RETRIEVE_PICK");
      this.issueTaskLocationMotion(plan.retrieveTask);
    } else {
      this.transitionTo("CYCLE_COMPLETE");
    }
  }

  public clearFault(): void {
    this.crane.stopAllAxes();
    this.lastError = null;
    this.activePlan = null;
    this.activeTransfer = null;
    this.transitionTo("IDLE");
  }

  public update(deltaTimeSec: number): void {
    this.crane.update(deltaTimeSec);

    const state = this.getState();
    if (
      (!this.activePlan && !this.activeTransfer) ||
      state === "IDLE" ||
      state === "FAULT" ||
      state === "CYCLE_COMPLETE"
    ) {
      return;
    }

    if (this.crane.isAnyAxisMoving()) {
      return;
    }

    try {
      if (this.activeTransfer) {
        this.stepTransferStateMachine(state);
      } else {
        this.stepStateMachine(state);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.triggerFault(message);
    }
  }

  private stepTransferStateMachine(state: CraneCycleState): void {
    const transfer = this.activeTransfer;
    if (!transfer) {
      return;
    }
    const legs = transfer.legs;
    const accelScale = this.crane.getEffectiveAccelScale();

    switch (state) {
      case "TRAVEL_TO_PICK": {
        this.transitionTo("EXTEND_PICK");
        for (const leg of legs) {
          this.crane.forks.extendSlot(
            leg.forkSlot,
            leg.pickLocation.side,
            this.slotForkExtensionMeters(leg.pickLocation),
            accelScale,
          );
        }
        break;
      }

      case "EXTEND_PICK": {
        // งาเข้าเสียบแล้ว → ยกพาเลทขึ้นพ้น L-rail ก่อนหด
        this.transitionTo("LIFT_PICK");
        const coords = this.grid.getSlotWorldCoordinates(legs[0].pickLocation);
        this.crane.carriage.setTargetPosition(
          coords.hoistYMeters + this.liftClearanceMeters,
          accelScale,
        );
        break;
      }

      case "LIFT_PICK": {
        // ยกขึ้นแล้ว → รับพาเลทจาก slot เข้า carriage แล้วหดงา
        for (const leg of legs) {
          const pallet = this.grid.removePallet(leg.pickLocation);
          this.crane.carriage.attachPallet(leg.forkSlot, pallet);
        }
        this.transitionTo("RETRACT_PICK");
        this.crane.forks.retractAll(accelScale);
        break;
      }

      case "RETRACT_PICK": {
        this.transitionTo("TRAVEL_TO_PLACE");
        // เดินทางโดย حملพาเลทอยู่เหนือ seat เล็กน้อย (clearance) → extend เข้า slot แล้วค่อย lower ลงนั่ง
        this.issueLocationMotion(
          legs[0].placeLocation,
          legs[0].forkSlot,
          this.liftClearanceMeters,
        );
        break;
      }

      case "TRAVEL_TO_PLACE": {
        this.transitionTo("EXTEND_PLACE");
        for (const leg of legs) {
          this.crane.forks.extendSlot(
            leg.forkSlot,
            leg.placeLocation.side,
            this.slotForkExtensionMeters(leg.placeLocation),
            accelScale,
          );
        }
        break;
      }

      case "EXTEND_PLACE": {
        // งาเข้าไปใน slot ปลายทางแล้ว (ระดับ hoist นั่งที่ seat) → ลดพาเลทนั่งบน L-rail
        this.transitionTo("LOWER_PLACE");
        const coords = this.grid.getSlotWorldCoordinates(legs[0].placeLocation);
        this.crane.carriage.setTargetPosition(coords.hoistYMeters, accelScale);
        break;
      }

      case "LOWER_PLACE": {
        // พาเลทนั่งบน L-rail แล้ว → ปล่อยพาเลทไว้ที่ slot (ไม่ลบ!) แล้วหดงาออก
        for (const leg of legs) {
          const pallet = this.crane.carriage.detachPallet(leg.forkSlot);
          this.grid.placePallet(leg.placeLocation, pallet);
        }
        this.transitionTo("RETRACT_PLACE");
        this.crane.forks.retractAll(accelScale);
        break;
      }

      case "RETRACT_PLACE": {
        for (const leg of legs) {
          leg.task.markCompleted();
        }
        this.activeTransfer = null;
        this.transitionTo("JOB_DONE");
        // แจ้งเตือนหลัง set JOB_DONE แล้ว — callback อาจ start transfer ถัดไปทันที
        if (this.onTransferComplete) {
          this.onTransferComplete(legs[0].task);
        }
        break;
      }
    }
  }

  private stepStateMachine(state: CraneCycleState): void {
    const plan = this.activePlan;
    if (!plan) {
      return;
    }

    switch (state) {
      case "TRAVEL_TO_STORE_PICK": {
        const task = this.requireStoreTask(plan);
        this.transitionTo("EXTEND_FORK_STORE_PICK");
        this.crane.forks.extendSlot(
          task.forkSlot,
          task.location.side,
          this.slotForkExtensionMeters(task.location),
          this.crane.getEffectiveAccelScale(),
        );
        break;
      }

      case "EXTEND_FORK_STORE_PICK": {
        const task = this.requireStoreTask(plan);
        this.crane.carriage.attachPallet(task.forkSlot, task.pallet);
        this.transitionTo("RETRACT_FORK_STORE_PICK");
        // หดแขนทั้งหมดกลับเข้าก่อน travel (กันชนเสา rack)
        this.crane.forks.retractAll(this.crane.getEffectiveAccelScale());
        break;
      }

      case "RETRACT_FORK_STORE_PICK": {
        const task = this.requireStoreTask(plan);
        this.transitionTo("TRAVEL_TO_STORE_DROP");
        this.issueTaskLocationMotion(task);
        break;
      }

      case "TRAVEL_TO_STORE_DROP": {
        const task = this.requireStoreTask(plan);
        this.transitionTo("EXTEND_FORK_STORE_DROP");
        this.crane.forks.extendSlot(
          task.forkSlot,
          task.location.side,
          this.slotForkExtensionMeters(task.location),
          this.crane.getEffectiveAccelScale(),
        );
        break;
      }

      case "EXTEND_FORK_STORE_DROP": {
        const task = this.requireStoreTask(plan);
        const pallet = this.crane.carriage.detachPallet(task.forkSlot);
        this.grid.placePallet(task.location, pallet);
        this.transitionTo("RETRACT_FORK_STORE_DROP");
        // หดแขนทั้งหมดกลับเข้าก่อน travel (กันชนเสา rack)
        this.crane.forks.retractAll(this.crane.getEffectiveAccelScale());
        break;
      }

      case "RETRACT_FORK_STORE_DROP": {
        const storeTask = this.requireStoreTask(plan);
        storeTask.markCompleted();

        if (plan.retrieveTask) {
          this.transitionTo("TRAVEL_TO_RETRIEVE_PICK");
          this.issueTaskLocationMotion(plan.retrieveTask);
        } else {
          this.finishCycle(plan);
        }
        break;
      }

      case "TRAVEL_TO_RETRIEVE_PICK": {
        const task = this.requireRetrieveTask(plan);
        this.transitionTo("EXTEND_FORK_RETRIEVE_PICK");
        this.crane.forks.extendSlot(
          task.forkSlot,
          task.location.side,
          this.slotForkExtensionMeters(task.location),
          this.crane.getEffectiveAccelScale(),
        );
        break;
      }

      case "EXTEND_FORK_RETRIEVE_PICK": {
        const task = this.requireRetrieveTask(plan);
        const pallet = this.grid.removePallet(task.location);
        this.crane.carriage.attachPallet(task.forkSlot, pallet);
        this.transitionTo("RETRACT_FORK_RETRIEVE_PICK");
        // หดแขนทั้งหมดกลับเข้าก่อน travel (กันชนเสา rack)
        this.crane.forks.retractAll(this.crane.getEffectiveAccelScale());
        break;
      }

      case "RETRACT_FORK_RETRIEVE_PICK": {
        // ย้ายไป station เพื่อวางพาเลทที่เพิ่งดึงมา
        this.transitionTo("TRAVEL_TO_RETRIEVE_DROP");
        this.issueTravelAndHoist(
          this.stationTravelMeters,
          this.stationHoistMeters,
        );
        break;
      }

      case "TRAVEL_TO_RETRIEVE_DROP": {
        const task = this.requireRetrieveTask(plan);
        this.transitionTo("EXTEND_FORK_RETRIEVE_DROP");
        this.crane.forks.extendSlot(
          task.forkSlot,
          task.location.side,
          this.slotForkExtensionMeters(task.location),
          this.crane.getEffectiveAccelScale(),
        );
        break;
      }

      case "EXTEND_FORK_RETRIEVE_DROP": {
        const task = this.requireRetrieveTask(plan);
        this.crane.carriage.detachPallet(task.forkSlot);
        this.transitionTo("RETRACT_FORK_RETRIEVE_DROP");
        // หดแขนทั้งหมดกลับเข้าก่อน travel (กันชนเสา rack)
        this.crane.forks.retractAll(this.crane.getEffectiveAccelScale());
        break;
      }

      case "RETRACT_FORK_RETRIEVE_DROP": {
        const retrieveTask = this.requireRetrieveTask(plan);
        retrieveTask.markCompleted();
        this.finishCycle(plan);
        break;
      }
    }
  }

  private issueTaskLocationMotion(task: HandlingTask): void {
    this.issueLocationMotion(task.location, task.forkSlot);
  }

  /** travel + hoist ไปยัง "bay center" ของ slot + hoist ไประดับ pallet seat ของ slot (+ clearance) */
  private issueLocationMotion(
    location: StorageLocation,
    forkSlot: 1 | 2,
    hoistClearanceMeters = 0,
  ): void {
    const coords = this.grid.getSlotWorldCoordinates(location);
    // fork arm มี Z offset คงที่ (slot1 = −pitch/2, slot2 = +pitch/2)
    // ต้องชดเชย travel เพื่อให้ "arm center" ตรงกับ pallet center (coords.travelZMeters)
    const arm = this.crane.forks.getArmBySlot(forkSlot);
    const travelTarget = coords.travelZMeters - arm.travelZOffsetMeters;
    this.issueTravelAndHoist(
      travelTarget,
      coords.hoistYMeters + hoistClearanceMeters,
    );
  }

  /**
   * ระยะยื่นงาที่ต้องไปถึง "ช่องพาเลทจริง" (|forkXMeters|) + inset เล็กน้อย
   * → งาสอดลึกเข้าไปเกินกึ่งกลางพาเลท ทำให้พาเลทนั่งบนงาพอดี (ไม่ห้อยที่ปลายงา)
   */
  private slotForkExtensionMeters(location: StorageLocation): number {
    const coords = this.grid.getSlotWorldCoordinates(location);
    const dist = Math.abs(coords.forkXMeters) + this.forkInsetMeters;
    // clamp ไม่ให้เกินระยะยื่นสูงสุดของแขน
    return Math.min(dist, this.crane.forks.maxReachMeters);
  }

  private issueTravelAndHoist(travelMeters: number, hoistMeters: number): void {
    // Safety interlock: ห้าม travel ขณะแขน fork ยื่นออก (จะชนเสา rack)
    if (this.crane.forks.isAnyExtended()) {
      this.crane.forks.retractAll(this.crane.getEffectiveAccelScale());
      throw new Error(
        "Safety interlock: fork arm still extended — retract before travel",
      );
    }
    const accelScale = this.crane.getEffectiveAccelScale();
    this.crane.bogie.setTargetPosition(travelMeters, accelScale);
    this.crane.carriage.setTargetPosition(hoistMeters, accelScale);
  }

  private finishCycle(plan: DualCyclePlan): void {
    plan.markCompleted();
    this.transitionTo("CYCLE_COMPLETE");
  }

  private triggerFault(reason: string): void {
    this.crane.stopAllAxes();
    this.lastError = reason;
    const tasks: HandlingTask[] = [];
    if (this.activePlan) {
      tasks.push(...this.activePlan.getAllTasks());
    }
    if (this.activeTransfer) {
      for (const leg of this.activeTransfer.legs) {
        tasks.push(leg.task);
      }
    }
    for (const task of tasks) {
      if (
        task.getStatus() === "IN_PROGRESS" ||
        task.getStatus() === "ASSIGNED"
      ) {
        task.markFailed(reason);
      }
    }
    this.transitionTo("FAULT");
  }

  private transitionTo(nextState: CraneCycleState): void {
    if (this.stateMachine.getState() !== nextState) {
      // Controller กำหนดลำดับ state เองด้วย switch-case จึงใช้ forceState ตรงๆ
      this.stateMachine.forceState(nextState);
    }
  }

  private requireStoreTask(plan: DualCyclePlan): HandlingTask {
    if (!plan.storeTask) {
      throw new Error(`Plan "${plan.cycleId}" does not contain a storeTask`);
    }
    return plan.storeTask;
  }

  private requireRetrieveTask(plan: DualCyclePlan): HandlingTask {
    if (!plan.retrieveTask) {
      throw new Error(`Plan "${plan.cycleId}" does not contain a retrieveTask`);
    }
    return plan.retrieveTask;
  }
}
