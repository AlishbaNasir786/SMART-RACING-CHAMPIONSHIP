# Car selection

The Race entry opens the garage before the first setup. Select a car and continue; the choice persists across navigation and championship rounds. Change car from setup; active races retain their prepared chassis. Setup exports include the optional `carId`, so previous requests without a chassis preserve their existing behavior.

`src/core/cars.ts` contains the shared deterministic profiles, used by both RaceEngine and the supplied-route RouteRace demo. These are educational gameplay values, not actual F1 telemetry. No changes to the frozen `types.ts` or `config.ts` are needed.

| 2024 chassis | Speed (m/s) | Acceleration (m/s²) | Difficulty penalty |
| --- | --- | --- | --- |
| Ferrari SF-24 | 89 | 13 | 0.09 |
| McLaren MCL38 | 85 | 16 | 0.055 |
| Red Bull RB20 | 87 | 14.5 | 0.07 |

Road target speed = profile speed × active nitro multiplier / (1 + difficulty penalty × (effective difficulty − 1)). Existing corner/braking limits and speed restrictions still apply. Acceleration uses the profile value and the existing nitro multiplier. Displayed stability is the percentage of base speed retained at difficulty 5: round(100 / (1 + 4 × penalty)). Base speed is displayed in km/h (m/s × 3.6).

Shared fuel consumption, 100-unit tank, 3-charge nitro capacity, nitro effect, checkpoints, event handling, refuelling and resource planner feasibility are unchanged. Car selection does not change fuel burn; the planner continues using the same physical model. In chassis-enabled production races, all racers use these profiles: player selects, main-route bot uses RB20, shortcut bot MCL38, shortest-distance bot SF-24. Strategy and racer IDs remain unchanged.

Official launch imagery and transparent team profiles are bundled locally under `public/cars` for offline use. Source attribution is in `public/cars/CREDITS.md`. In-race cars use the existing top-down renderer with selected primary and secondary livery colors.

The main garage showcase embeds actual interactive 3D models from Sketchfab; the previous layout, selection cards and game integration remain intact. Each chassis loads its own matching model. Native viewer controls support orbit and zoom; the surrounding UI provides camera reset and fullscreen. These community models are visual representations, not manufacturer CAD. The 3D viewer requires internet access; the game logic and local images remain local. Artist attribution remains visible below the viewer.

The pinned 1.12.1 Viewer API controls the embedded scene. On `viewerready`, all three cars use the same Sketchfab `clean_dark` studio backdrop (`51af6a870cce449eb75b0345feebaebb`), retaining authored ground shadows where available. Red Bull's author disabled ground shadows, so a soft composited contact patch is projected from the published ground plane using `getWorldToScreenCoordinates`. Three points determine the patch's orientation and scale as the camera moves; updates run at 10 Hz with at most one batch pending, and stop when inactive or unmounted. This is a seamless photographic studio, with a neutral floor rather than a colored void. Transparent mode was checked in Chrome and rejected because these embeds display a checkerboard instead of the local studio behind them.

The studio stays visible with a small loading status until the interactive model is ready. No placeholder car photograph is displayed. If loading fails, retry is offered. Full interactive 3D still depends on network transfer, decoding and GPU preparation.

These models are cross-origin Sketchfab embeds, not local GLB/glTF assets. The app cannot access or persist the iframe's geometry/textures in its own localStorage, IndexedDB or service-worker cache. Ferrari SF-24 and McLaren MCL38 are marked `isDownloadable: false` by Sketchfab's public model API. Local binary caching requires legitimately obtained GLB/glTF model files and a local renderer; storing embed URLs does not cache the models. No model-cache claim or localStorage flag is used as a substitute.

The browser preconnects to Sketchfab and preloads the SDK from the initial document. All three chassis initialize when the garage mounts, including unselected cars. Inactive viewers keep their layout dimensions to allow initialization, but are invisible, inert and excluded from accessibility navigation. Once prepared, inactive renderers stop; selecting them resumes their existing iframe without another download. Reset restores the captured camera through the API. After the first visit, App retains the garage outside the screen-keyed motion container for the rest of the app session. Navigating away, confirming a car or returning from setup hides the same garage and stops every viewer, turntable and contact-shadow timer. Returning resumes the selected iframe with its existing camera and ready state, without initializing the models again. Only app unmount releases the viewers and SDK listeners. This is an in-memory session cache; a full page refresh still initializes the remote viewer again.

The visible model uses an explicit camera orbit (`model-turntable.ts`) around Sketchfab's vertical Z axis, with a 24-second revolution. Native `autospin` is disabled. The loop reads the current camera and rotates its horizontal position while preserving height, target and radius, so zoom/pan remain usable. API updates are limited to 30 per second with one pending update at a time. Hidden/unmounted viewers cancel their animation loop and ignore late replies. Selecting a cached car restarts its orbit. Reset moves the camera instantly to its initial view, then rotation continues.

3D sources (embedded through the provider's public viewer, not downloaded or modified):
- Ferrari SF-24 by Project 212: https://sketchfab.com/3d-models/eccf78a17c0548a7bc44e1f2ea227a99
- McLaren MCL38 by Project 212: https://sketchfab.com/3d-models/ccc051d7204843918443de4069c77472
- RB20 by bachlamanh406 (CC BY 4.0): https://sketchfab.com/3d-models/2b81733c08c847a58ed531566688a464
