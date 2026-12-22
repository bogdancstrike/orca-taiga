# ADR 0003: the plugin delivers the work, not the agent

- **Status:** accepted, 2026-12-22

## Context

When an agent finishes, a pull request should be opened and Taiga updated **as the person who is logged in**.

## Options

1. **Give the agent a Taiga token and let it report.** Task text written by others could then steer an agent that holds the person's access.
2. **The plugin's worker does it** after the agent stops. The worker already holds the login.

## Decision

Option 2. The agent commits, does not push, and writes `.orca-taiga/report.md` (first line: pull request title; rest:
summary). The report is the signal that the work is finished: an agent that stops to ask a question writes none.

## Consequences

- The token never reaches the agent, its prompt or its worktree.
- Each step can be retried alone, and one that already happened is found again instead of repeated.
- An agent that ignores the instruction is shown as stopped, with *Deliver now* for the person to press.
