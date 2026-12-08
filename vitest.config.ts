import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
    // Full-society simulations legitimately run 10-30 s; the default 5 s
    // timeout flakes the moment the machine is busy running them in parallel.
    testTimeout: 60000,
    // One simulation file at a time: these tests each drive thousands of ticks,
    // and parallel workers starve each other past the timeout on slower machines.
    fileParallelism: false,
  },
});
