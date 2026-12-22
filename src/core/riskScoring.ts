import type { BloodPressure } from './vitals.js';

export type BloodPressureScore = 0 | 1 | 2 | 3;
export type TemperatureScore = 0 | 1 | 2;
export type AgeScore = 0 | 1 | 2;

export const BLOOD_PRESSURE_STAGE = {
  NORMAL: 0,
  ELEVATED: 1,
  STAGE_1: 2,
  STAGE_2: 3,
} as const satisfies Record<string, BloodPressureScore>;

export const TEMPERATURE_F = {
  LOW_FEVER_MIN: 99.6,
  HIGH_FEVER_MIN: 101.0,
} as const;

export const AGE_YEARS = {
  MIDDLE_MIN: 40,
  MIDDLE_MAX: 65,
} as const;

function systolicStage(systolic: number): BloodPressureScore {
  if (systolic >= 140) return BLOOD_PRESSURE_STAGE.STAGE_2;
  if (systolic >= 130) return BLOOD_PRESSURE_STAGE.STAGE_1;
  if (systolic >= 120) return BLOOD_PRESSURE_STAGE.ELEVATED;
  return BLOOD_PRESSURE_STAGE.NORMAL;
}

function diastolicStage(diastolic: number): BloodPressureScore {
  if (diastolic >= 90) return BLOOD_PRESSURE_STAGE.STAGE_2;
  if (diastolic >= 80) return BLOOD_PRESSURE_STAGE.STAGE_1;
  return BLOOD_PRESSURE_STAGE.NORMAL;
}

export function scoreBloodPressure({ systolic, diastolic }: BloodPressure): BloodPressureScore {
  return Math.max(systolicStage(systolic), diastolicStage(diastolic)) as BloodPressureScore;
}

export function scoreTemperature(temperatureF: number): TemperatureScore {
  if (temperatureF >= TEMPERATURE_F.HIGH_FEVER_MIN) return 2;
  if (temperatureF >= TEMPERATURE_F.LOW_FEVER_MIN) return 1;
  return 0;
}

export function scoreAge(ageYears: number): AgeScore {
  if (ageYears > AGE_YEARS.MIDDLE_MAX) return 2;
  if (ageYears >= AGE_YEARS.MIDDLE_MIN) return 1;
  return 0;
}

export function isFever(temperatureF: number): boolean {
  return temperatureF >= TEMPERATURE_F.LOW_FEVER_MIN;
}
