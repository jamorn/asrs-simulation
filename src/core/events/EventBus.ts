// src/core/events/EventBus.ts
import type { CycleMode } from "../../domain/tasks/DualCyclePlan";
import type { HandlingTaskType } from "../../domain/tasks/HandlingTask";

export type EventHandler<TPayload = unknown> = (payload: TPayload) => void;

export interface UnsubscribeFn {
  (): void;
}

/**
 * แผนที่ event ทั้งหมดของระบบ ASRS
 * payload ต้องตรงกับที่ emitter (AsrsSimulationEngine / TaskQueueScheduler) ส่งออกมา
 */
export interface AsrsEventMap {
  readonly SIMULATION_STARTED: { readonly elapsedTimeSec: number };
  readonly SIMULATION_PAUSED: { readonly elapsedTimeSec: number };
  readonly SIMULATION_RESET: Record<string, never>;

  readonly TASK_ENQUEUED: {
    readonly taskId: string;
    readonly type: HandlingTaskType;
    readonly priority: number;
  };

  readonly CYCLE_PLAN_BUILT: {
    readonly cycleId: string;
    readonly mode: CycleMode;
  };
  readonly CYCLE_DISPATCHED: {
    readonly cycleId: string;
    readonly mode: CycleMode;
    readonly pallets: number;
  };
  readonly CYCLE_COMPLETED: {
    readonly cycleId: string;
    readonly mode: CycleMode;
    readonly durationSec: number | null;
  };
  readonly CYCLE_FAULTED: {
    readonly cycleId: string;
    readonly reason: string | null;
  };
}

export class EventBus<TEvents extends object> {
  private readonly listeners = new Map<keyof TEvents, Set<EventHandler<any>>>();
  public on<K extends keyof TEvents>(
    eventName: K,
    handler: EventHandler<TEvents[K]>,
  ): UnsubscribeFn {
    let set = this.listeners.get(eventName);
    if (!set) {
      set = new Set<EventHandler<any>>();
      this.listeners.set(eventName, set);
    }
    set.add(handler);

    return () => {
      this.off(eventName, handler);
    };
  }

  public once<K extends keyof TEvents>(
    eventName: K,
    handler: EventHandler<TEvents[K]>,
  ): UnsubscribeFn {
    const wrapped: EventHandler<TEvents[K]> = (payload) => {
      this.off(eventName, wrapped);
      handler(payload);
    };
    return this.on(eventName, wrapped);
  }

  public off<K extends keyof TEvents>(
    eventName: K,
    handler: EventHandler<TEvents[K]>,
  ): void {
    const set = this.listeners.get(eventName);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) {
      this.listeners.delete(eventName);
    }
  }

  public emit<K extends keyof TEvents>(
    eventName: K,
    payload: TEvents[K],
  ): void {
    const set = this.listeners.get(eventName);
    if (!set || set.size === 0) return;

    for (const handler of [...set]) {
      handler(payload);
    }
  }

  public clear(): void {
    this.listeners.clear();
  }
}
