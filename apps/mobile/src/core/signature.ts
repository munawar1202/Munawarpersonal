export type Point = { x: number; y: number };
export type Stroke = Point[];

const n = (value: number) => String(Number(value.toFixed(1)));

/** One finger stroke as drawing instructions. A single tap becomes a dot. */
export function strokePath(stroke: Stroke): string {
  if (stroke.length === 0) return '';
  const [first, ...rest] = stroke;
  const tail = rest.length ? rest : [first];
  return `M${n(first.x)} ${n(first.y)}${tail.map((p) => `L${n(p.x)} ${n(p.y)}`).join('')}`;
}

/**
 * The signature as a small picture file. Built only from the numbers of the strokes, so
 * nothing a person could type ends up inside it.
 */
export function signatureSvg(strokes: Stroke[], width: number, height: number): string {
  const size = `${n(width)} ${n(height)}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size}" width="${n(width)}" height="${n(height)}">` +
    `<rect width="100%" height="100%" fill="#fff"/>` +
    `<path d="${strokes.map(strokePath).join('')}" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` +
    `</svg>`
  );
}
