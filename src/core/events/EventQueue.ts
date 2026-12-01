// =============================================================================
// Event Priority Queue — Jibran (Milestone 2)
// =============================================================================
// Priority queue for scheduling and ordering time-dependent race events
// (road blockages, oil slicks, shortcut toggles, station activations, etc.).
//
// Ordering Rules (Project.pdf Section 4.5):
//   1. triggerTime ASC        (earlier events fire first)
//   2. priority ASC           (lower numerical priority value fires first: 1 before 6)
//   3. insertionSequence ASC  (deterministic tie-breaking by FIFO arrival)
//
// Cancellation Strategy:
//   Lazy deletion: removed IDs are deleted from the `pending` map immediately;
//   stale heap entries are discarded as they surface to the top of the MinHeap.
// =============================================================================

import { MinHeap } from '../structures/MinHeap';

export interface QueueInput<T> {
  /** Unique string identifier for the event. */
  eventId:     string;
  /** Simulation timestamp in seconds when the event should trigger. */
  triggerTime: number;
  /** Event priority (1 = Road blockage ... 6 = Nitro booster). */
  priority:    number;
  /** Payload payload data associated with this event. */
  payload:     T;
}

export interface ScheduledEvent<T> extends QueueInput<T> {
  /** Monotonic sequence counter used as deterministic tie-breaker. */
  insertionSequence: number;
}

export class EventQueue<T> {
  // Underlying binary min-heap ordered by (triggerTime, priority, insertionSequence)
  private readonly heap = new MinHeap<ScheduledEvent<T>>((a, b) => {
    return (
      a.triggerTime - b.triggerTime ||
      a.priority - b.priority ||
      a.insertionSequence - b.insertionSequence
    );
  });

  // Active uncancelled events keyed by eventId
  private readonly pending = new Map<string, ScheduledEvent<T>>();

  // Set of all IDs ever scheduled (prevents reuse of event IDs)
  private readonly usedIds = new Set<string>();

  // Monotonic sequence counter
  private nextSequence = 0;

  // ---------------------------------------------------------------------------
  // Accessors
  // ---------------------------------------------------------------------------

  /** Number of currently active scheduled events. */
  get size(): number {
    return this.pending.size;
  }

  /** Raw size of the internal heap (including lazy deleted tombstones). */
  get storageSize(): number {
    return this.heap.size;
  }

  /** Read-only snapshot of heap operation counters. */
  get counters() {
    return this.heap.counters;
  }

  /** Reset all operation counters to zero. */
  resetCounters(): void {
    this.heap.resetCounters();
  }

  // ---------------------------------------------------------------------------
  // Scheduling & Cancellation
  // ---------------------------------------------------------------------------

  /**
   * Schedule a new event to trigger at a future simulation time.
   *
   * @param input - Event specification with id, timestamp, priority, and payload.
   * @returns ScheduledEvent record with assigned sequence number.
   */
  schedule(input: QueueInput<T>): ScheduledEvent<T> {
    if (!input.eventId.trim() || this.usedIds.has(input.eventId)) {
      throw new Error('Event ID is empty or already used.');
    }

    if (!Number.isFinite(input.triggerTime) || input.triggerTime < 0) {
      throw new Error('Invalid event time.');
    }

    if (!Number.isSafeInteger(input.priority) || input.priority < 0) {
      throw new Error('Invalid event priority.');
    }

    if (!Number.isSafeInteger(this.nextSequence)) {
      throw new Error('Event sequence exhausted.');
    }

    const entry: ScheduledEvent<T> = {
      ...input,
      insertionSequence: this.nextSequence++,
    };

    this.heap.push(entry);
    this.pending.set(entry.eventId, entry);
    this.usedIds.add(entry.eventId);

    return { ...entry };
  }

  /**
   * Cancel an event by ID using lazy deletion.
   * Returns true if the event was pending and successfully cancelled.
   */
  cancel(eventId: string): boolean {
    return this.pending.delete(eventId);
  }

  /**
   * Peek at the next valid pending event without dequeuing it.
   * Cleans up stale tombstone entries from lazy deletion.
   */
  peek(): ScheduledEvent<T> | undefined {
    while (!this.heap.isEmpty && !this.pending.has(this.heap.peek()!.eventId)) {
      this.heap.pop();
    }

    const entry = this.heap.peek();
    return entry ? { ...entry } : undefined;
  }

  /**
   * Pop and return all scheduled events due to fire on or before `time`.
   *
   * @param time - Current simulation timestamp.
   * @returns Array of due events in strict priority order.
   */
  popDue(time: number): ScheduledEvent<T>[] {
    if (!Number.isFinite(time) || time < 0) {
      throw new Error('Invalid current time.');
    }

    const events: ScheduledEvent<T>[] = [];

    while (this.peek() && this.peek()!.triggerTime <= time) {
      const event = this.heap.pop()!;
      this.pending.delete(event.eventId);
      events.push({ ...event });
    }

    return events;
  }
}
