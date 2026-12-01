import { MAX_FUEL, MAX_STATION_PURCHASE, REFUEL_STOP_SECONDS, REFUEL_THRESHOLD, RESOURCE_UNIT } from '../../config';

// =============================================================================
// Fixed-Route Refuelling DP — Alishba (Milestone 4)
// =============================================================================
// Finds the minimum total refuelling stop-time for a racer following a fixed route
// with a known sequence of fuel stations along the way.
//
// The route is broken into legs:
//   start → station[0] → station[1] → … → station[n-1] → finish
//
// State: dp[station][fuel] = minimum stop-time to reach `station` with exactly
//         `fuel` discrete units of fuel remaining.
//
// Fuel states and purchase amounts are stored as tenths (RESOURCE_UNIT = 10)
// to allow integer arithmetic while keeping sub-unit granularity.
//
// Refuelling rules (same as the race engine):
//   • A racer may only buy fuel when below 25% capacity (REFUEL_THRESHOLD).
//   • At most MAX_STATION_PURCHASE units may be bought per stop.
//   • Each fuel stop costs REFUEL_STOP_SECONDS seconds of standing time.
//
// Time:  O(stations × capacity × maxBuy)
// Space: O(stations × capacity)
// =============================================================================

export interface RefuellingPlan {
  minStopTime: number;    // total seconds spent stationary at fuel stations
  buyAmounts:  number[];  // discrete units purchased at each station (index = station order)
  feasible:    boolean;   // false if the finish is unreachable with any fuelling strategy
}

/**
 * Compute the cheapest (minimum stop-time) fuelling plan for a fixed route.
 *
 * @param stationCount  - Number of fuel stations along the route (≥ 0).
 * @param legFuelCosts  - Discrete fuel cost for each leg (length = stationCount + 1).
 * @param startFuel     - Discrete fuel units at the start of the route.
 */
export function refuellingDP(
  stationCount: number,
  legFuelCosts: readonly number[],
  startFuel:    number,
): RefuellingPlan {

  const capacity = MAX_FUEL * RESOURCE_UNIT;         // maximum tank size (discrete units)
  const maxBuy   = MAX_STATION_PURCHASE * RESOURCE_UNIT;  // per-stop purchase cap

  // --- Input validation ---
  if (
    !Number.isSafeInteger(stationCount) || stationCount < 0 ||
    legFuelCosts.length !== stationCount + 1 ||
    !Number.isSafeInteger(startFuel) || startFuel < 0 || startFuel > capacity ||
    legFuelCosts.some((cost) => !Number.isSafeInteger(cost) || cost < 0)
  ) {
    throw new Error('Invalid discrete refuelling states or leg count.');
  }

  // Helper: return a plan that marks the route as infeasible
  const impossible = (): RefuellingPlan => ({
    feasible:    false,
    minStopTime: 0,
    buyAmounts:  new Array(stationCount).fill(0),
  });

  // --- Edge case: no stations — just check if we can reach the finish directly ---
  if (!stationCount) {
    return { feasible: startFuel >= legFuelCosts[0], minStopTime: 0, buyAmounts: [] };
  }

  // --- Check if we have enough fuel to reach even the first station ---
  const arrival = startFuel - legFuelCosts[0];
  if (arrival < 0) return impossible();

  // --- Build the DP table ---
  // dp[s][f]      = minimum stop-time to arrive at station s with f fuel units
  // choices[s][f] = how many units were purchased when entering state (s, f)
  const dp      = Array.from({ length: stationCount + 1 }, () => new Array<number>(capacity + 1).fill(Infinity));
  const choices = Array.from({ length: stationCount + 1 }, () => new Array<number>(capacity + 1).fill(-1));

  // Seed: we arrive at "station 0" (pre-first-station checkpoint) with `arrival` fuel, 0 stop-time
  dp[0][arrival] = 0;

  // Fill the table station by station
  for (let station = 0; station < stationCount; station++) {
    for (let fuel = 0; fuel <= capacity; fuel++) {

      // Skip unreachable states
      if (!Number.isFinite(dp[station][fuel])) continue;

      // How much fuel can we buy here? Only allowed if below 25% capacity.
      const purchaseCap = fuel < capacity * REFUEL_THRESHOLD
        ? Math.min(capacity - fuel, maxBuy)
        : 0;

      // Try every possible purchase amount (including 0 = no stop)
      for (let buy = 0; buy <= purchaseCap; buy++) {
        const fuelAfterLeg = fuel + buy - legFuelCosts[station + 1];

        // Cannot go negative on fuel
        if (fuelAfterLeg < 0) continue;

        // A non-zero purchase costs REFUEL_STOP_SECONDS additional seconds
        const stopTime = dp[station][fuel] + (buy > 0 ? REFUEL_STOP_SECONDS : 0);

        // Keep the cheapest (minimum stop-time) way to reach the next state
        if (stopTime < dp[station + 1][fuelAfterLeg]) {
          dp[station + 1][fuelAfterLeg]      = stopTime;
          choices[station + 1][fuelAfterLeg] = buy;
        }
      }
    }
  }

  // --- Find the terminal state with the minimum total stop-time ---
  let terminal = -1;
  let bestTime = Infinity;

  for (let fuel = 0; fuel <= capacity; fuel++) {
    if (dp[stationCount][fuel] < bestTime) {
      terminal = fuel;
      bestTime = dp[stationCount][fuel];
    }
  }

  if (terminal < 0) return impossible();

  // --- Backtrack through `choices` to reconstruct purchase amounts ---
  const buyAmounts = new Array<number>(stationCount).fill(0);

  for (let station = stationCount; station > 0; station--) {
    const buy               = choices[station][terminal];
    buyAmounts[station - 1] = buy;
    terminal               += legFuelCosts[station] - buy;   // undo the leg transition
  }

  return { feasible: true, minStopTime: bestTime, buyAmounts };
}
