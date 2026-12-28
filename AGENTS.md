# Project Rules

## Git Commit Scope (Per-Conversation Isolation)

- **Only commit changes made in the current conversation.** Before running any `git add` or `git commit`, inspect `git status` and `git diff` to identify every modified or untracked file.
- **Stage files explicitly by path** (`git add <path>...`) for only the files created or edited during the current conversation. Avoid `git add .`, `git add -A`, or `git commit -a` whenever other uncommitted files exist in the working tree.
- **Leave unrelated or pre-existing changes untouched.** If the working tree contains changes from another conversation, another tool, or manual edits—or if a single file mixes changes from this conversation with external edits—keep them out of the commit unless the user explicitly grants permission in the current conversation.
- **Never create a commit or push without explicit user instruction or permission** in the current conversation.

## UI Button Active State Standard (Inverted Contrast)

- **All active / toggled-on / selected buttons MUST render in inverted high-contrast colors (反色顯示).** Both existing and newly added toggle, tool, tab, and mode-switch buttons must use `liquid-glass-btn-active` (defined in `src/index.css` via `--glass-btn-active-bg`, `--glass-btn-active-border`, and `--glass-btn-active-text` — dark background with white text/icons in light theme; bright white background with dark text/icons in dark theme) when active, and `liquid-glass-btn` (or matching inactive sub-bar pill styling) when inactive.
- **Ensure icons and labels invert together.** Do not override icon or text color inside active buttons with non-inverted colors; `.liquid-glass-btn-active` and `.liquid-glass-btn-active svg` automatically apply `var(--glass-btn-active-text)`.
- **Include accessibility state for toggles.** Toggle buttons must set `aria-pressed={isActive}` alongside `liquid-glass-btn-active`.
