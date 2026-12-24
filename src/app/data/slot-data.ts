import type { Client, Hint, JSONRecord, PackageMetadata } from '@airbreather/archipelago.js';
import type { Signal } from '@angular/core';
import type BitArray from '@bitarray/typedarray';
import type { List } from 'immutable';
import type { Message, PlayerAndStatus } from '../archipelago-client';
import type { ConnectScreenState } from '../connect-screen/connect-screen-state';
import {
  type TargetLocationEvidence,
  targetLocationEvidenceEquals,
  targetLocationEvidenceFromJSONSerializable,
} from '../game/target-location-evidence';
import { arraysEqual } from '../utils/equal-helpers';
import type { ToJSONSerializable } from '../utils/types';
import type { AutopelagoAura, AutopelagoBuff, AutopelagoTrap, VictoryLocationName } from './resolved-definitions';

export type AutopelagoUserCustomizableMessage = [string, number];

export interface AutopelagoClientAndData {
  connectScreenState: ConnectScreenState;
  client: Client;
  pkg: PackageMetadata;
  locationIsProgression: Readonly<BitArray>;
  locationIsTrap: Readonly<BitArray>;
  messageLog: Signal<List<Message>>;
  playersWithStatus: Signal<List<Readonly<PlayerAndStatus>>>;
  hintedLocations: Signal<List<Hint | null>>;
  hints: Signal<List<Hint>>;
  slotData: AutopelagoSlotData;
  storedData: AutopelagoStoredData;
  storedDataKey: string;
}

export interface AutopelagoSlotDataV0 extends JSONRecord {
  version_stamp: `0.${number}.${number}`; // the first change came AFTER this stopped being observed.
  victory_location_name: VictoryLocationName;
  enabled_buffs: AutopelagoBuff[]; // obsolete in 1.0.0
  enabled_traps: AutopelagoTrap[]; // obsolete in 1.0.0
  msg_changed_target: AutopelagoUserCustomizableMessage[];
  msg_enter_go_mode: AutopelagoUserCustomizableMessage[];
  msg_enter_bk: AutopelagoUserCustomizableMessage[];
  msg_remind_bk: AutopelagoUserCustomizableMessage[];
  msg_exit_bk: AutopelagoUserCustomizableMessage[];
  msg_completed_goal: AutopelagoUserCustomizableMessage[];
  lactose_intolerant: boolean;

  // above 1.0.0, new features are to be added in a much more recognizable and additive way.
  added_in_1_1_0?: never;
}

export interface AutopelagoSlotDataV1 extends JSONRecord {
  victory_location_name: VictoryLocationName;
  msg_changed_target: AutopelagoUserCustomizableMessage[];
  msg_enter_go_mode: AutopelagoUserCustomizableMessage[];
  msg_enter_bk: AutopelagoUserCustomizableMessage[];
  msg_remind_bk: AutopelagoUserCustomizableMessage[];
  msg_exit_bk: AutopelagoUserCustomizableMessage[];
  msg_completed_goal: AutopelagoUserCustomizableMessage[];
  lactose_intolerant: boolean;

  // added in 1.0.0 so that we only need to modify the APWorld side to change the list of items that
  // are only for flavor, which is especially helpful for those Easter Egg items.
  auras_by_item_id: ToJSONSerializable<Readonly<Record<number, readonly AutopelagoAura[]>>>;
  rat_counts_by_item_id: ToJSONSerializable<Readonly<Record<number, number>>>;

  // effectively frozen as of 1.0.0, but included here so that we can distinguish 1.0.0+ from the
  // plethora of "0.x.x" versions that came before it and would otherwise still work (though are not
  // officially supported).
  version_stamp: '1.0.0';

  // removed in 1.0.0, explicitly EXCLUDED here because JSONRecord is otherwise too permissive.
  // ironically, they actually ARE present in the object at runtime for the sake of compatibility in
  // the other direction - but the type system is more helpful if it stops us from using them.
  enabled_buffs?: never;
  enabled_traps?: never;

  // above 1.0.0, new features are to be added in a much more recognizable and additive way.
  added_in_1_1_0?: AutopelagoSlotDataAdditions_1_1_0;
}

export interface AutopelagoSlotDataAdditions_1_1_0 extends JSONRecord {
  death_link: boolean;
  death_delay_seconds: number;
  msg_impending_doom: AutopelagoUserCustomizableMessage[];
}

export type AutopelagoSlotData =
  | AutopelagoSlotDataV0
  | AutopelagoSlotDataV1
  ;

export function isLegacySlotData(slotData: AutopelagoSlotData): slotData is AutopelagoSlotDataV0 {
  return slotData.version_stamp.startsWith('0');
}

export interface UserRequestedLocation extends JSONRecord {
  location: number;
  userSlot: number;
}

export interface AutopelagoStoredData extends JSONRecord {
  foodFactor: number;
  luckFactor: number;
  energyFactor: number;
  styleFactor: number;
  distractionCounter: number;
  startledCounter: number;
  hasConfidence: boolean;
  mercyFactor: number;
  sluggishCarryover: boolean;
  processedReceivedItemCount: number;
  currentLocation: number;
  previousTargetLocationEvidence: ToJSONSerializable<TargetLocationEvidence>;
  auraDrivenLocations: number[];
  userRequestedLocations: UserRequestedLocation[];
  // things below this line are added after 0.11.5
  hyperFocusLocation?: number | null;
  // added in 1.1.0:
  impendingDoom: boolean;
  // added in 1.2.0:
  prngState?: [number, number, number, number];
}

function userRequestedLocationArraysEqual(a: readonly UserRequestedLocation[], b: readonly UserRequestedLocation[]) {
  if (a === b) {
    return true;
  }

  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i].location !== b[i].location || a[i].userSlot !== b[i].userSlot) {
      return false;
    }
  }
  return true;
}

export function userRequestedLocationListsEqual(a: List<UserRequestedLocation>, b: List<UserRequestedLocation>) {
  if (a === b) {
    return true;
  }

  if (a.size !== b.size) {
    return false;
  }
  for (let i = 0; i < a.size; i++) {
    const aVal = a.get(i);
    const bVal = b.get(i);
    if (!aVal || !bVal) {
      return false;
    }
    if (aVal.location !== bVal.location || aVal.userSlot !== bVal.userSlot) {
      return false;
    }
  }
  return true;
}

export function storedDataEquals(a: AutopelagoStoredData, b: AutopelagoStoredData) {
  if (a === b) {
    return true;
  }

  return a.foodFactor === b.foodFactor
    && a.luckFactor === b.luckFactor
    && a.energyFactor === b.energyFactor
    && a.styleFactor === b.styleFactor
    && a.distractionCounter === b.distractionCounter
    && a.startledCounter === b.startledCounter
    && a.hasConfidence === b.hasConfidence
    && a.mercyFactor === b.mercyFactor
    && a.sluggishCarryover === b.sluggishCarryover
    && a.processedReceivedItemCount === b.processedReceivedItemCount
    && a.currentLocation === b.currentLocation
    && targetLocationEvidenceEquals(
      targetLocationEvidenceFromJSONSerializable(a.previousTargetLocationEvidence),
      targetLocationEvidenceFromJSONSerializable(b.previousTargetLocationEvidence),
    )
    && arraysEqual(a.auraDrivenLocations, b.auraDrivenLocations)
    && userRequestedLocationArraysEqual(a.userRequestedLocations, b.userRequestedLocations)
    && a.hyperFocusLocation === b.hyperFocusLocation
    && a.impendingDoom === b.impendingDoom
    && arraysEqual(a.prngState, b.prngState);
}
