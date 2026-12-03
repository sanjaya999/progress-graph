import { describe, expect, it } from 'vitest';
import {
  formatSliderValue, nudgeValue, parseSliderValue, REPS_SLIDER, sliderFill, sliderMax, sliderPosition, WEIGHT_SLIDER,
} from './slider-math';

const kg = WEIGHT_SLIDER.kg;
const lb = WEIGHT_SLIDER.lb;

describe('gym set slider math', () => {
  it('uses unit-specific ranges and steps', () => {
    expect(kg).toMatchObject({ min: 0, max: 250, step: 2.5, nudge: 2.5 });
    expect(lb).toMatchObject({ min: 0, max: 550, step: 5, nudge: 5 });
    expect(REPS_SLIDER).toMatchObject({ min: 1, max: 30, step: 1, nudge: 1 });
  });

  it('expands the max to fit heavier typed values, snapped to the step grid', () => {
    expect(sliderMax(kg, 100)).toBe(250);
    expect(sliderMax(kg, 300)).toBe(300);
    expect(sliderMax(kg, 301)).toBe(302.5);
    expect(sliderMax(lb, 603)).toBe(605);
    expect(sliderMax(REPS_SLIDER, 50)).toBe(50);
    expect(sliderMax(REPS_SLIDER, null)).toBe(30);
  });

  it('clamps the thumb and fill into range', () => {
    expect(sliderPosition(REPS_SLIDER, null)).toBe(1);
    expect(sliderPosition(REPS_SLIDER, 0)).toBe(1);
    expect(sliderPosition(kg, 300)).toBe(300);
    expect(sliderFill(kg, 125)).toBe(50);
    expect(sliderFill(kg, 300)).toBe(100);
    expect(sliderFill(kg, null)).toBe(0);
  });

  it('nudges without float noise and never below the minimum', () => {
    expect(nudgeValue(kg, 60, 1)).toBe('62.5');
    expect(nudgeValue(kg, 0.1 + 0.2, 1)).toBe('2.8');
    expect(nudgeValue(kg, 1, -1)).toBe('0');
    expect(nudgeValue(kg, null, 1)).toBe('2.5');
    expect(nudgeValue(lb, 135, -1)).toBe('130');
    expect(nudgeValue(REPS_SLIDER, null, 1)).toBe('1');
    expect(nudgeValue(REPS_SLIDER, 1, -1)).toBe('1');
    expect(nudgeValue(REPS_SLIDER, 8, 1)).toBe('9');
  });

  it('parses and formats typed values', () => {
    expect(parseSliderValue('')).toBeNull();
    expect(parseSliderValue('  ')).toBeNull();
    expect(parseSliderValue('abc')).toBeNull();
    expect(parseSliderValue('82.5')).toBe(82.5);
    expect(formatSliderValue(62.50000001)).toBe('62.5');
    expect(formatSliderValue(100)).toBe('100');
  });
});
