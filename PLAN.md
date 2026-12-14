# Working plan

This file is the task list for the current batch of work. Read it before you
start a turn, and update a task's line in the same commit as the work it
describes. The chat is not the record: a long conversation gets shortened, and a
plan that lives only there is lost.

`ROADMAP.md` says what the product builds next. This file says what is being
worked on now, in order.

Last updated: December 14, 2026.

## P1: shipped in v2.0.1

| Task | Change | Pull request |
| --- | --- | --- |
| T15 | Name pages TraceGuard cannot analyze | #24 |
| T16 | Give the popup a focused score view | #29 |
| T17 | Run long AI jobs in the background | #30 |
| T18 | Show the vault lock state on the toolbar | #25 |
| T19 | Notify once at browser start when the vault is locked | #28 |
| T20 | State the cost of the vault lock | #26 |
| T21 | Open the dashboard from the lock screen | #27 |

The v2.0.1 changelog entry lists the user-facing change for each one.

## Done after P1, unreleased in 2.0.2

- Lock-screen polish in commit `1417197`: a lock icon on the toolbar, no
  **Open dashboard** button on the lock screen, and a two-line footer warning.
- Browser-start unlock reminder in commit `ea078a0`: one notice per browser
  start, kept on screen until dismissed, cleared after an unlock, and written in
  the saved language.

## Missing: the rest of P2 and P3

The P2 and P3 task list is not written down here yet. It existed only in the
chat, and the conversation was shortened before it was copied into the
repository. Restore the task IDs and their text from the user's copy, then work
them in order.
