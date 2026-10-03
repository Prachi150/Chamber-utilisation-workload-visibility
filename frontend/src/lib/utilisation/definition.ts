/**
 * Utilisation definition – the single place the business formula lives.
 *
 * The prototype uses:  Utilisation % = Occupied hours ÷ Capacity hours × 100
 * where Capacity hours = calendar hours the chamber is in service.
 *
 * Whether downtime (maintenance / breakdown) should be removed from capacity
 * is NOT yet confirmed by the business, so the active definition keeps it in.
 * To change the rule, add another definition and switch ACTIVE_DEFINITION –
 * every KPI, chart and table reads through this object.
 */

export interface CapacityInputs {
  /** Calendar hours the chamber was in service within the window. */
  inServiceHours: number;
  /** Hours occupied by tests that match the active filters. */
  occupiedHours: number;
  /** Hours occupied by tests excluded by the active filters. */
  otherOccupiedHours: number;
  /** Hours of maintenance, calibration or breakdown. */
  downtimeHours: number;
}

export interface UtilisationDefinition {
  id: string;
  label: string;
  /** Human-readable formula, shown in the UI for transparency. */
  formula: string;
  /** Caveat shown next to the formula in the UI. */
  note: string;
  /** Denominator for utilisation. */
  capacityHours(i: CapacityInputs): number;
  /** Capacity left unused – neither occupied nor down. */
  idleHours(i: CapacityInputs): number;
  /** Percentage 0–100, or null when there is no capacity to measure against. */
  utilisation(i: CapacityInputs): number | null;
}

const clamp0 = (n: number) => (n < 1e-9 ? 0 : n);

export const CALENDAR_BASIS: UtilisationDefinition = {
  id: "calendar",
  label: "Calendar capacity",
  formula: "Occupied hours ÷ In-service calendar hours × 100",
  note: "Downtime stays in capacity until the business definition is confirmed.",
  capacityHours: (i) => i.inServiceHours,
  idleHours: (i) => clamp0(i.inServiceHours - i.occupiedHours - i.otherOccupiedHours - i.downtimeHours),
  utilisation: (i) => (i.inServiceHours > 0 ? (i.occupiedHours / i.inServiceHours) * 100 : null),
};

/** Alternative, not active: downtime is removed from the denominator. */
export const NET_OF_DOWNTIME_BASIS: UtilisationDefinition = {
  id: "net-of-downtime",
  label: "Capacity net of downtime",
  formula: "Occupied hours ÷ (In-service hours − Downtime hours) × 100",
  note: "Downtime is removed from capacity.",
  capacityHours: (i) => clamp0(i.inServiceHours - i.downtimeHours),
  idleHours: (i) => clamp0(i.inServiceHours - i.occupiedHours - i.otherOccupiedHours - i.downtimeHours),
  utilisation: (i) => {
    const capacity = i.inServiceHours - i.downtimeHours;
    return capacity > 0 ? (i.occupiedHours / capacity) * 100 : null;
  },
};

export const ACTIVE_DEFINITION: UtilisationDefinition = CALENDAR_BASIS;
