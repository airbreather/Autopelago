import type { DefiningGameState } from './defining-state';

export function setOrClearHyperFocusLocationPatch(state: DefiningGameState, location: number) {
  return {
    hyperFocusLocation: state.hyperFocusLocation === location ? null : location,
  };
}
