// src/simulation/TaskQueueScheduler.ts
import type { AsrsEventMap, EventBus } from "../core/events/EventBus";
import { DualCyclePlan } from "../domain/tasks/DualCyclePlan";
import type { HandlingTask } from "../domain/tasks/HandlingTask";

export interface TaskQueueSchedulerProps {
  readonly eventBus?: EventBus<AsrsEventMap>;
  readonly preferDualCombined?: boolean;
  readonly defaultStationId?: string;
}

export interface QueueTelemetrySnapshot {
  readonly pendingStoreCount: number;
  readonly pendingRetrieveCount: number;
  readonly dispatchedPlanCount: number;
  readonly completedTaskCount: number;
  readonly failedTaskCount: number;
}

export class TaskQueueScheduler {
  private readonly eventBus?: EventBus<AsrsEventMap>;
  private readonly preferDualCombined: boolean;
  private readonly defaultStationId: string;

  private readonly storeQueue: HandlingTask[] = [];
  private readonly retrieveQueue: HandlingTask[] = [];
  private dispatchedPlanCount = 0;
  private completedTaskCount = 0;
  private failedTaskCount = 0;
  private cycleSequence = 0;

  constructor(props: TaskQueueSchedulerProps = {}) {
    this.eventBus = props.eventBus;
    this.preferDualCombined = props.preferDualCombined ?? true;
    this.defaultStationId = props.defaultStationId ?? "IO-STATION-01";
  }

  public enqueueTask(task: HandlingTask): void {
    if (task.getStatus() !== "PENDING") {
      throw new Error(
        `Only PENDING tasks can be enqueued; task "${task.taskId}" is "${task.getStatus()}"`,
      );
    }

    if (task.type === "INBOUND_STORE") {
      this.storeQueue.push(task);
      this.sortByPriority(this.storeQueue);
    } else {
      this.retrieveQueue.push(task);
      this.sortByPriority(this.retrieveQueue);
    }

    this.eventBus?.emit("TASK_ENQUEUED", {
      taskId: task.taskId,
      type: task.type,
      priority: task.priority,
    });
  }

  public enqueueBatch(tasks: readonly HandlingTask[]): void {
    for (const task of tasks) {
      this.enqueueTask(task);
    }
  }

  public buildNextCyclePlan(): DualCyclePlan | null {
    const storeTask = this.storeQueue[0] ?? null;
    const retrieveTask = this.retrieveQueue[0] ?? null;

    if (!storeTask && !retrieveTask) {
      return null;
    }

    this.cycleSequence += 1;
    const cycleId = `CYC-${String(this.cycleSequence).padStart(4, "0")}`;

    if (this.preferDualCombined && storeTask && retrieveTask) {
      this.storeQueue.shift();
      this.retrieveQueue.shift();
      const plan = new DualCyclePlan({ cycleId, storeTask, retrieveTask });
      this.dispatchedPlanCount += 1;
      this.eventBus?.emit("CYCLE_PLAN_BUILT", { cycleId, mode: plan.mode });
      return plan;
    }

    if (storeTask) {
      this.storeQueue.shift();
      const plan = new DualCyclePlan({ cycleId, storeTask });
      this.dispatchedPlanCount += 1;
      this.eventBus?.emit("CYCLE_PLAN_BUILT", { cycleId, mode: plan.mode });
      return plan;
    }

    this.retrieveQueue.shift();
    const plan = new DualCyclePlan({ cycleId, retrieveTask });
    this.dispatchedPlanCount += 1;
    this.eventBus?.emit("CYCLE_PLAN_BUILT", { cycleId, mode: plan.mode });
    return plan;
  }

  public recordCycleOutcome(plan: DualCyclePlan): void {
    for (const task of plan.getAllTasks()) {
      const status = task.getStatus();
      if (status === "COMPLETED") {
        this.completedTaskCount += 1;
      } else if (status === "FAILED") {
        this.failedTaskCount += 1;
      }
    }
  }

  public getTelemetry(): QueueTelemetrySnapshot {
    return {
      pendingStoreCount: this.storeQueue.length,
      pendingRetrieveCount: this.retrieveQueue.length,
      dispatchedPlanCount: this.dispatchedPlanCount,
      completedTaskCount: this.completedTaskCount,
      failedTaskCount: this.failedTaskCount,
    };
  }

  public getDefaultStationId(): string {
    return this.defaultStationId;
  }

  private sortByPriority(queue: HandlingTask[]): void {
    queue.sort((a, b) => b.priority - a.priority);
  }
}
