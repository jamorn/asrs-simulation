// src/core/state/StateMachine.ts
export type TransitionMap<
  TState extends string,
  TEvent extends string,
> = Partial<Record<TState, Partial<Record<TEvent, TState>>>>;

export interface StateChangePayload<
  TState extends string,
  TEvent extends string,
> {
  from: TState;
  to: TState;
  event: TEvent;
}

export type StateChangeListener<
  TState extends string,
  TEvent extends string,
> = (payload: StateChangePayload<TState, TEvent>) => void;

export class StateMachine<TState extends string, TEvent extends string> {
  private currentState: TState;
  private readonly transitions: TransitionMap<TState, TEvent>;
  private readonly listeners = new Set<StateChangeListener<TState, TEvent>>();

  constructor(
    initialState: TState,
    transitions: TransitionMap<TState, TEvent>,
  ) {
    this.currentState = initialState;
    this.transitions = transitions;
  }

  public getState(): TState {
    return this.currentState;
  }

  public canTransition(event: TEvent): boolean {
    return this.getNextState(event) !== undefined;
  }

  public getNextState(event: TEvent): TState | undefined {
    const stateTransitions = this.transitions[this.currentState];
    return stateTransitions?.[event];
  }

  public transition(event: TEvent): TState {
    const nextState = this.getNextState(event);
    if (!nextState) {
      throw new Error(
        `Invalid state transition: cannot apply "${event}" from state "${this.currentState}"`,
      );
    }

    const previousState = this.currentState;
    this.currentState = nextState;

    for (const listener of this.listeners) {
      listener({
        from: previousState,
        to: nextState,
        event,
      });
    }

    return this.currentState;
  }

  public forceState(nextState: TState): void {
    this.currentState = nextState;
  }

  public onChange(listener: StateChangeListener<TState, TEvent>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
