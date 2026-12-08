import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SimEngine } from '../src/simulation/simEngine.ts';

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTsFiles(full, out);
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('Strict Simulation Determinism & Code Hygiene', () => {
  it('produces byte-identical serialized state after 10,000 ticks with a fixed seed', () => {
    const seed = 149207;
    const simA = new SimEngine(seed);
    const simB = new SimEngine(seed);

    for (let i = 0; i < 10_000; i++) {
      simA.step();
      simB.step();
    }

    expect(simA.tick).toBe(10_000);
    expect(simB.tick).toBe(10_000);
    expect(simA.computeDeterminismChecksum()).toBe(simB.computeDeterminismChecksum());

    const jsonA = JSON.stringify(simA.serialize());
    const jsonB = JSON.stringify(simB.serialize());
    expect(jsonA).toBe(jsonB);
  }, 45_000);

  it('maintains byte-identical continuation across serialize -> deserialize round-trip', () => {
    const simA = new SimEngine(77123);
    for (let i = 0; i < 1200; i++) simA.step();

    const saved = simA.serialize();
    const simB = new SimEngine(999);
    simB.deserialize(saved);

    for (let i = 0; i < 800; i++) {
      simA.step();
      simB.step();
    }

    const serA = simA.serialize();
    const serB = simB.serialize();
    const diffKeys = (Object.keys(serA) as Array<keyof typeof serA>).filter((k) => serA[k] !== serB[k]);
    expect(diffKeys).toEqual([]);
    expect(simA.computeDeterminismChecksum()).toBe(simB.computeDeterminismChecksum());
    expect(JSON.stringify(serA)).toBe(JSON.stringify(serB));
  }, 15_000);

  it('contains zero Math.random() calls and zero explicit any types across src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = collectTsFiles(srcRoot);
    expect(files.length).toBeGreaterThan(20);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Math.random found in ${file}`).not.toMatch(/\bMath\.random\s*\(/);
      expect(content, `explicit any type found in ${file}`).not.toMatch(/:\s*any\b|\bas\s+any\b|<any>/);
    }
  });
});
