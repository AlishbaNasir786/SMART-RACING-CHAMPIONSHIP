
# Smart Racing Championship

## Architecture
- Python implements all algorithms and game logic. TypeScript, React, Vite, Tailwind CSS, Framer Motion, Recharts and Vitest implement/test the UI.
- Pure Python algorithm modules must not import UI/rendering code. `src/core` holds only transport types and car presentation metadata.
- The game, every Algorithm Lab workspace and Python experiments must call the same Python functions. No TypeScript algorithm or physics fallback.
- Implement course algorithms by hand; do not install algorithm libraries.
- Keep algorithms deterministic and expose operation counters and optional trace steps.
- Coordinate transport interfaces in `src/core/types.ts`/`src/shared/race-contracts.ts` and authoritative Python configuration before freezing them.
- `Project.pdf` is the full assignment brief and the source of truth for required behavior. Consult it alongside `DAA Project division.docx`; document and jointly agree on tunable values and rules left open by the brief.

## Ownership
- Jibran: all UI, BFS/DFS, generic heap, event queue/effects, experiments 1/4, preset comparison.
- Alishba: graph/costs, routing, engine/opponents, resources, ranking, generation, circuits, experiments 2/3/5.
- Both: shared interfaces/configuration, integration and cross-review.

## Verification
- Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run python:test` and `npm run build` after relevant changes.
- Unit tests live alongside core modules or in `tests/unit`; integration tests in `tests/integration`.
- UI tests in `tests/ui` use `// @vitest-environment jsdom`.
- Keep generated experiment outputs out of version control; retain reproducible inputs and seeds.
