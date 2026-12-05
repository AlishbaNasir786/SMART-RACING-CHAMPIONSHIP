"""Independent, serialized race sessions for the local HTTP service."""

from threading import RLock
from time import monotonic
from uuid import uuid4

from .engine import RaceEngine


class RaceSessions:
    def __init__(self):
        self.lock = RLock()
        self.sessions = {}

    def execute(self, request):
        action = request.get("action")
        # One lock also prevents a restart from racing an outstanding physics step.
        with self.lock:
            now = monotonic()
            self.sessions = {
                key: value
                for key, value in self.sessions.items()
                if now - value[1] < 3600
            }
            if action == "create":
                if not isinstance(request.get("setup"), dict):
                    raise ValueError("Race setup must be an object.")
                if len(self.sessions) >= 32:
                    raise ValueError(
                        "Too many race sessions. Close an existing race first."
                    )
                engine = RaceEngine(request["setup"])
                session_id = uuid4().hex
            else:
                session_id = request.get("sessionId")
                if not isinstance(session_id, str):
                    raise ValueError("sessionId must be a string.")
                if session_id not in self.sessions:
                    raise ValueError(
                        "Python race session expired. Prepare the race again."
                    )
                engine = self.sessions[session_id][0]
                if action == "close":
                    del self.sessions[session_id]
                    return {"runtime": "python", "closed": True}
                if action == "start":
                    engine.start()
                elif action == "step":
                    engine.step(request["seconds"])
                elif action == "restart":
                    engine.restart()
                elif action == "nitro":
                    engine.activate_nitro()
                elif action == "refuel":
                    engine.choose_refuel(request["stationId"], request["refuel"])
                elif action == 'cancel-event':
                    engine.events.cancel(request['eventId'])
                elif action == "block":
                    engine.block_edge(request["edgeId"])
                elif action == "unblock":
                    engine.block_edge(request["edgeId"], False)
                elif action != "state":
                    raise ValueError("Unknown race action.")
            self.sessions[session_id] = (engine, now)
            return {
                "runtime": "python",
                "sessionId": session_id,
                "state": engine.get_state(),
                "results": engine.results,
            }


race_sessions = RaceSessions()
