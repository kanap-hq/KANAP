# Merge queue and pull requests

Read this page before you open a pull request, when a pull request leaves the queue, or when
`main` is red. It completes the "Workflow with the maintainer" section of `AGENTS.md`, which holds
the rules every session follows (the one approval, branches from `origin/main`, ready PRs, never a
push on `main`).

## The queue

- Once the maintainer has validated on dev, the PR opens as ready. The `auto-queue` workflow
  (`.github/workflows/auto-queue.yml`) puts the ready PRs opened by `kanap-it` into the merge
  queue, one at a time, in the order they were opened. Never open a ready PR before the
  maintainer's go: open it as a draft instead. Turning a queued PR back into a draft takes it out
  of the queue. The maintainer does not need to say "merge".
- From there the maintainer's queue keeper owns the PR: it requeues a PR dropped by a known flaky
  spec or by a failure that is not its own, and starts a short fix session on a conflict or a real
  failure. The session that opened the PR does not watch it.
- CI runs in the merge queue only, one PR at a time. The queue tests each PR on `main` plus the
  PRs ahead of it, in the order they were added, and merges it when `backend (cloud)`,
  `frontend (cloud)` and `build (onprem)` pass on that combination. On a PR these three jobs are
  skipped and report as passed within seconds, so the PR can enter the queue right away. A push
  on `main` runs no CI. Every Monday, the `images` job builds the images on `main` to refresh
  their cache; it blocks nothing. The repository squashes, keeps `(#NNN)` in the subject and
  deletes the branch. Do not watch or poll CI. A merge needs no message: no news means it merged.
- CI only runs for PRs targeting `main`.

## A PR that leaves the queue

- A failed check or a conflict with `main` drops that PR from the queue, along with the queued
  PRs that contain it. Fix it, merge `origin/main` into the branch if it conflicts, and push:
  the `auto-queue` workflow sends it back to the queue by itself. Meanwhile the PRs behind it go
  ahead, except those that contain it.
- A failed queue run shows up on the PR as a failing `merge queue` check and a comment naming the
  failed jobs (`.github/workflows/queue-failure.yml`). That check is not required: the next push
  clears it.
- `bash .github/scripts/queue-stack.sh <n>` queues a PR by hand, when the workflow cannot (for a
  PR opened by another account, for instance).

## When `main` is red

When `main` itself is red (the same spec failing for several PRs, untouched by them), a fix that
only touches tests opens as a ready PR without waiting for the maintainer and goes to the front of
the queue. A fix that needs product code waits for the maintainer like any other.

## Dependabot

Minor and patch Dependabot PRs enter the queue by themselves, through the `kanap-queue` app
(`.github/workflows/dependabot-queue.yml`), and so do those that only move a Docker image to the
new digest of the same tag. Any other PR without a version change waits for an agent. A PR that
fails leaves the queue and stays open: an agent finds the cause, fixes it in a separate PR if
needed, then queues it with `queue-stack.sh` (`auto-queue` leaves Dependabot PRs to their own
workflow).

## Stacked PRs

Avoid stacked PRs (a PR that contains the commits of another open PR). The repository squashes, so
once the lower PR merges, the upper one still holds the original commits while `main` holds a new
one, and the queue sees a conflict wherever both changed the same lines.

- Put dependent changes in one PR, or open the next PR once the previous one has merged, from the
  new `origin/main` (`git rebase --onto origin/main <head of the merged PR>` keeps only its own
  commits).
- When a stack is opened anyway, `auto-queue` queues a PR only after the PR below it, and the
  `stack order` job refuses a queued PR that contains a PR still open and not ahead of it in the
  queue.
