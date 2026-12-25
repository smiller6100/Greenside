// Mapping workspace — a hole's centreline stays attached to the tee and green it was drawn between.
// Placing the green draws the line tee -> green. When the tee or the green centre is then MOVED (tapped again with
// its tool, or dragged by its handle), the end of the line that sat on it moves with it. An end that was drawn
// somewhere else (a centreline that starts at the back tee box while the tee marker sits on another tee) is left
// where the mapper put it. Pure; points are [lat, lng].
export type EndPt = [number, number];
type Ends = { tee?: EndPt | null; greenC?: EndPt | null; line: EndPt[] };
const SAME = 1.5e-5; // about 1.5 m: the same point after a round trip through storage (5 decimals)
export const samePoint = (a?: EndPt | null, b?: EndPt | null): boolean => !!a && !!b && Math.abs(a[0] - b[0]) <= SAME && Math.abs(a[1] - b[1]) <= SAME;
export function moveTee<T extends Ends>(h: T, to: EndPt): T {
  const line = h.line.length >= 2 ? (samePoint(h.line[0], h.tee) ? [to, ...h.line.slice(1)] : h.line) : h.greenC ? [to, h.greenC] : h.line;
  return { ...h, tee: to, line };
}
export function moveGreenC<T extends Ends>(h: T, to: EndPt): T {
  const line = h.line.length >= 2 ? (samePoint(h.line[h.line.length - 1], h.greenC) ? [...h.line.slice(0, -1), to] : h.line) : h.tee ? [h.tee, to] : h.line;
  return { ...h, greenC: to, line };
}
