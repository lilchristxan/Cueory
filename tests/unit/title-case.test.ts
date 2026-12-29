import { describe, expect, it } from 'vitest';
import { objectiveSentence, titleCase } from '../../src/lib/title-case';

describe('curriculum display case', () => {
  it('puts names in Title Case and keeps acronyms and small words', () => {
    expect(titleCase('body basics and nursing language')).toBe('Body Basics and Nursing Language');
    expect(titleCase('IV fluids and electrolyte replacement (application and safety)')).toBe('IV Fluids and Electrolyte Replacement (Application and Safety)');
    expect(titleCase('acid-base reasoning')).toBe('Acid-Base Reasoning');
    expect(titleCase('check pH and ECG')).toBe('Check pH and ECG');
  });
  it('writes objectives as sentences with a closing period', () => {
    expect(objectiveSentence('explain why the body keeps conditions steady (homeostasis)')).toBe('Explain why the body keeps conditions steady (homeostasis).');
    expect(objectiveSentence('Already done.')).toBe('Already done.');
  });
});
