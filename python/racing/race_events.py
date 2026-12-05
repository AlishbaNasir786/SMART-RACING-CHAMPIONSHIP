"""A hand-written min-heap schedules events and their temporary effects."""

from copy import deepcopy
import math

from .common import Recorder, validate_integer, validate_number
from .structures import EventQueue


PRIORITIES = {
    "road-blockage": 1,
    "shortcut": 2,
    "oil-spill": 3,
    "speed-restriction": 4,
    "fuel-availability": 5,
    "nitro-booster": 6,
}


class RaceEvents:
    def __init__(self, graph, log, changed):
        self.graph = graph
        self.log = log
        self.changed = changed
        self.frontier = EventQueue(Recorder())
        self.sequence = 0
        self.time = 0
        self.pending = set()
        self.effects = {}
        self.base_edges = deepcopy(graph.edges)
        self.base_active = {
            key: value.get("active", False) for key, value in graph.vertices.items()
        }

    def next_time(self):
        return self.frontier.peek()[0] if self.frontier else math.inf

    def schedule(self, event):
        if not isinstance(event,dict) or not isinstance(event.get('effect'),dict):
            raise ValueError('An event needs an effect object.')
        event_id = event.get("eventId")
        time = validate_number(event.get("triggerTime"), "triggerTime")
        effect = deepcopy(event["effect"])
        kind = effect.get("type")
        if (
            not isinstance(kind,str) or kind not in PRIORITIES
            or not isinstance(event_id, str)
            or not event_id
            or event_id.startswith("@expiry/")
        ):
            raise ValueError("Invalid race event.")
        if time < self.time or event_id in self.frontier.used:
            raise ValueError("Event must have a unique ID and a future trigger time.")
        edge_kind = kind in ("road-blockage", "shortcut", "oil-spill", "speed-restriction")
        expected_fields = {
            "road-blockage": {"type", "edgeId", "blocked"},
            "shortcut": {"type", "edgeId", "open"},
            "oil-spill": {"type", "edgeId", "duration", "difficultyPenalty", "speedCap"},
            "speed-restriction": {"type", "edgeId", "duration", "speedCap"},
            "fuel-availability": {"type", "vertexId", "duration", "active"},
            "nitro-booster": {"type", "vertexId", "duration"},
        }[kind]
        if set(effect) - expected_fields:
            raise ValueError("Invalid fields for this event type.")
        if edge_kind:
            edge = self.graph.edges.get(effect.get("edgeId"))
            if edge is None or effect["edgeId"].endswith("~rev"):
                raise ValueError("Event road does not exist.")
            if kind == "shortcut" and not edge["isShortcut"]:
                raise ValueError("Shortcut event requires a shortcut road.")
        else:
            vertex = self.graph.vertices.get(effect.get("vertexId"))
            expected = "FuelStation" if kind == "fuel-availability" else "NitroPickup"
            if vertex is None or vertex["type"] != expected:
                raise ValueError("Event service vertex does not exist.")
        for field in ("blocked", "open", "active"):
            if field in expected_fields and not isinstance(effect.get(field), bool):
                raise ValueError(f"{field} must be boolean.")
        if kind == "speed-restriction" and "speedCap" not in effect:
            raise ValueError("A speed restriction needs a speedCap.")
        if kind not in ("road-blockage", "shortcut"):
            duration = validate_number(effect.get("duration"), "duration")
            if (
                duration <= 0
                or not math.isfinite(time + duration)
                or time + duration <= time
            ):
                raise ValueError("Duration must be positive.")
        if (
            "speedCap" in effect
            and validate_number(effect["speedCap"], "speedCap") <= 0
        ):
            raise ValueError("Speed cap must be positive.")
        if kind == "oil-spill":
            validate_integer(effect.get("difficultyPenalty"), "difficultyPenalty", 0, 4)
        self.pending.add(event_id)
        self.push(time, PRIORITIES[kind], event_id, effect)

    def push(self, time, priority, event_id, effect):
        self.frontier.push((time, priority, self.sequence, event_id, effect))
        self.sequence += 1

    def cancel(self, event_id):
        cancelled = self.frontier.cancel(event_id)
        if cancelled:
            self.pending.discard(event_id)
        return cancelled

    def advance(self, time):
        while self.next_time() <= time:
            timestamp, priority, _sequence, event_id, effect = self.frontier.pop()
            self.time = timestamp
            self.pending.discard(event_id)
            if effect["type"] == "expiry":
                original = self.effects.pop(effect["eventId"], None)
                if original is None:
                    continue
                self.recompute(original)
                self.log(f"Event {event_id}: expired")
                continue

            kind = effect["type"]
            if kind in ("road-blockage", "shortcut"):
                blocked = (
                    effect["blocked"] if kind == "road-blockage" else not effect["open"]
                )
                self.base_edges[effect["edgeId"]]["status"] = (
                    "Blocked" if blocked else "Open"
                )
            else:
                self.effects[event_id] = effect
                self.push(
                    timestamp + effect["duration"],
                    priority,
                    "@expiry/" + event_id,
                    {"type": "expiry", "eventId": event_id},
                )
            self.recompute(effect)
            self.log(f"Event {event_id}: applied")
        self.time = time

    def recompute(self, effect):
        edge_id = effect.get("edgeId")
        if edge_id is None:
            vertex_id = effect["vertexId"]
            active = self.base_active[vertex_id]
            for item in self.effects.values():
                if item.get("vertexId") == vertex_id:
                    active = True if item["type"] == "nitro-booster" else item["active"]
            if self.graph.vertices[vertex_id].get("active") != active:
                self.graph.vertices[vertex_id]["active"] = active
                self.changed(None)
            return

        base = self.base_edges[edge_id]
        penalty = 0
        cap = base.get("speedCap")
        for item in self.effects.values():
            if item.get("edgeId") != edge_id:
                continue
            penalty = max(penalty, item.get("difficultyPenalty", 0))
            if "speedCap" in item:
                cap = min(cap if cap is not None else math.inf, item["speedCap"])
        status = (
            "Blocked"
            if base["status"] == "Blocked"
            else "Restricted"
            if cap is not None
            else base["status"]
        )
        edge = self.graph.edges[edge_id]
        previous = (edge["status"], edge["difficulty"], edge.get("speedCap"))
        for key in (edge_id, edge_id + "~rev"):
            if key not in self.graph.edges:
                continue
            road = self.graph.edges[key]
            road["status"] = status
            road["difficulty"] = min(5, base["difficulty"] + penalty)
            road.pop("speedCap", None)
            if cap is not None:
                road["speedCap"] = cap
        if previous != (edge["status"], edge["difficulty"], edge.get("speedCap")):
            self.changed(edge_id)

    def collect_nitro(self, vertex_id):
        vertex = self.graph.vertices[vertex_id]
        if not vertex.get("active"):
            return False
        self.base_active[vertex_id] = False
        self.effects = {
            key: effect
            for key, effect in self.effects.items()
            if not (
                effect["type"] == "nitro-booster" and effect["vertexId"] == vertex_id
            )
        }
        vertex["active"] = False
        self.changed(None)
        return True
