// src/simulation/AsrsSimulationEngine.ts
import type { AsrsEventMap, EventBus } from "../core/events/EventBus";
import type { IUpdatable } from "../core/interfaces/IUpdatable";
import type { StackerCrane } from "../domain/crane/StackerCrane";
import type { DualCyclePlan } from "../domain/tasks/DualCyclePlan";
import type { WarehouseGrid } from "../domain/warehouse/WarehouseGrid";
import { CraneCycleController } from "./CraneCycleController";
import type { TaskQueueScheduler } from "./TaskQueueScheduler";

export interface AsrsSimulationEngineProps {
  readonly crane: StackerCrane;
  readonly grid: WarehouseGrid;
  readonly controller: CraneCycleController;
  readonly scheduler: TaskQueueScheduler;
  readonly eventBus?: EventBus<AsrsEventMap>;
  readonly maxStepDeltaSec?: number;
}

export interface SimulationMetricsSnapshot {
  readonly elapsedTimeSec: number;
  readonly timeScale: number;
  readonly isRunning: boolean;
  readonly completedCycles: number;
  readonly faultedCycles: number;
  readonly activeCycleId: string | null;
  readonly controllerState: ReturnType<CraneCycleController["getState"]>;
}

export class AsrsSimulationEngine implements IUpdatable {
  public readonly crane: StackerCrane;
  public readonly grid: WarehouseGrid;
  public readonly controller: CraneCycleController;
  public readonly scheduler: TaskQueueScheduler;
  private readonly eventBus?: EventBus<AsrsEventMap>;
  private readonly maxStepDeltaSec: number;

  private isRunningFlag = false;
  private timeScale = 1;
  private elapsedTimeSec = 0;
  private completedCycles = 0;
  private faultedCycles = 0;
  private lastAccountedPlan: DualCyclePlan | null = null;

  constructor(props: AsrsSimulationEngineProps) {
    this.crane = props.crane;
    this.grid = props.grid;
    this.controller = props.controller;
    this.scheduler = props.scheduler;
    this.eventBus = props.eventBus;
    this.maxStepDeltaSec = props.maxStepDeltaSec ?? 0.1;
  }

  public start(): void {
    if (this.isRunningFlag) {
      return;
    }
    this.isRunningFlag = true;
    this.dispatchNextPlanIfIdle();
    this.eventBus?.emit("SIMULATION_STARTED", {
      elapsedTimeSec: this.elapsedTimeSec,
    });
  }

  public pause(): void {
    if (!this.isRunningFlag) {
      return;
    }
    this.isRunningFlag = false;
    this.eventBus?.emit("SIMULATION_PAUSED", {
      elapsedTimeSec: this.elapsedTimeSec,
    });
  }

  public reset(): void {
    this.isRunningFlag = false;
    this.elapsedTimeSec = 0;
    this.completedCycles = 0;
    this.faultedCycles = 0;
    this.lastAccountedPlan = null;
    this.controller.clearFault();
    this.eventBus?.emit("SIMULATION_RESET", {});
  }

  public setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.1, Math.min(20, scale));
  }

  public getTimeScale(): number {
    return this.timeScale;
  }

  public isRunning(): boolean {
    return this.isRunningFlag;
  }

  public update(deltaTimeSec: number): void {
    if (!this.isRunningFlag || deltaTimeSec <= 0) {
      return;
    }

    const clampedDelta = Math.min(this.maxStepDeltaSec, deltaTimeSec);
    const scaledDelta = clampedDelta * this.timeScale;
    this.elapsedTimeSec += scaledDelta;

    this.controller.update(scaledDelta);
    this.reconcileCycleState();

    if (this.isRunningFlag) {
      this.dispatchNextPlanIfIdle();
    }
  }

  public getMetrics(): SimulationMetricsSnapshot {
    const activePlan = this.controller.getActivePlan();
    return {
      elapsedTimeSec: this.elapsedTimeSec,
      timeScale: this.timeScale,
      isRunning: this.isRunningFlag,
      completedCycles: this.completedCycles,
      faultedCycles: this.faultedCycles,
      activeCycleId: activePlan ? activePlan.cycleId : null,
      controllerState: this.controller.getState(),
    };
  }

  private reconcileCycleState(): void {
    const state = this.controller.getState();
    const activePlan = this.controller.getActivePlan();

    if (activePlan && activePlan !== this.lastAccountedPlan) {
      if (state === "CYCLE_COMPLETE") {
        this.completedCycles += 1;
        this.scheduler.recordCycleOutcome(activePlan);
        this.lastAccountedPlan = activePlan;
        this.eventBus?.emit("CYCLE_COMPLETED", {
          cycleId: activePlan.cycleId,
          mode: activePlan.mode,
          durationSec: activePlan.getCycleDurationSec(),
        });
      } else if (state === "FAULT") {
        this.faultedCycles += 1;
        this.scheduler.recordCycleOutcome(activePlan);
        this.lastAccountedPlan = activePlan;
        this.eventBus?.emit("CYCLE_FAULTED", {
          cycleId: activePlan.cycleId,
          reason: this.controller.getLastError(),
        });
      }
    }
  }

  private dispatchNextPlanIfIdle(): void {
    const state = this.controller.getState();
    if (state === "FAULT") {
      this.isRunningFlag = false;
      return;
    }

    const canDispatch = state === "IDLE" || state === "CYCLE_COMPLETE";
    if (!canDispatch) {
      return;
    }

    const nextPlan = this.scheduler.buildNextCyclePlan();
    if (!nextPlan) {
      return;
    }

    this.controller.startCycle(nextPlan);
    this.eventBus?.emit("CYCLE_DISPATCHED", {
      cycleId: nextPlan.cycleId,
      mode: nextPlan.mode,
      pallets: nextPlan.getTotalPallets(),
    });
  }
}

