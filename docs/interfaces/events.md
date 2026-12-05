# Shared Python event scheduler

`python/racing/structures.py:EventQueue` is the hand-written heap queue used by live `RaceEvents`, the Lab and study 4. Keys are `(triggerTime, priority, insertionSequence, eventId, payload)`. Lower numbers win; the sequence is unique and deterministic. Cancellation marks pending IDs and leaves heap storage until the cancelled root is reached. Used-ID history is retained to reject reuse. Lazy deletion trades simple O(1) marking for retained memory; a full drain releases tombstones.

| Priority | Effect | Lifetime |
|---|---|---|
|1|Road blocked/unblocked|Until explicitly reversed|
|2|Shortcut open/closed|Until explicitly reversed|
|3|Oil: maximum active difficulty penalty, optional cap|Own expiry|
|4|Speed: strictest active cap|Own expiry|
|5|Fuel station availability|Own expiry; last surviving activation wins|
|6|Nitro pickup activation|Own expiry or collection|

The live scheduler validates event shape, target kind/existence, required booleans, finite times, positive durations/caps and penalty range before queue insertion. Same-time events drain before replanning. Each temporary effect has an independent ID/expiry; recomputation starts from base state and combines surviving effects. Expiry keeps the parent priority with its own sequence. Nitro collection consumes the shared pickup and prevents old expiries from restoring it. Both directions of a physical two-way road receive the same effective state.

`POST /race` action `cancel-event` cancels a pending event in its real session. Input/trace and backend regression tests exercise this class; there is no separate TypeScript queue.
