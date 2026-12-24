import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('ScratchBoardStep preserves a unit picked before hydration', () => {
  it('uses an uncontrolled select with unitRef and defaultValue, matching #1576', () => {
    const src = readFileSync(new URL('../../src/islands/ScratchBoardStep.tsx', import.meta.url), 'utf8');
    expect(src).toContain('unitRef = useRef<HTMLSelectElement>(null)');
    expect(src).toContain('ref={unitRef}');
    expect(src).toContain('defaultValue={initialUnit}');
    expect(src).toContain("unit: unitRef.current?.value ?? ''");
    expect(src).not.toContain('value={unit}');
  });
});
