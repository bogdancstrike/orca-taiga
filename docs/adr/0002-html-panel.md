# ADR 0002: an HTML panel instead of Orca's components

- **Status:** accepted, 2026-12-22 (replaces the 0.1 panel)

## Context

Moving cards by dragging them was a requirement for 0.2. Orca's components panels have no drag and drop,
and no control over layout that a board with swimlanes, avatars and a properties column needs.

## Decision

The panel is an HTML page in Orca's isolated frame, drawn with a vendored, unminified copy of Preact. Orca still
compiles the TSX, so there is no build step. Colours, fonts and radii come from Orca's `--orca-*` theme variables.

## Consequences

- Dragging, keyboard moves and a two-column item page are possible.
- Accessibility and theming are now ours to keep right; Orca's `plugin check` no longer covers the screens,
  so `npm run test:ui` drives the page in Chrome.
- Third-party code in the repository: `src/ui/vendor` (Preact 10.29.0, MIT).
