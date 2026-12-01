"""Breadth-first and depth-first traversal of the selected circuit."""

from .common import validate_integer
from .graph import Graph


def breadth_first_search(graph, source, recorder):
    """A queue visits nearby vertices first, giving minimum-edge parent paths."""
    queue = [source]
    next_index = 0
    visited = {source}
    order = []
    parents = {}
    parent_edges = {}

    recorder.count("visitedVertices")
    recorder.record_step("push", vertex=source)

    while next_index < len(queue):
        # An index avoids repeatedly shifting the whole list to remove its front.
        current = queue[next_index]
        next_index += 1
        order.append(current)
        recorder.count("expandedVertices")
        recorder.record_step("visit", vertex=current)

        for edge in graph.neighbors(current, ordered=False):
            neighbor = edge["to"]
            recorder.count("examinedEdges")
            recorder.count("comparisons")

            if neighbor in visited:
                continue

            visited.add(neighbor)
            parents[neighbor] = current
            parent_edges[neighbor] = edge["id"].removesuffix("~rev")
            queue.append(neighbor)
            recorder.count("visitedVertices")
            recorder.count("relaxedEdges")
            recorder.record_step("push", vertex=neighbor, edge=parent_edges[neighbor])

    return order, parents, parent_edges, False


def depth_first_search(graph, source, recorder):
    """Stack frames replace recursion; a gray vertex is still on the active path."""
    stack = []
    colors = {}
    order = []
    parents = {}
    parent_edges = {}
    has_cycle = False
    recorder.count("visitedVertices")

    def enter_vertex(vertex_id):
        colors[vertex_id] = "gray"
        order.append(vertex_id)
        recorder.count("expandedVertices")
        stack.append(
            {
                "vertex": vertex_id,
                "neighbors": graph.neighbors(vertex_id, ordered=False),
                "next_neighbor": 0,
            }
        )
        recorder.record_step("visit", vertex=vertex_id)

    enter_vertex(source)

    while stack:
        frame = stack[-1]
        current = frame["vertex"]
        next_index = frame["next_neighbor"]

        if next_index == len(frame["neighbors"]):
            stack.pop()
            colors[current] = "black"
            recorder.record_step("pop", vertex=current)
            continue

        edge = frame["neighbors"][next_index]
        frame["next_neighbor"] += 1
        neighbor = edge["to"]
        edge_id = edge["id"].removesuffix("~rev")
        recorder.count("examinedEdges")
        recorder.count("comparisons")

        # Returning on the same undirected edge is not a cycle.
        if not graph.directed and edge_id == parent_edges.get(current):
            continue

        if colors.get(neighbor) == "gray":
            has_cycle = True

        if neighbor in colors:
            continue

        parents[neighbor] = current
        parent_edges[neighbor] = edge_id
        recorder.count("visitedVertices")
        recorder.count("relaxedEdges")
        recorder.record_step("push", vertex=neighbor, edge=edge_id)
        enter_vertex(neighbor)

    return order, parents, parent_edges, has_cycle


def build_parent_path(source, target, parents, parent_edges):
    vertices = [target]
    edges = []
    current = target

    while current != source:
        edges.append(parent_edges[current])
        current = parents[current]
        vertices.append(current)

    vertices.reverse()
    edges.reverse()
    return {"vertices": vertices, "edges": edges}


def explore(request, recorder):
    graph = Graph(
        request.get("vertices"),
        request.get("edges"),
        request.get("blockedEdges", []),
    )
    source = validate_integer(request.get("source"), "source", -(2**53 - 1))
    target = validate_integer(request.get("target", source), "target", -(2**53 - 1))

    if source not in graph.vertices or target not in graph.vertices:
        raise ValueError("Source and target must be existing vertices.")

    if request["algorithm"] == "bfs":
        order, parents, parent_edges, has_cycle = breadth_first_search(
            graph, source, recorder
        )
    else:
        order, parents, parent_edges, has_cycle = depth_first_search(
            graph, source, recorder
        )

    path = None
    if target in order:
        path = build_parent_path(source, target, parents, parent_edges)

    result = {
        "order": order,
        "parents": {str(vertex): parent for vertex, parent in parents.items()},
        "parentEdges": {str(vertex): edge for vertex, edge in parent_edges.items()},
        "path": path,
    }
    if request["algorithm"] == "dfs":
        result["hasCycle"] = has_cycle

    return result
