import type { DefiningGameState } from './defining-state';
import type { enrich } from './enriched-state';

export function killPlayerBegin(store: ReturnType<typeof enrich>): DefiningGameState {
  return {
    ...store.definingState,
    currentLocation: store.defs().startLocation,
    foodFactor: 0,
    luckFactor: 0,
    energyFactor: 0,
    styleFactor: 0,
    distractionCounter: 0,
    startledCounter: 0,
    hasConfidence: false,
    mercyFactor: 0,
    sluggishCarryover: false,
  };
}

export function killPlayerEnd(store: DefiningGameState, cause: string | null): DefiningGameState {
  return {
    ...store,
    impendingDoom: false,
    outgoingDeathCause: cause,
  };
}
