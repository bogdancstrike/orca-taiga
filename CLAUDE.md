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

## Engineering principles

These apply to everyone who works here.

| Principle | Requirement |
| --- | --- |
| Code quality | Clean, readable, maintainable and extensible |
| File size | Target 150 lines, maximum 200 with justified exceptions |
| Architecture | Modular, loosely coupled, highly cohesive |
| Design principles | SOLID, DRY, KISS, YAGNI |
| Security | Secure by design and secure by default |
| Testing | Comprehensive, meaningful and reproducible |
| Documentation | Keep documentation synchronized with implementation |
| Configuration | Externalized, validated and environment-specific |
| Observability | Structured logs, metrics and distributed tracing where applicable |
| Reliability | Explicit failure handling and graceful degradation |
| Dependencies | Minimal, justified and maintained |
| Collaboration | Clear ownership and communication between agents |
| Validation | Evidence-based decisions and verified results |
| Technical debt | Explicitly identified, documented and justified |
| Delivery | Independently reviewed and tested before approval |

### File size

200 lines is the default limit. Cohesive test suites, database migrations, generated or vendored code and declarative
configuration may exceed it. Any other exception is listed here with its reason. Do not split a cohesive component only to meet the number.

Known debt, over the limit before this rule existed: `src/state.ts`, `src/worker.ts`, `src/ui/item.tsx`, and slightly
`src/ui/work.tsx`, `src/protocol.ts` and `src/delivery.ts`. Do not grow them; split along a real boundary when a task changes them substantially.

## Team

Agents are defined in [.claude/agents](.claude/agents). Use only those a task needs; a small fix does not need all five.

| Responsibility | `software-architect` | `implementation-engineer` | `qa-engineer` | `code-reviewer` | `devops-engineer` |
| --- | --- | --- | --- | --- | --- |
| Architecture and ADRs | P | S | — | S | S |
| Task decomposition | P | S | S | — | S |
| Feature implementation | — | P | — | — | — |
| Unit tests | — | P | S | S | — |
| Integration tests | S | S | P | S | S |
| E2E tests | — | S | P | — | S |
| Chaos tests | S | — | P | — | S |
| Performance tests | S | S | P | — | S |
| Code review | S | — | — | P | S |
| Security | P | S | S | P | S |
| Infrastructure | S | — | — | — | P |
| CI/CD | — | — | S | — | P |
| Observability | S | S | S | S | P |
| Release readiness | S | — | P | P | P |

P: primary. S: supporting.

**Order of work:** design → implement with unit tests → review and QA in parallel → fix → verify again → release readiness.

- Every file has one owner at a time. Agents working in parallel never edit the same file.
- Findings go to the owner, who fixes them. The one who reported a finding confirms the fix.
- Work is done when acceptance criteria are verified, no Critical or High finding is open, tests pass and documentation is current.
- When agents disagree, `software-architect` decides technical questions. Scope, cost and releases are the user's decisions.
