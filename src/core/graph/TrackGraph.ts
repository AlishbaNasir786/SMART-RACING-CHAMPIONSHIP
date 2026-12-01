// =============================================================================
// TrackGraph — Core Graph Data Model (Alishba)
// =============================================================================
// Represents the racing circuit as an adjacency-list directed graph over:
//   - Vertices (Checkpoints, FuelStations, NitroPickups, Intersections, etc.)
//   - Edges (Roads, Shortcuts with distance, difficulty, baseTime, and fuelCost)
//
// Key Constraints & Invariants:
//   - Pure core logic; zero UI/DOM/React imports.
//   - Dynamic updates (blocking edges, speed caps) MUST NOT rebuild the graph.
//   - Deterministic neighbor ordering: sorted lexicographically by edge id.
//   - Undirected edges are stored in both forward and reverse (`~rev`) directions.
//   - Exposes an ExplorationGraph adapter for BFS/DFS traversal.
// =============================================================================

import type { Vertex, Edge, EdgeStatus } from '../types';
import type {
  ExplorationGraph,
  ExplorationVertex,
  ExplorationNeighbor,
} from '../algorithms/exploration/contracts';

// -----------------------------------------------------------------------------
// ActiveEffect: Temporary in-race modifier on an edge
// -----------------------------------------------------------------------------

/**
 * A live event effect that alters traversal cost for a specific edge
 * (e.g., oil spills increasing difficulty or speed traps capping speed).
 */
export interface ActiveEffect {
  /** Edge ID this effect applies to. */
  edgeId: string;
  /** Extra difficulty penalty added to the edge (e.g. +2 for oil slick). */
  difficultyPenalty?: number;
  /** Speed cap ceiling in units/second. */
  speedCap?: number;
}

// -----------------------------------------------------------------------------
// TrackGraph Class
// -----------------------------------------------------------------------------

export class TrackGraph {
  // Canonical storage for vertices (by vertex ID) and edges (by edge ID)
  private readonly _vertices: Map<number, Vertex> = new Map();
  private readonly _edges: Map<string, Edge> = new Map();

  // Adjacency list: fromVertex -> sorted array of outgoing edge IDs
  private readonly _adj: Map<number, string[]> = new Map();

  // ---------------------------------------------------------------------------
  // Constructor & Initialization
  // ---------------------------------------------------------------------------

  /**
   * Constructs and validates the circuit graph.
   *
   * @param vertices - Complete list of track vertices.
   * @param edges    - Complete list of track edges.
   */
  constructor(vertices: readonly Vertex[], edges: readonly Edge[]) {
    this._validateAndStoreVertices(vertices);
    this._validateAndStoreEdges(edges);
  }

  // ---------------------------------------------------------------------------
  // Read Accessors
  // ---------------------------------------------------------------------------

  /** All vertices in original insertion order. */
  getVertices(): readonly Vertex[] {
    return Array.from(this._vertices.values());
  }

  /** All edges in original insertion order (includes synthetic `~rev` edges). */
  getEdges(): readonly Edge[] {
    return Array.from(this._edges.values());
  }

  /** Look up a vertex by its ID; returns undefined if not found. */
  getVertex(id: number): Vertex | undefined {
    return this._vertices.get(id);
  }

  /** Look up an edge by its ID; returns undefined if not found. */
  getEdge(id: string): Edge | undefined {
    return this._edges.get(id);
  }

  /**
   * Returns outgoing traversable edges from `vertexId` in deterministic
   * lexicographical order. Excludes 'Blocked' roads, but keeps 'Restricted'.
   */
  getNeighbors(vertexId: number): readonly Edge[] {
    const edgeIds = this._adj.get(vertexId) ?? [];
    const result: Edge[] = [];

    for (const eid of edgeIds) {
      const edge = this._edges.get(eid);
      if (edge && edge.status !== 'Blocked') {
        result.push(edge);
      }
    }

    return result;
  }

  /**
   * Returns ALL outgoing edges from a vertex regardless of runtime status.
   * Useful for path planning, track generation, and static validation.
   */
  getAllNeighborEdges(vertexId: number): readonly Edge[] {
    const edgeIds = this._adj.get(vertexId) ?? [];

    return edgeIds
      .map((eid) => this._edges.get(eid))
      .filter((e): e is Edge => e !== undefined);
  }

  // ---------------------------------------------------------------------------
  // Dynamic Graph Mutation Methods (Without rebuilding structures)
  // ---------------------------------------------------------------------------

  /**
   * Block an edge by ID (e.g. obstacle or road closure).
   * Automatically updates reverse edge if undirected.
   */
  blockEdge(id: string): void {
    const edge = this._requireEdge(id);
    (edge as { status: EdgeStatus }).status = 'Blocked';

    const rev = this._edges.get(`${id}~rev`);
    if (rev) {
      (rev as { status: EdgeStatus }).status = 'Blocked';
    }
  }

  /**
   * Unblock an edge by ID, restoring it to 'Open'.
   * Automatically updates reverse edge if undirected.
   */
  unblockEdge(id: string): void {
    const edge = this._requireEdge(id);
    (edge as { status: EdgeStatus }).status = 'Open';

    const rev = this._edges.get(`${id}~rev`);
    if (rev) {
      (rev as { status: EdgeStatus }).status = 'Open';
    }
  }

  /**
   * Apply dynamic restrictions (speed cap or difficulty penalty) to an edge.
   * Sets status to 'Restricted' when modified, or restores 'Open' when cleared.
   */
  setEdgeRestriction(
    id: string,
    speedCap?: number,
    difficultyPenalty?: number,
  ): void {
    if (speedCap !== undefined && (!Number.isFinite(speedCap) || speedCap <= 0)) {
      throw new Error('Speed cap must be finite and positive.');
    }

    if (
      difficultyPenalty !== undefined &&
      (!Number.isInteger(difficultyPenalty) || difficultyPenalty < 0 || difficultyPenalty > 4)
    ) {
      throw new Error('Invalid difficulty penalty.');
    }

    const edge = this._requireEdge(id);

    // Apply to both the primary edge and its virtual reverse pair
    for (const value of [edge, this._edges.get(`${id}~rev`)]) {
      if (!value) continue;

      const mutable = value as {
        status: EdgeStatus;
        difficulty: number;
        speedCap?: number;
        _restrictionBase?: number;
      };

      // Retain the base difficulty before modifiers were applied
      mutable._restrictionBase ??= mutable.difficulty;
      mutable.difficulty = Math.min(5, mutable._restrictionBase + (difficultyPenalty ?? 0));

      if (speedCap === undefined) {
        delete mutable.speedCap;
      } else {
        mutable.speedCap = speedCap;
      }

      const hasRestriction = speedCap !== undefined || (difficultyPenalty ?? 0) > 0;
      mutable.status = hasRestriction ? 'Restricted' : 'Open';

      if (mutable.status === 'Open') {
        delete mutable._restrictionBase;
      }
    }
  }

  /**
   * Activate or deactivate a fuel station or nitro pickup vertex.
   */
  setStationActive(vertexId: number, active: boolean): void {
    const vertex = this._requireVertex(vertexId);
    (vertex as { active: boolean }).active = active;
  }

  /**
   * Open or close a designated shortcut road.
   */
  setShortcutStatus(edgeId: string, open: boolean): void {
    const edge = this._requireEdge(edgeId);

    if (!edge.isShortcut) {
      throw new Error(`Edge "${edgeId}" is not a shortcut.`);
    }

    if (open) {
      this.unblockEdge(edgeId);
    } else {
      this.blockEdge(edgeId);
    }
  }

  // ---------------------------------------------------------------------------
  // ExplorationGraph Adapter (For BFS / DFS / Connectivity Analysis)
  // ---------------------------------------------------------------------------

  /**
   * Returns a live ExplorationGraph view conforming to the BFS/DFS contract.
   * Reads dynamic state directly so changes are instantly reflected in searches.
   */
  toExplorationGraph(directed = true): ExplorationGraph {
    return {
      directed,

      getVertices: (): readonly ExplorationVertex[] =>
        this.getVertices().map((v) => ({
          id: v.id,
          mandatory: v.type === 'Checkpoint',
        })),

      getNeighbors: (vertex: number): readonly ExplorationNeighbor[] =>
        this.getNeighbors(vertex).map((e) => ({
          vertex: e.to,
          edge: e.id,
        })),
    };
  }

  // ---------------------------------------------------------------------------
  // Private Validation & Storage Helpers
  // ---------------------------------------------------------------------------

  private _validateAndStoreVertices(vertices: readonly Vertex[]): void {
    const checkpointOrders = new Set<number>();

    for (const v of vertices) {
      if (v.id < 0 || !Number.isInteger(v.id)) {
        throw new Error(`Vertex id must be a non-negative integer; got ${v.id}.`);
      }

      if (this._vertices.has(v.id)) {
        throw new Error(`Duplicate vertex id: ${v.id}.`);
      }

      if (v.type === 'Checkpoint') {
        if (v.checkpointOrder === undefined || v.checkpointOrder <= 0) {
          throw new Error(`Checkpoint vertex ${v.id} must have a positive checkpointOrder.`);
        }

        if (checkpointOrders.has(v.checkpointOrder)) {
          throw new Error(`Duplicate checkpointOrder ${v.checkpointOrder} at vertex ${v.id}.`);
        }

        checkpointOrders.add(v.checkpointOrder);
      }

      this._vertices.set(v.id, { ...v });
      this._adj.set(v.id, []);
    }

    // Enforce contiguous 1-based order for all mandatory checkpoints
    if (checkpointOrders.size > 0) {
      for (let i = 1; i <= checkpointOrders.size; i++) {
        if (!checkpointOrders.has(i)) {
          throw new Error(`Checkpoint orders must be contiguous starting at 1; missing ${i}.`);
        }
      }
    }
  }

  private _validateAndStoreEdges(edges: readonly Edge[]): void {
    for (const e of edges) {
      if (this._edges.has(e.id)) {
        throw new Error(`Duplicate edge id: "${e.id}".`);
      }

      if (!this._vertices.has(e.from)) {
        throw new Error(`Edge "${e.id}" references unknown vertex ${e.from}.`);
      }

      if (!this._vertices.has(e.to)) {
        throw new Error(`Edge "${e.id}" references unknown vertex ${e.to}.`);
      }

      if (e.distance < 0 || !isFinite(e.distance)) {
        throw new Error(`Edge "${e.id}" distance must be >= 0 and finite.`);
      }

      if (e.baseTime < 0 || !isFinite(e.baseTime)) {
        throw new Error(`Edge "${e.id}" baseTime must be >= 0 and finite.`);
      }

      if (e.fuelCost < 0 || !isFinite(e.fuelCost)) {
        throw new Error(`Edge "${e.id}" fuelCost must be >= 0 and finite.`);
      }

      if (!Number.isInteger(e.difficulty) || e.difficulty < 1 || e.difficulty > 5) {
        throw new Error(`Edge "${e.id}" difficulty must be an integer in [1,5]; got ${e.difficulty}.`);
      }

      this._edges.set(e.id, { ...e });
      this._insertAdj(e.from, e.id);

      // Undirected edge: create synthetic reverse edge marked with '~rev'
      if (!e.directed) {
        const rev: Edge = {
          id:         `${e.id}~rev`,
          from:       e.to,
          to:         e.from,
          distance:   e.distance,
          baseTime:   e.baseTime,
          fuelCost:   e.fuelCost,
          difficulty: e.difficulty,
          status:     e.status,
          isShortcut: e.isShortcut,
          directed:   false,
          speedCap:   e.speedCap,
        };

        this._edges.set(rev.id, rev);
        this._insertAdj(e.to, rev.id);
      }
    }
  }

  /**
   * Insert edge ID into adjacency list maintaining lexicographical order.
   * Uses binary insertion for efficiency.
   */
  private _insertAdj(vertexId: number, edgeId: string): void {
    const list = this._adj.get(vertexId);

    if (!list) {
      this._adj.set(vertexId, [edgeId]);
      return;
    }

    let lo = 0;
    let hi = list.length;

    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (list[mid] < edgeId) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    list.splice(lo, 0, edgeId);
  }

  private _requireVertex(id: number): Vertex {
    const v = this._vertices.get(id);
    if (!v) throw new Error(`Unknown vertex: ${id}.`);
    return v;
  }

  private _requireEdge(id: string): Edge {
    const e = this._edges.get(id);
    if (!e) throw new Error(`Unknown edge: "${id}".`);
    return e;
  }
}
