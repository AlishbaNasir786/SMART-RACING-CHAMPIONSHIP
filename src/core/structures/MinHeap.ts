// =============================================================================
// Generic Min-Heap — Jibran (Milestone 2)
// =============================================================================
// A binary min-heap backed by a plain array.
// The root always holds the item with the smallest key according to `compare`.
//
// Push: O(log n)   Pop: O(log n)   Peek: O(1)   Build from array: O(n)
//
// Rules (AGENTS.md): No UI imports; hand-implemented; generic over T.
// =============================================================================

export type Comparator<T> = (left: T, right: T) => number;

/** Cumulative counts exposed for the Algorithm Lab trace. */
export interface HeapCounters {
  pushes:      number;
  pops:        number;
  comparisons: number;
  swaps:       number;
  heapOps:     number;   // pushes + pops combined
}

/**
 * A negative comparison result means `left` should be extracted before `right`.
 * Equal keys are NOT stable — callers supply a sequence tie-breaker when needed.
 * Values must NOT be mutated in a way that changes their priority while queued.
 */
export class MinHeap<T> {

  private readonly items: T[];
  private counts: HeapCounters = MinHeap.emptyCounters();

  constructor(
    private readonly compare: Comparator<T>,
    initial: Iterable<T> = [],
  ) {
    // Copy the initial items into the internal array
    this.items = Array.from(initial);

    // Build the heap bottom-up in O(n) instead of n × O(log n) repeated pushes
    for (let index = Math.floor(this.items.length / 2) - 1; index >= 0; index--) {
      this.siftDown(index);
    }
  }

  // --- Public getters ---

  get size():    number  { return this.items.length; }
  get isEmpty(): boolean { return this.items.length === 0; }

  /** A snapshot of cumulative operation counters (read-only). */
  get counters(): Readonly<HeapCounters> { return { ...this.counts }; }

  // --- Core operations ---

  /** Return the minimum item without removing it. Undefined if empty. */
  peek(): T | undefined { return this.items[0]; }

  /** Insert a new item and restore the heap property. O(log n). */
  push(value: T): void {
    this.items.push(value);
    this.counts.pushes++;
    this.counts.heapOps++;

    // Sift the new item up until it is no longer smaller than its parent
    let index = this.items.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (!this.precedes(index, parent)) break;
      this.swap(index, parent);
      index = parent;
    }
  }

  /** Remove and return the minimum item. Restores the heap property. O(log n). */
  pop(): T | undefined {
    if (this.isEmpty) return undefined;

    const first = this.items[0];
    const last  = this.items.pop()!;

    this.counts.pops++;
    this.counts.heapOps++;

    // Move the last item to the root, then sift it down
    if (!this.isEmpty) {
      this.items[0] = last;
      this.siftDown(0);
    }

    return first;
  }

  /** A shallow copy in heap order (not sorted order) — useful for visualization. */
  toArray(): T[] { return [...this.items]; }

  /** Reset all counters to zero (used between Lab experiments). */
  resetCounters(): void { this.counts = MinHeap.emptyCounters(); }

  // --- Private helpers ---

  private static emptyCounters(): HeapCounters {
    return { pushes: 0, pops: 0, comparisons: 0, swaps: 0, heapOps: 0 };
  }

  /** Returns true if `items[left]` should be extracted before `items[right]`. */
  private precedes(left: number, right: number): boolean {
    this.counts.comparisons++;
    return this.compare(this.items[left], this.items[right]) < 0;
  }

  /** Swap two items in the array and increment the swap counter. */
  private swap(left: number, right: number): void {
    [this.items[left], this.items[right]] = [this.items[right], this.items[left]];
    this.counts.swaps++;
  }

  /**
   * Sift the item at `start` down the tree until the heap property is restored.
   * Chooses the smaller child to swap with at each level.
   */
  private siftDown(start: number): void {
    let index = start;

    while (index * 2 + 1 < this.items.length) {
      const left  = index * 2 + 1;
      const right = left + 1;

      // Pick the smaller child
      let smallest = left;
      if (right < this.items.length && this.precedes(right, left)) {
        smallest = right;
      }

      // Stop if the parent is already smaller than both children
      if (!this.precedes(smallest, index)) break;

      this.swap(index, smallest);
      index = smallest;
    }
  }
}
