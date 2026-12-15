// src/domain/tasks/DualCyclePlan.ts
import type { HandlingTask } from './HandlingTask';

export type CycleMode = 'SINGLE_STORE' | 'SINGLE_RETRIEVE' | 'DUAL_COMBINED';

export interface DualCyclePlanProps {
  readonly cycleId: string;
  readonly storeTask?: HandlingTask | null;
  readonly retrieveTask?: HandlingTask | null;
}

export class DualCyclePlan {
  public readonly cycleId: string;
  public readonly storeTask: HandlingTask | null;
  public readonly retrieveTask: HandlingTask | null;
  public readonly mode: CycleMode;

  private startedAtMs: number | null = null;
  private completedAtMs: number | null = null;

  constructor(props: DualCyclePlanProps) {
    if (!props.cycleId.trim()) {
      throw new Error('DualCyclePlan requires a non-empty cycleId');
    }

    const store = props.storeTask ?? null;
    const retrieve = props.retrieveTask ?? null;

    if (!store && !retrieve) {
      throw new Error(`DualCyclePlan "${props.cycleId}" requires at least one HandlingTask`);
    }

    if (store && store.type !== 'INBOUND_STORE') {
      throw new Error(`DualCyclePlan storeTask "${store.taskId}" must have type INBOUND_STORE`);
    }

    if (retrieve && retrieve.type !== 'OUTBOUND_RETRIEVE') {
      throw new Error(`DualCyclePlan retrieveTask "${retrieve.taskId}" must have type OUTBOUND_RETRIEVE`);
    }

    this.cycleId = props.cycleId;
    this.storeTask = store;
    this.retrieveTask = retrieve;

    if (store && retrieve) {
      this.mode = 'DUAL_COMBINED';
    } else if (store) {
      this.mode = 'SINGLE_STORE';
    } else {
      this.mode = 'SINGLE_RETRIEVE';
    }
  }

  public getAllTasks(): HandlingTask[] {
    const tasks: HandlingTask[] = [];
    if (this.storeTask) {
      tasks.push(this.storeTask);
    }
    if (this.retrieveTask) {
      tasks.push(this.retrieveTask);
    }
    return tasks;
  }

  public getTotalPallets(): number {
    return this.getAllTasks().length;
  }

  public getCombinedPayloadKg(): number {
    let total = 0;
    if (this.storeTask) {
      total += this.storeTask.pallet.weightKg;
    }
    if (this.retrieveTask) {
      total += this.retrieveTask.pallet.weightKg;
    }
    return total;
  }

  public markStarted(timestampMs = Date.now()): void {
    if (this.startedAtMs === null) {
      this.startedAtMs = timestampMs;
    }
  }

  public markCompleted(timestampMs = Date.now()): void {
    this.completedAtMs = timestampMs;
  }

  public getCycleDurationSec(nowMs = Date.now()): number | null {
    if (this.startedAtMs === null) {
      return null;
    }
    const endMs = this.completedAtMs ?? nowMs;
    return Math.max(0, (endMs - this.startedAtMs) / 1000);
  }

  public isCompleted(): boolean {
    return this.getAllTasks().every((task) => task.getStatus() === 'COMPLETED');
  }

  public hasFailure(): boolean {
    return this.getAllTasks().some((task) => task.getStatus() === 'FAILED');
  }
}