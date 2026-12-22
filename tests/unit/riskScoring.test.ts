import { describe, expect, it } from 'vitest';
import { isFever, scoreAge, scoreBloodPressure, scoreTemperature } from '../../src/core/riskScoring.js';

const bp = (systolic: number, diastolic: number) => ({ systolic, diastolic });

describe('scoreBloodPressure - boundaries of each stage', () => {
  it.each([
    [119, 79, 0],
    [90, 60, 0],
    [120, 79, 1],
    [129, 79, 1],
    [130, 70, 2],
    [139, 70, 2],
    [110, 80, 2],
    [110, 89, 2],
    [139, 89, 2],
    [140, 70, 3],
    [110, 90, 3],
    [200, 120, 3],
  ])('%i/%i -> %i', (systolic, diastolic, expected) => {
    expect(scoreBloodPressure(bp(systolic, diastolic))).toBe(expected);
  });
});

describe('scoreBloodPressure - systolic and diastolic in different stages uses the higher stage', () => {
  it.each([
    ['elevated systolic + stage 1 diastolic', 125, 85, 2],
    ['normal systolic + stage 1 diastolic', 115, 82, 2],
    ['normal systolic + stage 2 diastolic', 115, 95, 3],
    ['stage 1 systolic + stage 2 diastolic', 135, 92, 3],
    ['stage 2 systolic + normal diastolic', 145, 70, 3],
    ['elevated systolic + diastolic exactly 80 is NOT elevated', 128, 80, 2],
  ])('%s (%i/%i -> %i)', (_label, systolic, diastolic, expected) => {
    expect(scoreBloodPressure(bp(systolic, diastolic))).toBe(expected);
  });
});

describe('scoreTemperature', () => {
  it.each([
    [96.0, 0],
    [99.5, 0],
    [99.55, 0],
    [99.6, 1],
    [100.9, 1],
    [100.95, 1],
    [101.0, 2],
    [104.1, 2],
  ])('%f°F -> %i', (temperature, expected) => {
    expect(scoreTemperature(temperature)).toBe(expected);
  });
});

describe('isFever', () => {
  it.each([
    [99.5, false],
    [99.59, false],
    [99.6, true],
    [101.8, true],
  ])('%f°F -> %s', (temperature, expected) => {
    expect(isFever(temperature)).toBe(expected);
  });
});

describe('scoreAge', () => {
  it.each([
    [0, 0],
    [39, 0],
    [39.9, 0],
    [40, 1],
    [65, 1],
    [65.5, 2],
    [66, 2],
    [95, 2],
  ])('%f years -> %i', (age, expected) => {
    expect(scoreAge(age)).toBe(expected);
  });
});
