/**
 * Deterministic spatial hash grid for fast O(1) neighbor queries in simulation ticks.
 */

export class SpatialGrid {
  private readonly cellSize: number;
  private readonly buckets = new Map<number, number[]>();

  constructor(cellSize = 4) {
    this.cellSize = cellSize;
  }

  private hashCell(cx: number, cy: number): number {
    // Pack signed 16-bit coordinates into a 32-bit integer key
    return ((cx & 0xffff) << 16) | (cy & 0xffff);
  }

  clear(): void {
    this.buckets.clear();
  }

  insert(id: number, x: number, y: number): void {
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    const key = this.hashCell(cx, cy);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    bucket.push(id);
  }

  queryRadius(x: number, y: number, radius: number, outIds: number[]): number[] {
    outIds.length = 0;
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCy = Math.floor((y - radius) / this.cellSize);
    const maxCy = Math.floor((y + radius) / this.cellSize);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this.hashCell(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const id = bucket[i];
          if (id !== undefined) outIds.push(id);
        }
      }
    }
    return outIds;
  }
}
