# Engineering Contract (`AGENTS.md`)

This document defines the mandatory git, worktree, verification, and pull-request contract for all contributors and parallel workers in `starbuster`.

## Branch and Worktree Rules

1. **Never commit to `main`.** The `main` branch is protected by a GitHub Ruleset and advances only through squash-merged pull requests that pass CI.
2. **One unit of work, one worktree, one branch, one PR.** Parallel workers never share a checkout.
3. **Create every worktree with `scripts/agent start <type>/<slug>`.**
   - Allowed `<type>` values: `feat`, `fix`, `chore`, `docs`, `perf`, `refactor`, `test`.
   - Worktrees live under `../.worktrees/stjarna/<type>/<slug>/`.
   - `start` automatically symlinks gitignored `.venv`, `web/node_modules`, and `data` from the primary checkout into the new worktree so local checks and builds run immediately.
4. **Clean up merged worktrees with `scripts/agent done <branch>`.** `done` removes only symlinks before deleting the worktree and never modifies the primary checkout's `.venv`, `web/node_modules`, or `data`.

## Task Seam (`scripts/task`)

Local development, `.githooks/pre-commit`, and `.github/workflows/ci.yml` share one interface:

- `./scripts/task fmt` — sort imports and format `starnoodle/` and `tests/`
- `./scripts/task fmt:check` — verify formatting without editing files
- `./scripts/task lint` — run `compileall`, strict `ruff check`, and `mypy starnoodle`
- `./scripts/task test:fast` — run unit tests under `tests/unit/` in four worker processes with `-W error::ResourceWarning`
- `./scripts/task test` — run full unit and local-data integration suite
- `./scripts/task build` — run `web/` sync, TypeScript typecheck, and Next.js production build
- `./scripts/task check` — run `fmt:check`, `lint`, `test`, and `build`

## Commits and Attribution

- Use Conventional Commits: `<type>(<scope>)?: <imperative summary>`.
- Keep the subject at most 72 characters with no trailing period. Explain why in the body.
- Never pass `--no-verify`. Both `.githooks/pre-commit` and `.githooks/commit-msg` enforce formatting, lint, tests, secret blocking, and commit syntax.
- Do not include automated-tool attribution, co-author trailers, or generator footers in source files, docs, commits, or pull-request metadata.

## Pull Request Checklist

1. Run `./scripts/agent check --fast` inside the worktree and verify zero errors.
2. Commit with `./scripts/agent commit "<subject>" "<body>"`.
3. Open the PR with Problem, Approach, Verification, and Skeptical Review Notes:
   ```bash
   ./scripts/agent pr --auto
   ```
4. Run `./scripts/agent land` from the worktree. The command waits for the check, the auto-merge and the production deployment, confirms that the live site serves the merged commit, updates `main`, and removes the worktree and branch.

## Deployment

- A merge to `main` deploys to production through the Vercel Git connection. Do not deploy by hand.
- Each pull request gets a preview deployment.
- `/api/version` returns the commit that the site was built from.
- `.github/workflows/smoke.yml` waits for each merged commit to go live, requests the main pages, and fails if one does not load.
- To undo a release, revert its commit in a pull request.
