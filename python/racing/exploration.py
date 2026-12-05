"""Breadth-first and depth-first traversal of the selected circuit."""

from collections import deque

from .common import Recorder, validate_integer
from .graph import Graph


def breadth_first_search(graph, source, recorder):
    """A queue visits nearby vertices first, giving minimum-edge parent paths."""
    # Define the frontier queue and remember each discovered vertex.
    frontier = deque([source])
    visited = {source}
    order = []
    parents = {}
    parent_edges = {}
    def emit(step, **details):
        if recorder.enabled:
            recorder.record_step(step, frontier=list(frontier), visited=list(order), **details)

    recorder.count("visitedVertices")
    emit("push", vertex=source)

    while frontier:
        current = frontier.popleft()
        order.append(current)
        recorder.count("expandedVertices")
        emit("visit", vertex=current)

        for edge in graph.neighbors(current, ordered=False):
            neighbor = edge["to"]
            recorder.count("examinedEdges")
            recorder.count("comparisons")

            if neighbor in visited:
                continue

            visited.add(neighbor)
            parents[neighbor] = current
            parent_edges[neighbor] = edge["id"].removesuffix("~rev")
            frontier.append(neighbor)
            recorder.count("visitedVertices")
            recorder.count("relaxedEdges")
            emit("push", vertex=neighbor, edge=parent_edges[neighbor])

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
    def emit(step, **details):
        if recorder.enabled:
            recorder.record_step(step, frontier=[frame['vertex'] for frame in stack], visited=list(order), **details)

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
        emit("visit", vertex=vertex_id)

    enter_vertex(source)

    while stack:
        frame = stack[-1]
        current = frame["vertex"]
        next_index = frame["next_neighbor"]

        if next_index == len(frame["neighbors"]):
            stack.pop()
            colors[current] = "black"
            emit("pop", vertex=current)
            continue

        edge = frame["neighbors"][next_index]
        frame["next_neighbor"] += 1
        neighbor = edge["to"]
        edge_id = edge["id"].removesuffix("~rev")
        recorder.count("examinedEdges")
        recorder.count("comparisons")

        # Returning on the same undirected edge is not a cycle.
        if not edge["directed"] and edge_id == parent_edges.get(current):
            continue

        if colors.get(neighbor) == "gray":
            has_cycle = True

        if neighbor in colors:
            continue

        parents[neighbor] = current
        parent_edges[neighbor] = edge_id
        recorder.count("visitedVertices")
        recorder.count("relaxedEdges")
        emit("push", vertex=neighbor, edge=edge_id)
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


def connected_components(graph):
    """Weak components for directed/mixed graphs, ordinary components otherwise."""
    adjacency = {vertex: [] for vertex in graph.vertices}
    for vertex in graph.vertices:
        for edge in graph.neighbors(vertex, ordered=False):
            adjacency[vertex].append(edge['to'])
            adjacency[edge['to']].append(vertex)
    seen, components = set(), []
    for source in adjacency:
        if source in seen:
            continue
        pending, component = [source], []
        seen.add(source)
        while pending:
            vertex = pending.pop()
            component.append(vertex)
            for neighbor in adjacency[vertex]:
                if neighbor not in seen:
                    seen.add(neighbor)
                    pending.append(neighbor)
        components.append(component)
    return components


def dead_ends(graph, source, target, order=None, parent_edges=None):
    """Reachable non-mandatory vertices unable to finish without reversing arrival."""
    if order is None:
        order, _, parent_edges, _ = depth_first_search(graph, source, Recorder())
    result = []
    for vertex in order:
        if vertex == target or graph.vertices[vertex].get('type') in ('Start', 'Finish', 'Checkpoint'):
            continue
        arrival = parent_edges.get(vertex)
        pending, seen = [vertex], {vertex}
        while pending:
            current = pending.pop()
            if current == target:
                break
            for edge in graph.neighbors(current, ordered=False):
                if edge['id'].removesuffix('~rev') == arrival or edge['to'] in seen:
                    continue
                seen.add(edge['to'])
                pending.append(edge['to'])
        else:
            result.append(vertex)
    return result


def alternative_routes(graph, source, target, main=(), max_routes=4, max_edges=None, max_expansions=50000):
    """Bounded iterative simple-path DFS; exponential enumeration is never unbounded."""
    max_edges = len(graph.vertices) - 1 if max_edges is None else max_edges
    max_routes = validate_integer(max_routes, 'maxRoutes', 1, 20)
    max_edges = validate_integer(max_edges, 'maxEdges', 0, 2000)
    max_expansions = validate_integer(max_expansions, 'maxExpansions', 1, 100000)
    stack = [(source, iter(graph.neighbors(source, ordered=False)))]
    path, edges, seen, routes, expansions = [source], [], {source}, [], 0
    while stack:
        vertex, neighbors = stack[-1]
        if vertex == target:
            physical = [edge.removesuffix('~rev') for edge in edges]
            if physical != list(main):
                routes.append({'vertices': list(path), 'edges': physical})
                if len(routes) >= max_routes:
                    return {'routes': routes, 'expansions': expansions, 'truncated': True}
            neighbor = None
        elif len(edges) >= max_edges:
            neighbor = None
        else:
            neighbor = next(neighbors, None)
        if neighbor is None:
            stack.pop()
            seen.remove(path.pop())
            if edges:
                edges.pop()
            continue
        expansions += 1
        if expansions > max_expansions:
            return {'routes': routes, 'expansions': max_expansions, 'truncated': True}
        if neighbor['to'] not in seen:
            path.append(neighbor['to'])
            edges.append(neighbor['id'])
            seen.add(neighbor['to'])
            stack.append((neighbor['to'], iter(graph.neighbors(neighbor['to'], ordered=False))))
    return {'routes': routes, 'expansions': expansions, 'truncated': False}


def analyze(graph, source, target, limits=None):
    if source not in graph.vertices or target not in graph.vertices:
        raise ValueError('Choose existing source and destination vertices.')
    breadth_counter, depth_counter = Recorder(), Recorder()
    breadth, parents, edges, _ = breadth_first_search(graph, source, breadth_counter)
    depth, _, depth_edges, cycle = depth_first_search(graph, source, depth_counter)
    main = build_parent_path(source, target, parents, edges) if target in breadth else None
    limits = limits or {}
    return {'breadth': {'order': breadth, 'counters': breadth_counter.counters},
            'depth': {'order': depth, 'hasCycle': cycle, 'counters': depth_counter.counters},
            'main': main, 'alternatives': alternative_routes(graph, source, target, main['edges'] if main else [],
                max_routes=limits.get('maxRoutes',4),max_edges=limits.get('maxEdges'),max_expansions=limits.get('maxExpansions',50000)),
            'components': connected_components(graph), 'deadEnds': dead_ends(graph, source, target, depth, depth_edges)}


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
        result['components'] = connected_components(graph)
        result['deadEnds'] = dead_ends(graph, source, target, order, parent_edges)
        result['alternatives'] = alternative_routes(graph, source, target, path['edges'] if path else [])

    return result
