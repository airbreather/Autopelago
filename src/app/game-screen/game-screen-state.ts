import { trySetBooleanProp, trySetNullableNumberProp, trySetStringProp } from '../utils/hardened-state-propagation';

const ALL_GAME_TABS = ['map', 'chat', 'app-build-info', 'arcade'] as const;
export type GameTab = (typeof ALL_GAME_TABS)[number];

// Define the state interface
export interface GameScreenState {
  leftSize: number | null;
  currentTab: GameTab;
  showingPath: boolean;
}

// Default state
const initialState: GameScreenState = {
  leftSize: null,
  currentTab: 'map',
  showingPath: false,
};

// Local storage key
const STORAGE_KEY = 'autopelago-game-screen-state';

export function loadFromStorage() {
  const model = { ...initialState };
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    return model;
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(saved) as unknown;
  }
  catch {
    console.warn('Failed to parse saved game screen state:', saved);
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return model;
  }

  trySetNullableNumberProp(parsed, 'leftSize', model);
  trySetStringProp(parsed, 'currentTab', model, s => (ALL_GAME_TABS as readonly string[]).includes(s));
  trySetBooleanProp(parsed, 'showingPath', model);
  return model;
}

export function saveToStorage(state: Readonly<GameScreenState>) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
