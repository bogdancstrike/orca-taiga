# ADR 0001: a sidebar panel, not a tab in Orca's Tasks page

- **Status:** accepted, 2026-12-22
- **Checked against:** Orca 1.4.318, plugin host API 1.10

## Context

The request was to have Taiga in the Tasks page beside Jira and Linear. Those are built into Orca. The
plugin manifest names a `taskSources` contribution point for this, but it is **reserved**: it must be an
empty array, and Orca's authoring guide says task sources are "not buildable yet".

## Options

1. **Sidebar panel plus worker.** Supported and survives Orca updates.
2. **Fork or patch Orca.** Gives the exact placement, but has to be re-applied to an app that updates often.
3. **Take over the `view.tasks` action.** Supported, but hides Orca's own Tasks page and still cannot draw in it.

## Decision

Option 1. Taiga logic (`src/taiga`, `src/board.ts`, `src/launch.ts`) does not depend on the panel, so it
can back a real task source when Orca opens that extension point.

## Consequences

Taiga sits in the right sidebar, one click away from, but not inside, the Tasks page.
