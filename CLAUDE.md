# Taiga for Orca

An Orca plugin that shows Taiga boards in the sidebar and hands stories to coding agents. Specifications: [docs/](docs/README.md).

## Commands

```bash
npx tsc -p .                             # types
$ORCA_CLI_COMMAND plugin test .          # unit, worker and delivery tests
$ORCA_CLI_COMMAND plugin validate .      # manifest
npm run taiga                            # local Taiga, needs Docker
npm run test:ui                          # the panel in Chrome, needs the local Taiga
TAIGA_LIVE=1 $ORCA_CLI_COMMAND plugin test .   # also the real worker against it
```

## Project rules

- No build step: Orca compiles the TypeScript. Plugin code may import only `orca` and relative files.
- The panel (`src/ui`) has no network. All I/O is in the worker. Tokens never reach the panel, the logs or an agent.
- `src/taiga` knows nothing about Orca.
- Text from Taiga is untrusted: never render it as HTML, never run it, and mark it as data in prompts.
- Commit messages start with `feature:`, `fix:` or `docs:`.
- A version tag publishes a release to Orca's plugin list. Tag only when the user asks.

## File size

Target 150 lines per source file, 200 at most. Cohesive test suites, vendored code and declarative configuration may exceed it.

Known debt, over the limit before this rule existed: `src/state.ts`, `src/worker.ts`, `src/ui/item.tsx`, and slightly
`src/ui/work.tsx`, `src/protocol.ts` and `src/delivery.ts`. Do not grow them; split along a real boundary when a task changes them substantially.
