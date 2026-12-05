"""Hand-written sorting algorithms and top-k selection for race standings."""

from .common import (
    compare_values,
    validate_integer,
    validate_list,
    validate_number,
)
from .structures import MinHeap


def championship_compare(left, right):
    """Apply the assignment's five ranking rules in their stated order."""
    if left["totalPoints"] != right["totalPoints"]:
        return compare_values(right["totalPoints"], left["totalPoints"])

    if left["wins"] != right["wins"]:
        return compare_values(right["wins"], left["wins"])

    if left["sumOfFinishPositions"] != right["sumOfFinishPositions"]:
        return compare_values(
            left["sumOfFinishPositions"], right["sumOfFinishPositions"]
        )

    left_lap = left.get("bestFastestLap")
    right_lap = right.get("bestFastestLap")

    # A missing lap ranks after every completed lap.
    if left_lap is None:
        left_lap = float("inf")
    if right_lap is None:
        right_lap = float("inf")

    if left_lap != right_lap:
        return compare_values(left_lap, right_lap)

    left_id, right_id = str(left["racerId"]), str(right["racerId"])
    if left_id.lstrip('-').isdigit() and right_id.lstrip('-').isdigit():
        comparison = compare_values(int(left_id), int(right_id))
        if comparison:
            return comparison
    return compare_values(left_id, right_id)


def merge_sort(values, compare, recorder=None):
    """Merge sorted runs of size 1, then 2, then 4, and so on."""
    result = list(values)
    run_size = 1

    while run_size < len(result):
        merged = []

        for start in range(0, len(result), 2 * run_size):
            middle = min(start + run_size, len(result))
            end = min(start + 2 * run_size, len(result))
            left_index = start
            right_index = middle

            while left_index < middle and right_index < end:
                # Taking the left item on a tie makes this sort stable.
                if compare(result[left_index], result[right_index]) <= 0:
                    merged.append(result[left_index])
                    left_index += 1
                else:
                    merged.append(result[right_index])
                    right_index += 1

            merged.extend(result[left_index:middle])
            merged.extend(result[right_index:end])

        result = merged
        if recorder is not None:
            recorder.record_step("choose", array=list(result), width=run_size)

        run_size *= 2

    return result


def quick_sort(values, compare, recorder):
    """Use a middle pivot and three groups: smaller, equal and larger."""
    result = list(values)
    pending_ranges = [(0, len(result) - 1)]

    while pending_ranges:
        start, end = pending_ranges.pop()
        if start >= end:
            continue

        pivot = result[(start + end) // 2]
        smaller_end = start
        current_index = start
        larger_start = end

        while current_index <= larger_start:
            comparison = compare(result[current_index], pivot)

            if comparison < 0:
                result[smaller_end], result[current_index] = (
                    result[current_index],
                    result[smaller_end],
                )
                smaller_end += 1
                current_index += 1
                recorder.count("swaps")
            elif comparison > 0:
                result[larger_start], result[current_index] = (
                    result[current_index],
                    result[larger_start],
                )
                larger_start -= 1
                recorder.count("swaps")
            else:
                current_index += 1

        recorder.record_step("choose", array=list(result), pivotIndex=smaller_end)
        pending_ranges.append((start, smaller_end - 1))
        pending_ranges.append((larger_start + 1, end))

    return result


def heap_sort(values, compare, recorder):
    """Build a max-heap, then move its largest item to the end repeatedly."""
    result = list(values)

    def move_down(parent_index, heap_size):
        while 2 * parent_index + 1 < heap_size:
            larger_child = 2 * parent_index + 1
            right_child = larger_child + 1

            if right_child < heap_size:
                if compare(result[larger_child], result[right_child]) < 0:
                    larger_child = right_child

            if compare(result[parent_index], result[larger_child]) >= 0:
                return

            result[parent_index], result[larger_child] = (
                result[larger_child],
                result[parent_index],
            )
            recorder.count("swaps")
            parent_index = larger_child

    for parent_index in range(len(result) // 2 - 1, -1, -1):
        move_down(parent_index, len(result))

    for end in range(len(result) - 1, 0, -1):
        result[0], result[end] = result[end], result[0]
        recorder.count("swaps")
        move_down(0, end)
        recorder.record_step("swap", array=list(result))

    return result


def select_top_k(values, k, compare, recorder):
    """Keep only k entries, with the worst selected entry at the heap root."""

    def worst_first(left, right):
        return -compare(left, right)

    heap = MinHeap(recorder, worst_first)

    for value in values:
        if k == 0:
            break

        if len(heap) < k:
            heap.push(value)
        else:
            recorder.count("comparisons")
            if compare(value, heap.peek()) < 0:
                heap.pop()
                heap.push(value)

        recorder.record_step("choose", array=list(heap.data))

    result = []
    while heap:
        result.append(heap.pop())

    result.reverse()
    return result


def validate_rankings(values, mode):
    if mode not in ("numbers", "championship"):
        raise ValueError("mode must be numbers or championship.")

    used_ids = set()
    for value in values:
        if mode == "numbers":
            validate_number(value, "sort value", -float("inf"))
            continue

        if not isinstance(value, dict):
            raise ValueError("Each ranking entry must be an object.")

        racer_id = value.get("racerId")
        if not isinstance(racer_id, str) or not racer_id or racer_id in used_ids:
            raise ValueError("Ranking entries require unique racerId strings.")

        used_ids.add(racer_id)
        for field in ("totalPoints", "wins", "sumOfFinishPositions"):
            validate_number(value.get(field), field)

        if value.get("bestFastestLap") is not None:
            validate_number(value["bestFastestLap"], "bestFastestLap")


def ranking(request, recorder):
    values = validate_list(request.get("values", []), "values")
    mode = request.get("mode", "numbers")
    validate_rankings(values, mode)

    comparator = compare_values
    if mode == "championship":
        comparator = championship_compare

    def counted_compare(left, right):
        recorder.count("comparisons")
        return comparator(left, right)

    algorithm = request["algorithm"]
    if algorithm == "merge-sort":
        result = merge_sort(values, counted_compare, recorder)
    elif algorithm == "quick-sort":
        result = quick_sort(values, counted_compare, recorder)
    elif algorithm == "heap-sort":
        result = heap_sort(values, counted_compare, recorder)
    else:
        k = validate_integer(request.get("k", 0), "k")
        k = min(k, len(values))
        result = select_top_k(values, k, comparator, recorder)
        return {"topK": result}

    return {"sorted": result}
