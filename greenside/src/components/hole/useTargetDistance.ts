// R-SHARED-1 (S3) — the dragged-target distance model, ONE implementation for every format. Pure: given the
// measuring origin (the golfer's validated GPS, else the mapped tee), the aim target and the green center, it
// returns origin->target and target->green in yards, and whether the target readout should show (only once the
// golfer has actually dragged it off the green). The club recommendation then keys off the target distance
// when one is set, otherwise the green-center distance.
import { useMemo } from "react";
import distance from "@turf/distance";
import { point } from "@turf/helpers";

export type LL = [number, number]; // [lon, lat]
export const ydsBetween = (a: LL, b: LL) => Math.round(distance(point(a), point(b), { units: "kilometers" }) * 1093.6133);

export interface TargetDistances { toTarget: number | null; targetToGreen: number | null; show: boolean; }
export function targetDistances(origin: LL | null, target: LL | null, green: LL | null, capture = false): TargetDistances {
  const toTarget = target && origin ? ydsBetween(origin, target) : null;
  const targetToGreen = target && green ? ydsBetween(target, green) : null;
  const show = !capture && target != null && targetToGreen != null && targetToGreen > 12;
  return { toTarget, targetToGreen, show };
}
// Which distance the club recommendation should use: the target when the golfer is aiming, else the center.
export function recommendationDistance(t: TargetDistances, center: number | null): number | null {
  return t.show && t.toTarget != null ? t.toTarget : center;
}
export function useTargetDistance(origin: LL | null, target: LL | null, green: LL | null, capture = false): TargetDistances {
  return useMemo(() => targetDistances(origin, target, green, capture),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [origin?.[0], origin?.[1], target?.[0], target?.[1], green?.[0], green?.[1], capture]);
}
