"""One entry point shared by HTTP requests, command-line requests and tests."""

from .common import ALGORITHMS, Recorder, validate_list
from .exploration import explore
from .generation import mst, placement
from .ranking import ranking
from .resources import resources
from .routing import routing
from .structures import event_order, heap_demo


def execute(request):
    """Validate one request, run its algorithm, and return JSON-friendly results."""
    if not isinstance(request, dict):
        raise ValueError("An algorithm request must be an object.")

    algorithm = request.get("algorithm")
    if algorithm not in ALGORITHMS:
        raise ValueError("Select a supported algorithm from /health.")

    trace_enabled = request.get("trace", False)
    if not isinstance(trace_enabled, bool):
        raise ValueError("trace must be boolean.")

    trace_limit = request.get("traceLimit", 2000)
    recorder = Recorder(trace_enabled, trace_limit)

    if algorithm in ("bfs", "dfs"):
        result = explore(request, recorder)
    elif algorithm in ("dijkstra", "astar"):
        result = routing(request, recorder)
    elif algorithm in ("knapsack", "greedy"):
        result = resources(request, recorder)
    elif algorithm in ("merge-sort", "quick-sort", "heap-sort", "top-k"):
        result = ranking(request, recorder)
    elif algorithm == "min-heap":
        result = heap_demo(request, recorder)
    elif algorithm == "event-queue":
        result = event_order(request, recorder)
    elif algorithm == "mst":
        result = mst(request, recorder)
    else:
        result = placement(request, recorder)

    recorder.record_step("done")
    return {
        "algorithm": algorithm,
        "runtime": "python",
        "result": result,
        "counters": dict(recorder.counters),
        "trace": recorder.steps,
        "traceTruncated": recorder.truncated,
    }


def execute_payload(payload):
    """Accept either one request or a list of requests."""
    if not isinstance(payload, list):
        return execute(payload)

    requests = validate_list(payload, "requests", 1000)
    responses = []
    for request in requests:
        responses.append(execute(request))

    return responses
