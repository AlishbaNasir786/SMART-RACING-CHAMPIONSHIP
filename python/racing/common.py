"""Small helpers shared by the Python algorithms.

The JSON names match the TypeScript app. The Python code uses normal snake_case.
"""

import math


FUEL_CAPACITY = 100
REFUEL_LIMIT = 40
OPPONENT_REFUEL_THRESHOLD = 25
REFUEL_SECONDS = 2
FUEL_SCALE = 10


ALGORITHMS = (
    "bfs",
    "dfs",
    "min-heap",
    "event-queue",
    "dijkstra",
    "astar",
    "knapsack",
    "greedy",
    "merge-sort",
    "quick-sort",
    "heap-sort",
    "top-k",
    "mst",
    "backtracking",
)

NORMALIZATION = {
    "distance": 500,
    "time": 60,
    "fuel": 20,
    "difficulty": 5,
}

PRESETS = {
    "Balanced": {
        "distance": 1,
        "time": 1,
        "fuel": 1,
        "difficulty": 1,
        "obstacle": 1,
    },
    "Speed": {
        "distance": 0.5,
        "time": 3,
        "fuel": 0.3,
        "difficulty": 0.5,
        "obstacle": 0.5,
    },
    "Economy": {
        "distance": 0.5,
        "time": 0.5,
        "fuel": 3,
        "difficulty": 1,
        "obstacle": 0.5,
    },
    "Safety": {
        "distance": 0.5,
        "time": 0.5,
        "fuel": 0.5,
        "difficulty": 3,
        "obstacle": 3,
    },
}

COUNTER_NAMES = (
    "expandedVertices",
    "relaxedEdges",
    "heapOps",
    "comparisons",
    "swaps",
    "pushes",
    "pops",
    "visitedVertices",
    "examinedEdges",
    "states",
    "considered",
    "pruned",
    "assignments",
    "backtracks",
)


def validate_number(value, name, minimum=0):
    """Accept a finite number, but reject booleans and values below the limit."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{name} must be a number.")

    if not math.isfinite(value) or value < minimum:
        raise ValueError(f"{name} must be finite and at least {minimum}.")

    return value


def validate_integer(value, name, minimum=0, maximum=2**53 - 1):
    """Return an integer that the JavaScript app can also represent exactly."""
    validate_number(value, name, minimum)

    if int(value) != value or value > maximum:
        raise ValueError(f"{name} must be an integer no greater than {maximum}.")

    return int(value)


def validate_list(value, name, maximum=10000):
    """Check the input type and size before an algorithm starts."""
    if not isinstance(value, list):
        raise ValueError(f"{name} must be an array.")

    if len(value) > maximum:
        raise ValueError(f"{name} must contain at most {maximum} entries.")

    return value


def compare_values(left, right):
    """Negative means left comes first; positive means right comes first."""
    if left < right:
        return -1

    if left > right:
        return 1

    return 0


class Recorder:
    """Count operations and optionally save independent snapshots for playback."""

    def __init__(self, enabled=False, limit=2000):
        self.counters = dict.fromkeys(COUNTER_NAMES, 0)
        self.enabled = enabled
        self.limit = validate_integer(limit, "traceLimit", 0, 5000)
        self.steps = []
        self.truncated = False

    def count(self, name, amount=1):
        self.counters[name] += amount

    def record_step(self, step_type, **details):
        if not self.enabled:
            return

        if len(self.steps) >= self.limit:
            self.truncated = True
            return

        # Copy counters now, so later operations cannot change an earlier step.
        step = {
            "type": step_type,
            "counters": dict(self.counters),
        }
        step.update(details)
        self.steps.append(step)
