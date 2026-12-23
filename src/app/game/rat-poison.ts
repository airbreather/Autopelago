import type { DefiningGameState } from './defining-state';
import type { enrich } from './enriched-state';

export function killPlayerBeginPatch(store: ReturnType<typeof enrich>): Partial<DefiningGameState> {
  return {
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

export function killPlayerEndPatch(cause: string | null): Partial<DefiningGameState> {
  return {
    impendingDoom: false,
    outgoingDeathCause: cause,
  };
}
