import type { DefiningGameState } from './defining-state';

export function setOrClearHyperFocusLocationPatch(store: DefiningGameState, location: number) {
  return {
    hyperFocusLocation: store.hyperFocusLocation === location ? null : location,
  };
}
