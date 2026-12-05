# Python generic heap and queue

`python/racing/structures.py:MinHeap` implements comparator-based sift-up, sift-down, bottom-up heapify, push, pop and peek by hand. It is shared by routing, Prim, event scheduling, top-k and the Lab. Empty pop/peek return None. Repeated insertion and bottom-up heapify are both visualizable. Push/pop are O(log n), peek O(1), bottom-up construction O(n); storage O(n).

A Recorder counts comparator calls, swaps, pushes/pops and heap operations. Optional traces are bounded and independent snapshots. The event-specific EventQueue wraps this same heap and provides unique ID history, pending IDs and lazy cancellation. Its peek can physically discard cancelled roots; cancellation itself only marks IDs. See events.md for effect resolution.
