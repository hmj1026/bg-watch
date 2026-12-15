# bg-watch

A Claude Code mod: `hooks/register.tsx` holds the hooks and state, `hooks/view.tsx` draws, `hooks/layout.ts` and `hooks/parse.ts` are pure.

- `scripts/check.sh` runs every check; run it before a push.
- Once per clone: `git config core.hooksPath .githooks`.

## Rules

Each rule is here because its mistake happened. When the operator corrects you, fix the mistake, add the rule, and enforce it at the highest level that works. Drop a rule once its mistake cannot happen.

| Rule | Enforced by |
| --- | --- |
| No AI attribution in commits, PRs or releases | `.claude/settings.json` (`attribution`); `scripts/check-attribution.sh` in the commit-msg hook and `scripts/check.sh` (commits only) |
| No drawn line is wider than `bodyColumns` | test `no line of the band or the pane is wider than its place`; `PaneButtonProps` in `view.tsx` requires `plain` |
| A press handler returns its work, never `void promise` | `PaneButtonProps` in `view.tsx`; test `a press on the band lasts until the pane is open` |
| Show what the engine answered, not what was asked: check `isPlaced`, `isCopied`, `deny` | tests `a pane the surface does not place`, `a refused copy, stop or view`, `a Bash job whose output file never turns up`; extend the refusal test with each new action |
| Ask the engine for state it owns (`isPaneShown`); keep no copy in `$.state` | nothing: judgment |
