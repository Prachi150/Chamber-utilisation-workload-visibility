import type { ProductCategory, TestType } from "@/types/domain";

/**
 * Static reference data used to synthesise a plausible reliability-lab
 * workload. Purely for the prototype – nothing here leaks into calculations.
 */

export interface TestTemplate {
  type: TestType;
  /** Builds the display name from the planned duration (hours). */
  name: (hours: number) => string;
  /** Typical planned durations in hours. */
  durations: number[];
}

export const TEST_TEMPLATES: TestTemplate[] = [
  { type: "High Temperature", name: (h) => `High Temperature Storage 70°C / ${h}h`, durations: [48, 96, 168, 240] },
  { type: "High Temperature", name: (h) => `High Temperature Operation 55°C / ${h}h`, durations: [72, 96, 168, 500] },
  { type: "Low Temperature", name: (h) => `Low Temperature Storage −30°C / ${h}h`, durations: [24, 48, 72, 96] },
  { type: "Low Temperature", name: (h) => `Low Temperature Operation −20°C / ${h}h`, durations: [48, 96, 168] },
  { type: "Damp Heat", name: (h) => `Damp Heat 85°C · 85%RH / ${h}h`, durations: [168, 240, 500] },
  { type: "Damp Heat", name: (h) => `Damp Heat 40°C · 93%RH / ${h}h`, durations: [96, 168, 240] },
  { type: "Humidity Cycling", name: (h) => `Humidity Cycling 25↔55°C · 95%RH / ${Math.round(h / 24)} cyc`, durations: [72, 144, 240] },
  { type: "Thermal Cycling", name: (h) => `Thermal Cycling −40↔85°C / ${Math.round(h / 2)} cyc`, durations: [48, 96, 120, 200] },
  { type: "Thermal Shock", name: (h) => `Thermal Shock −40↔125°C / ${h * 2} cyc`, durations: [16, 24, 36, 50] },
];

export const PARTS_BY_CATEGORY: Record<ProductCategory, { code: string; parts: string[] }> = {
  Refrigerator: {
    code: "RF",
    parts: ["Main Control PCB", "Door Gasket", "Compressor Relay", "Evaporator Fan Motor", "Defrost Heater", "Ice Maker Module"],
  },
  "Washing Machine": {
    code: "WM",
    parts: ["Drain Pump", "Door Lock Switch", "Inverter Motor Driver", "Water Inlet Valve", "Drum Bearing Housing"],
  },
  "Air Conditioner": {
    code: "AC",
    parts: ["Outdoor Unit PCB", "Cross-flow Fan", "Electronic Expansion Valve", "Indoor Display Panel", "Swing Motor"],
  },
  "Monitor / TV": {
    code: "TV",
    parts: ["LED Backlight Strip", "Power Supply Board", "T-Con Board", "Stand Hinge Assembly"],
  },
  "Microwave Oven": {
    code: "MW",
    parts: ["Magnetron", "Membrane Control Panel", "Door Interlock Switch"],
  },
  "Water Purifier": {
    code: "WP",
    parts: ["UV LED Module", "Flow Sensor", "Solenoid Valve"],
  },
};

export const SUPPLIERS = [
  "Hanbit Components",
  "Seoyeon Precision",
  "Nexa Polymers",
  "Orion Electro-Parts",
  "Daejin Motor Tech",
  "Sunwave Electronics",
  "Kaveri Industries",
  "Pinnacle Thermal Systems",
];

const TH: TestType[] = ["High Temperature", "Low Temperature", "Damp Heat", "Humidity Cycling", "Thermal Cycling"];
const HUMIDITY: TestType[] = ["Damp Heat", "Humidity Cycling"];
const LOW: TestType[] = ["Low Temperature", "Thermal Cycling"];
const HIGH: TestType[] = ["High Temperature"];
const SHOCK: TestType[] = ["Thermal Shock"];

export interface ChamberSpec {
  model: string;
  volumeM3: number;
  bay: string;
  supported: TestType[];
  /** Long-run share of time the chamber is booked (drives synthetic gaps). */
  targetLoad: number;
}

/** 20 chambers across four bays with deliberately varied load levels. */
export const CHAMBER_SPECS: ChamberSpec[] = [
  { model: "Walk-in Temp/Humidity", volumeM3: 12, bay: "Bay A", supported: TH, targetLoad: 0.86 },
  { model: "Walk-in Temp/Humidity", volumeM3: 12, bay: "Bay A", supported: TH, targetLoad: 0.74 },
  { model: "Reach-in Temp/Humidity", volumeM3: 1, bay: "Bay A", supported: TH, targetLoad: 0.38 },
  { model: "Low Temperature −70°C", volumeM3: 2, bay: "Bay A", supported: LOW, targetLoad: 0.7 },
  { model: "Reach-in Temp/Humidity", volumeM3: 1, bay: "Bay A", supported: TH, targetLoad: 0.52 },
  { model: "Thermal Shock 2-Zone", volumeM3: 0.3, bay: "Bay B", supported: SHOCK, targetLoad: 0.34 },
  { model: "Humidity Chamber", volumeM3: 4, bay: "Bay B", supported: HUMIDITY, targetLoad: 0.9 },
  { model: "High Temperature Oven", volumeM3: 1.5, bay: "Bay B", supported: HIGH, targetLoad: 0.6 },
  { model: "Walk-in Temp/Humidity", volumeM3: 16, bay: "Bay B", supported: TH, targetLoad: 0.68 },
  { model: "Reach-in Temp/Humidity", volumeM3: 1, bay: "Bay B", supported: TH, targetLoad: 0.46 },
  { model: "Humidity Chamber", volumeM3: 4, bay: "Bay C", supported: HUMIDITY, targetLoad: 0.82 },
  { model: "Low Temperature −70°C", volumeM3: 2, bay: "Bay C", supported: LOW, targetLoad: 0.64 },
  { model: "Reach-in Temp/Humidity", volumeM3: 1, bay: "Bay C", supported: TH, targetLoad: 0.55 },
  { model: "Walk-in Temp/Humidity", volumeM3: 12, bay: "Bay C", supported: TH, targetLoad: 0.93 },
  { model: "Thermal Shock 2-Zone", volumeM3: 0.3, bay: "Bay C", supported: SHOCK, targetLoad: 0.42 },
  { model: "High Temperature Oven", volumeM3: 1.5, bay: "Bay D", supported: HIGH, targetLoad: 0.62 },
  { model: "Reach-in Temp/Humidity", volumeM3: 1, bay: "Bay D", supported: TH, targetLoad: 0.76 },
  { model: "Humidity Chamber", volumeM3: 4, bay: "Bay D", supported: HUMIDITY, targetLoad: 0.58 },
  { model: "Reach-in Temp/Humidity", volumeM3: 1, bay: "Bay D", supported: TH, targetLoad: 0.27 },
  { model: "Walk-in Temp/Humidity", volumeM3: 16, bay: "Bay D", supported: TH, targetLoad: 0.8 },
];
