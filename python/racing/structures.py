"""A hand-written min-heap, plus the heap and event-queue demonstrations."""

from .common import (
    compare_values,
    validate_integer,
    validate_list,
    validate_number,
)


class MinHeap:
    """Keep the smallest item at index zero using a supplied comparison function."""

    def __init__(self, recorder, compare=compare_values, values=()):
        self.data = list(values)
        self.recorder = recorder
        self.compare = compare

        # Build a heap from the bottom up, starting at the last parent.
        last_parent = len(self.data) // 2 - 1
        for index in range(last_parent, -1, -1):
            self._move_down(index)

    def __len__(self):
        return len(self.data)

    def _is_smaller(self, first_index, second_index):
        self.recorder.count("comparisons")
        first = self.data[first_index]
        second = self.data[second_index]
        return self.compare(first, second) < 0

    def _swap(self, first_index, second_index):
        self.data[first_index], self.data[second_index] = (
            self.data[second_index],
            self.data[first_index],
        )
        self.recorder.count("swaps")

    def _move_down(self, parent_index):
        """Swap a parent with its smaller child until the heap rule holds."""
        while True:
            left_child = 2 * parent_index + 1
            right_child = left_child + 1

            if left_child >= len(self.data):
                return

            smaller_child = left_child
            if right_child < len(self.data):
                if self._is_smaller(right_child, left_child):
                    smaller_child = right_child

            if not self._is_smaller(smaller_child, parent_index):
                return

            self._swap(parent_index, smaller_child)
            parent_index = smaller_child

    def push(self, value):
        """Add an item at the end, then move it up toward the root."""
        self.recorder.count("heapOps")
        self.recorder.count("pushes")
        self.data.append(value)
        child_index = len(self.data) - 1

        while child_index > 0:
            parent_index = (child_index - 1) // 2
            if not self._is_smaller(child_index, parent_index):
                break

            self._swap(child_index, parent_index)
            child_index = parent_index

    def peek(self):
        if not self.data:
            return None

        return self.data[0]

    def pop(self):
        """Remove the root and repair the heap using the last item."""
        if not self.data:
            return None

        self.recorder.count("heapOps")
        self.recorder.count("pops")
        smallest = self.data[0]
        last = self.data.pop()

        if self.data:
            self.data[0] = last
            self._move_down(0)

        return smallest


def heap_demo(request, recorder):
    values = validate_list(request.get("values", []), "values")
    for value in values:
        validate_number(value, "heap value", -float("inf"))

    construction = request.get("construction", "insert")
    if construction not in ("insert", "heapify"):
        raise ValueError("construction must be insert or heapify.")

    if construction == "heapify":
        heap = MinHeap(recorder, values=values)
        recorder.record_step("choose", array=list(heap.data))
    else:
        heap = MinHeap(recorder)
        for value in values:
            heap.push(value)
            recorder.record_step("push", value=value, array=list(heap.data))

    extracted = []
    while heap:
        value = heap.pop()
        extracted.append(value)
        recorder.record_step("pop", value=value, array=list(heap.data))

    return {
        "extracted": extracted,
        "construction": construction,
    }


def compare_events(left, right):
    """Earlier time wins, then lower priority, then earlier insertion."""
    for field in ("time", "priority", "sequence"):
        comparison = compare_values(left[field], right[field])
        if comparison != 0:
            return comparison

    return 0


class EventQueue:
    """Shared live/Lab/experiment queue with lazy cancellation.

    Keys are (time, priority, sequence, id, payload). Cancelled entries retain
    storage until they reach the root; IDs cannot be reused within a queue.
    """
    def __init__(self, recorder):
        self.heap = MinHeap(recorder)
        self.pending = set()
        self.cancelled = set()
        self.used = set()

    def push(self, entry):
        event_id = entry[3]
        if event_id in self.used:
            raise ValueError("Event IDs cannot be reused.")
        self.used.add(event_id)
        self.pending.add(event_id)
        self.heap.push(entry)

    def cancel(self, event_id):
        if event_id not in self.pending:
            return False
        self.pending.remove(event_id)
        self.cancelled.add(event_id)
        return True

    def peek(self):
        while self.heap and self.heap.peek()[3] in self.cancelled:
            self.cancelled.remove(self.heap.pop()[3])
        return self.heap.peek()

    def pop(self):
        if self.peek() is None:
            return None
        entry = self.heap.pop()
        self.pending.remove(entry[3])
        return entry

    def __bool__(self):
        return self.peek() is not None

    def __len__(self):
        return len(self.pending)


def event_order(request, recorder):
    events = validate_list(request.get("events", []), "events", 1000)
    used_ids = set()
    cancelled_ids = set()
    heap = EventQueue(recorder)
    rows = []

    for sequence, event in enumerate(events):
        if not isinstance(event, dict):
            raise ValueError("Each event must be an object.")

        event_id = event.get("id")
        if not isinstance(event_id, str) or not event_id or event_id in used_ids:
            raise ValueError("Events require unique, nonempty string IDs.")

        used_ids.add(event_id)
        event_time = validate_number(event.get("time"), "event time")
        priority = validate_integer(event.get("priority"), "event priority")
        cancelled = event.get("cancel", False)

        if not isinstance(cancelled, bool):
            raise ValueError("cancel must be boolean.")

        saved = {
                "time": event_time,
                "priority": priority,
                "sequence": sequence,
                "id": event_id,
            }
        rows.append(dict(saved,status='cancelled' if cancelled else 'pending'))
        heap.push((event_time, priority, sequence, event_id, saved))

        if cancelled:
            cancelled_ids.add(event_id)
            heap.cancel(event_id)

        recorder.record_step(
            "push", eventId=event_id, time=event_time, priority=priority,
            events=[dict(row) for row in rows] if recorder.enabled else [],
        )

    fired_events = []
    while heap:
        event = heap.pop()[4]

        # Lazy cancellation: discard the event only when it reaches the root.
        if event["id"] in cancelled_ids:
            recorder.record_step("reject", eventId=event["id"])
            continue

        fired_events.append(dict(event))
        next(row for row in rows if row['id']==event['id'])['status']='fired'
        recorder.record_step("pop", eventId=event["id"], time=event["time"],events=[dict(row) for row in rows] if recorder.enabled else [])

    return {
        "order": [event["id"] for event in fired_events],
        "events": fired_events,
        "cancelledEvents": len(cancelled_ids),
        "records": rows,
    }
