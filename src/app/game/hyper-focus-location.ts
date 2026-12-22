import type { DefiningGameState } from './defining-state';

export function setOrClearHyperFocusLocation(store: DefiningGameState, location: number) {
  return {
    ...store,
    hyperFocusLocation: store.hyperFocusLocation === location ? null : location,
  };
}
