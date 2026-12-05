"""Choose resources with exact 0/1 knapsack DP or a ratio-greedy baseline."""

from .common import (
    Recorder, FUEL_CAPACITY, FUEL_SCALE, REFUEL_LIMIT, REFUEL_SECONDS,
    compare_values,
    validate_integer,
    validate_list,
    validate_number,
)
from .ranking import merge_sort


MAX_TABLE_CELLS = 2_000_000


def refueling_dp(leg_costs, starting_fuel, recorder=None):
    """Optional fixed-route DP in tenths; no purchase at start/destination.

    dp[station,fuel] is minimum stop time on arrival. Each transition buys
    0..min(400,1000-fuel), consumes the next leg, and reconstructs purchases.
    All listed intermediate stops must be available stations. Player purchases
    have no 25% trigger. O(m*C*maxBuy) time and O(m*C) reconstruction storage.
    """
    recorder = recorder or Recorder()
    costs=validate_list(leg_costs,'leg costs',100)
    for cost in costs:validate_integer(cost,'leg fuel',0,10000)
    fuel=validate_integer(starting_fuel,'starting fuel',0,FUEL_CAPACITY * FUEL_SCALE)
    if not costs:raise ValueError('Include the initial/final route leg.')
    impossible={'feasible':False,'minStopTime':0,'buyAmounts':[0]*(len(costs)-1)}
    if costs[0]>fuel:return impossible
    states={fuel-costs[0]:0};parents=[]
    for cost in costs[1:]:
        next_states={};previous={}
        for current,time in states.items():
            for buy in range(min(REFUEL_LIMIT * FUEL_SCALE,FUEL_CAPACITY * FUEL_SCALE-current)+1):
                recorder.count('states')
                remaining=current+buy-cost
                if remaining<0:continue
                candidate=time+(REFUEL_SECONDS if buy else 0)
                if candidate<next_states.get(remaining,float('inf')):
                    next_states[remaining]=candidate;previous[remaining]=(current,buy)
        parents.append(previous);states=next_states
        if not states:return impossible
    final=min(states,key=lambda current:(states[current],current))
    time=states[final];purchases=[]
    for previous in reversed(parents):
        final,buy=previous[final];purchases.append(buy)
    purchases.reverse()
    return {'feasible':True,'minStopTime':time,'buyAmounts':purchases}


def validate_items(items):
    """Copy items and normalize integer costs before using them as table indexes."""
    result = []
    used_ids = set()

    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Each resource item must be an object.")

        item_id = item.get("id")
        if not isinstance(item_id, str) or not item_id or item_id in used_ids:
            raise ValueError("Resource items require unique nonempty string IDs.")

        used_ids.add(item_id)
        cost = validate_integer(item.get("cost"), "item cost")
        benefit = validate_number(item.get("benefit"), "item benefit")
        result.append({"id": item_id, "cost": cost, "benefit": benefit})

    return result


def choose_with_dp(items, budget, recorder):
    """table[i][b] is the best benefit from the first i items with budget b."""
    table = []
    for _ in range(len(items) + 1):
        table.append([0] * (budget + 1))

    for item_count, item in enumerate(items, start=1):
        for available_budget in range(budget + 1):
            # First try skipping this item.
            best_benefit = table[item_count - 1][available_budget]
            recorder.count("states")
            recorder.count("comparisons")

            # Then try taking it once, using only the previous row.
            if item["cost"] <= available_budget:
                remaining_budget = available_budget - item["cost"]
                benefit_with_item = (
                    table[item_count - 1][remaining_budget] + item["benefit"]
                )
                best_benefit = max(best_benefit, benefit_with_item)

            table[item_count][available_budget] = best_benefit

        recorder.record_step(
            "choose", itemIndex=item_count, values=list(table[item_count])
        )

    # A changed value between rows tells us that the item was selected.
    selected_ids = []
    remaining_budget = budget
    for item_count in range(len(items), 0, -1):
        if (
            table[item_count][remaining_budget]
            != table[item_count - 1][remaining_budget]
        ):
            item = items[item_count - 1]
            selected_ids.append(item["id"])
            remaining_budget -= item["cost"]

    selected_ids.reverse()
    total_cost = budget - remaining_budget
    total_benefit = table[-1][budget]
    return selected_ids, total_cost, total_benefit


def choose_with_greedy(items, budget, recorder):
    """Consider free items first, then higher benefit-per-cost ratios."""

    def compare_items(left, right):
        recorder.count("comparisons")

        if left["cost"] == 0 and right["cost"] == 0:
            comparison = compare_values(right["benefit"], left["benefit"])
            if comparison != 0:
                return comparison
            return compare_values(left["id"], right["id"])

        if left["cost"] == 0:
            return -1
        if right["cost"] == 0:
            return 1

        left_ratio = left["benefit"] / left["cost"]
        right_ratio = right["benefit"] / right["cost"]
        difference = right_ratio - left_ratio
        if abs(difference) > 1e-12:
            return compare_values(difference, 0)

        return compare_values(left["id"], right["id"])

    ordered_items = merge_sort(items, compare_items)
    selected_ids = []
    total_cost = 0
    total_benefit = 0

    for item in ordered_items:
        fits_budget = total_cost + item["cost"] <= budget
        useful_item = item["cost"] > 0 or item["benefit"] > 0
        take_item = fits_budget and useful_item

        if take_item:
            selected_ids.append(item["id"])
            total_cost += item["cost"]
            total_benefit += item["benefit"]

        recorder.count("considered")
        step_type = "choose" if take_item else "reject"
        recorder.record_step(
            step_type,
            item=item["id"],
            totalCost=total_cost,
            totalBenefit=total_benefit,
        )

    return selected_ids, total_cost, total_benefit


def resources(request, recorder):
    raw_items = validate_list(request.get("items", []), "items", 500)
    items = validate_items(raw_items)
    budget = validate_integer(request.get("budget"), "budget", 0, 10000)
    use_dp = request["algorithm"] == "knapsack"
    state_count = 0

    if use_dp:
        table_cells = (len(items) + 1) * (budget + 1)
        if table_cells > MAX_TABLE_CELLS:
            raise ValueError(
                "Resource request exceeds the two-million-state experiment limit."
            )

        selected_ids, total_cost, total_benefit = choose_with_dp(
            items, budget, recorder
        )
        method = "dp"
        if items:
            state_count = table_cells
    else:
        selected_ids, total_cost, total_benefit = choose_with_greedy(
            items, budget, recorder
        )
        method = "greedy"

    return {
        "method": method,
        "selectedIds": selected_ids,
        "totalCost": total_cost,
        "totalBenefit": total_benefit,
        "feasible": total_cost <= budget,
        "dpStateCount": state_count,
    }
