export type Size = { width: number; height: number; depth: number; weight: number };
export type Product = Size & { sku: string; quantity: number };
type Placement = Size & { sku: string; x: number; y: number; z: number };
const box = { width: 600, depth: 400, height: 400, weight: 20000 };

export function valid(items: Placement[]) {
  return (
    items.reduce((sum, p) => sum + p.weight, 0) <= box.weight &&
    items.every(
      (p, i) =>
        p.x >= 0 &&
        p.y >= 0 &&
        p.z >= 0 &&
        p.x + p.width <= box.width &&
        p.y + p.depth <= box.depth &&
        p.z + p.height <= box.height &&
        items
          .slice(0, i)
          .every(
            (q) =>
              p.x >= q.x + q.width ||
              q.x >= p.x + p.width ||
              p.y >= q.y + q.depth ||
              q.y >= p.y + p.depth ||
              p.z >= q.z + q.height ||
              q.z >= p.z + p.height,
          ),
    )
  );
}

// Conservative shelf packing. Keep products upright and start a new carton when a shelf fills.
export function packBoxes(products: Product[]) {
  const boxes: Placement[][] = [];
  const volume = (p: Product) => p.width * p.depth * p.height;
  let x = 0,
    y = 0,
    depth = 0,
    weight = 0;
  for (const product of [...products].sort((a, b) => volume(b) - volume(a))) {
    const { quantity, ...unit } = product;
    if (unit.width > box.width || unit.depth > box.depth || unit.height > box.height || unit.weight > box.weight)
      return null;
    for (let n = 0; n < quantity; n++) {
      if (x + unit.width > box.width) {
        x = 0;
        y += depth;
        depth = 0;
      }
      if (!boxes.length || y + unit.depth > box.depth || weight + unit.weight > box.weight) {
        boxes.push([]);
        x = y = depth = weight = 0;
      }
      boxes.at(-1)!.push({ ...unit, x, y, z: 0 });
      x += unit.width;
      depth = Math.max(depth, unit.depth);
      weight += unit.weight;
    }
  }
  return boxes.every(valid) ? boxes : null;
}
