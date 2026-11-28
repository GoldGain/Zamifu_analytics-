/** Pure, server-authoritative signature matching. No images or arbitrary SVG input. */
export interface Point { x: number; y: number; t?: number }
export type Stroke = Point[];
export type Strokes = Stroke[];
export interface SignatureTemplate {
  version: 1;
  strokes: { points: { x: number; y: number }[]; length: number }[];
  aspect: number;
}
export const SIGNATURE_THRESHOLD = 0.78;
export const MAX_SIGNATURE_POINTS = 5000;
const SAMPLES_PER_STROKE = 32;

export class SignatureError extends Error {
  constructor(message: string, public code = "INVALID_SIGNATURE") { super(message); }
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = (points: Point[]) => points.slice(1).reduce((sum, p, i) => sum + distance(p, points[i]), 0);

/** Validate before hashing/resampling. Reject non-finite input and dot/straight-line templates. */
export function validateStrokes(input: unknown): Strokes {
  if (!Array.isArray(input) || !input.length || input.length > 32) {
    throw new SignatureError("Draw a complete signature with at most 32 strokes.");
  }
  let total = 0;
  const strokes: Strokes = input.map((stroke: unknown) => {
    if (!Array.isArray(stroke) || stroke.length < 2) throw new SignatureError("Empty or single-point strokes are not a signature.");
    total += stroke.length;
    if (total > MAX_SIGNATURE_POINTS) throw new SignatureError("Signature has too many points.");
    const points = stroke.map((p: unknown) => {
      if (!p || typeof p !== "object") throw new SignatureError("Invalid signature point.");
      const point = p as Point;
      if (typeof point.x !== "number" || typeof point.y !== "number" ||
        !Number.isFinite(point.x) || !Number.isFinite(point.y) || Math.abs(point.x) > 100000 || Math.abs(point.y) > 100000 ||
        (point.t !== undefined && (typeof point.t !== "number" || !Number.isFinite(point.t) || point.t < 0))) {
        throw new SignatureError("Signature points must be finite canvas coordinates.");
      }
      return { x: point.x, y: point.y, ...(point.t === undefined ? {} : { t: point.t }) };
    });
    if (lengthOf(points) < 1) throw new SignatureError("A stationary dot is not a signature.", "TRIVIAL_SIGNATURE");
    return points;
  });
  const all = strokes.flat();
  if (all.length < 12) throw new SignatureError("Draw a complete signature, not a dot or line.", "TRIVIAL_SIGNATURE");
  const xs = all.map(p => p.x), ys = all.map(p => p.y);
  const width = Math.max(...xs) - Math.min(...xs), height = Math.max(...ys) - Math.min(...ys);
  const span = Math.max(width, height), pathLength = strokes.reduce((sum, s) => sum + lengthOf(s), 0);
  const meanX = xs.reduce((a, b) => a + b, 0) / all.length, meanY = ys.reduce((a, b) => a + b, 0) / all.length;
  let xx = 0, yy = 0, xy = 0;
  for (const p of all) { xx += (p.x - meanX) ** 2; yy += (p.y - meanY) ** 2; xy += (p.x - meanX) * (p.y - meanY); }
  const trace = xx + yy, discriminant = Math.sqrt(Math.max(0, (xx - yy) ** 2 + 4 * xy ** 2));
  const minorRatio = trace > 0 ? (trace - discriminant) / (2 * trace) : 0;
  if (span < 20 || Math.min(width, height) / span < 0.08 || pathLength < 40 || pathLength / span < 1.25 || minorRatio < 0.004) {
    throw new SignatureError("A dot or simple straight line is not a valid signature.", "TRIVIAL_SIGNATURE");
  }
  return strokes;
}

/** Arc-length resampling, not timing/sample-count matching; translation and uniform scale invariant. */
function resample(points: Point[]): { x: number; y: number }[] {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + distance(points[i - 1], points[i]));
  const length = cumulative[cumulative.length - 1];
  let segment = 1;
  return Array.from({ length: SAMPLES_PER_STROKE }, (_, i) => {
    const target = length * i / (SAMPLES_PER_STROKE - 1);
    while (segment < points.length - 1 && cumulative[segment] < target) segment++;
    const a = points[segment - 1], b = points[segment];
    const d = cumulative[segment] - cumulative[segment - 1];
    const f = d > 0 ? (target - cumulative[segment - 1]) / d : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  });
}

export function normalizeSignature(input: unknown): SignatureTemplate {
  const strokes = validateStrokes(input), all = strokes.flat();
  const minX = Math.min(...all.map(p => p.x)), minY = Math.min(...all.map(p => p.y));
  const width = Math.max(...all.map(p => p.x)) - minX, height = Math.max(...all.map(p => p.y)) - minY;
  const scale = Math.max(width, height);
  return {
    version: 1,
    aspect: width / height,
    strokes: strokes.map(s => {
      const normalized = s.map(p => ({ x: (p.x - minX) / scale, y: (p.y - minY) / scale }));
      return { points: resample(normalized), length: lengthOf(normalized) };
    }),
  };
}

/** Order and pen direction are intentional: reordered/reversed strokes do not get a free match. */
export function signatureScore(reference: SignatureTemplate, candidate: SignatureTemplate): number {
  if (reference.version !== 1 || candidate.version !== 1 || reference.strokes.length !== candidate.strokes.length) return 0;
  let pointError = 0, direction = 0, pointCount = 0, directions = 0;
  let lengthError = 0;
  for (let s = 0; s < reference.strokes.length; s++) {
    const a = reference.strokes[s], b = candidate.strokes[s];
    if (a.points.length !== SAMPLES_PER_STROKE || b.points.length !== SAMPLES_PER_STROKE) return 0;
    lengthError += Math.abs(a.length - b.length) / Math.max(a.length, b.length, 0.001);
    for (let i = 0; i < a.points.length; i++) {
      pointError += distance(a.points[i], b.points[i]); pointCount++;
      if (!i) continue;
      const ax = a.points[i].x - a.points[i - 1].x, ay = a.points[i].y - a.points[i - 1].y;
      const bx = b.points[i].x - b.points[i - 1].x, by = b.points[i].y - b.points[i - 1].y;
      const norm = Math.hypot(ax, ay) * Math.hypot(bx, by);
      if (norm > 1e-10) { direction += (1 + Math.max(-1, Math.min(1, (ax * bx + ay * by) / norm))) / 2; directions++; }
    }
  }
  const shape = Math.exp(-6 * pointError / Math.max(pointCount, 1));
  const directionScore = directions ? direction / directions : 0;
  const strokeScore = Math.max(0, 1 - lengthError / reference.strokes.length);
  const aspectPenalty = Math.exp(-0.3 * Math.abs(Math.log(reference.aspect / candidate.aspect)));
  return Math.max(0, Math.min(1, (0.62 * shape + 0.25 * directionScore + 0.13 * strokeScore) * aspectPenalty));
}

/** Ignore client timestamps: changing only t must not bypass exact raw replay detection. */
export async function signatureHash(input: unknown): Promise<string> {
  const strokes = validateStrokes(input);
  const canonical = JSON.stringify(strokes.map(s => s.map(p => [p.x, p.y])));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

export function assertFreshSignature(hash: string, enrolledHash: string | null, lastHash: string | null): void {
  if (hash === enrolledHash || hash === lastHash) throw new SignatureError("Draw your signature again; a saved signature cannot be replayed.", "SIGNATURE_REPLAY");
}

/** SVG is generated solely from validated/resampled numeric vectors, never from client markup. */
export function signatureSvg(template: SignatureTemplate): string {
  const paths = template.strokes.map(s => {
    const d = s.points.map((p, i) => `${i ? "L" : "M"}${(12 + p.x * 576).toFixed(2)} ${(12 + p.y * 576).toFixed(2)}`).join(" ");
    return `<path d="${d}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><rect width="600" height="600" fill="white"/><g fill="none" stroke="#14213d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`;
}
