// Lookups into the CWA contract files vendored in schema/cwa/contract.
// Every lookup returns undefined for a value the contract does not list, so a newer run still renders.
import model from "../../../schema/cwa/contract/model.json";
import reasons from "../../../schema/cwa/contract/reasons.json";
import slotDefaults from "../../../schema/cwa/contract/slot-defaults.json";

export interface Reason {
  /** The code as the contract lists it. A parameterized code keeps its placeholder: `missing_field:<name>`. */
  readonly code: string;
  readonly kind: string;
  /** The owning requirement, such as "R-17". */
  readonly rule: string;
  readonly text: string;
}
export interface AuthorityRole {
  readonly value: string;
  readonly name: string;
  readonly text: string;
}
export interface Plane {
  readonly id: string;
  readonly name: string;
  readonly answers: string;
}
export interface SlotInfo {
  readonly id: string;
  readonly holds: string;
  readonly rule: string;
}
export type SlotDefaults = Readonly<Record<string, unknown>>;

const reasonByCode = new Map<string, Reason>(reasons.map((reason) => [reason.code, reason]));
// Parameterized codes, keyed by the part before the placeholder: "missing_field:".
const reasonByPrefix = new Map<string, Reason>(
  reasons
    .filter((reason) => reason.code.includes("<"))
    .map((reason) => [reason.code.slice(0, reason.code.indexOf("<")), reason]),
);
const roleByValue = new Map<string, AuthorityRole>(
  model.authority.map((role) => [role.value, role]),
);
const planeById = new Map<string, Plane>(model.planes.map((plane) => [plane.id, plane]));
const slotById = new Map<string, SlotInfo>(model.slots.map((slot) => [slot.id, slot]));
const defaultsBySlot = new Map<string, SlotDefaults>(Object.entries(slotDefaults));

/** The eleven slot ids, in the contract's order. */
export const slotIds: readonly string[] = model.slots.map((slot) => slot.id);
/** The seven authority values, in the contract's order. */
export const authorityValues: readonly string[] = model.authority.map((role) => role.value);

/** The published text, kind and requirement of an exclusion or refusal code. */
export function reason(code: string): Reason | undefined {
  const exact = reasonByCode.get(code);
  if (exact) return exact;
  const colon = code.indexOf(":");
  return colon === -1 ? undefined : reasonByPrefix.get(code.slice(0, colon + 1));
}

/** The published name and meaning of an authority value. */
export function authorityRole(value: string): AuthorityRole | undefined {
  return roleByValue.get(value);
}

/** The plane a slot belongs to: the first part of the slot id. */
export function planeOf(slot: string): Plane | undefined {
  return planeById.get(slot.split(".", 1)[0] ?? "");
}

/** What a slot holds and the rule the contract states for it. */
export function slotInfo(slot: string): SlotInfo | undefined {
  return slotById.get(slot);
}

/** The slot's default authority, tier and policy fields. */
export function defaultsFor(slot: string): SlotDefaults | undefined {
  return defaultsBySlot.get(slot);
}
