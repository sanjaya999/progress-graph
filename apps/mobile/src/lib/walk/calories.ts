/**
 * Estimated walking calorie loss using the ACSM Metabolic Walking Equation.
 *
 * Reference:
 *   American College of Sports Medicine (ACSM), "ACSM's Guidelines for Exercise
 *   Testing and Prescription", 11th ed. (2021), Walking metabolic equation:
 *     Gross VO2 (mL/kg/min) = 3.5 + 0.1 * S + 1.8 * S * G
 *   where:
 *     S = horizontal walking speed in m/min (valid ~50–134 m/min, i.e. 3–8 km/h)
 *     G = fractional grade (rise / run, clamped to [0, 0.25] for uphill effort)
 *
 * Choice — NET (active) calories:
 *   We subtract the resting component (3.5 mL/kg/min) so the number reflects
 *   *additional* energy burned by walking rather than resting metabolic rate
 *   already accounted for in Nutrition's daily maintenance target:
 *     Net VO2 (mL/kg/min) = 0.1 * S + 1.8 * S * G
 *     kcal/min = (Net VO2 * weightKg) / 200   (using 5 kcal per L O2)
 *
 * Both functions return `null` when `weightKg` is missing or non-positive so
 * the UI asks for body weight instead of silently guessing.
 */

const MAX_WALK_SPEED_M_PER_MIN = 150; // 9 km/h upper clamp for walking equation
const MAX_GRADE = 0.25; // 25% incline clamp
/** Typical adult walking stride length (m) for non-walk step estimates. */
const DEFAULT_STRIDE_M = 0.74;

/**
 * Estimates net (active) calories burned during a walk from distance, moving
 * duration, elevation gain and body weight.
 */
export function estimateWalkCalories(params: {
  distanceM: number;
  movingMs: number;
  elevationGainM: number;
  weightKg: number | null;
}): number | null {
  const { distanceM, movingMs, elevationGainM, weightKg } = params;
  if (weightKg === null || !(weightKg > 0 && weightKg < 400)) return null;
  if (!(distanceM > 0) || !(movingMs > 0)) return 0;

  const movingMin = movingMs / 60_000;
  const speedMPerMin = Math.min(MAX_WALK_SPEED_M_PER_MIN, distanceM / movingMin);
  const grade = Math.max(0, Math.min(MAX_GRADE, Math.max(0, elevationGainM) / distanceM));

  // Net VO2 (mL/kg/min) = 0.1 * S + 1.8 * S * G
  const netVo2 = 0.1 * speedMPerMin + 1.8 * speedMPerMin * grade;
  const kcalPerMin = (netVo2 * weightKg) / 200;
  return Math.max(0, Math.round(kcalPerMin * movingMin));
}

/**
 * Estimates net (active) calories burned from steps taken outside recorded walks.
 * Uses the flat ACSM net walking term (0.1 * S * movingMin = 0.1 * distanceM):
 *   Net O2 (mL/kg) = 0.1 * steps * strideM
 *   kcal = (0.1 * steps * strideM * weightKg) / 200 = 0.0005 * strideM * weightKg * steps
 * Notice speed cancels out for flat walking — total net energy depends only on
 * distance covered and body mass (~26 kcal per 1,000 steps at 70 kg).
 */
export function estimateStepCalories(steps: number, weightKg: number | null): number | null {
  if (weightKg === null || !(weightKg > 0 && weightKg < 400)) return null;
  if (!(steps > 0)) return 0;
  const distanceM = steps * DEFAULT_STRIDE_M;
  const kcal = (0.1 * distanceM * weightKg) / 200;
  return Math.max(0, Math.round(kcal));
}
