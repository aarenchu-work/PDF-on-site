# Project Rules

## Git Commit Scope (Per-Conversation Isolation)

- **Only commit changes made in the current conversation.** Before running any `git add` or `git commit`, inspect `git status` and `git diff` to identify every modified or untracked file.
- **Stage files explicitly by path** (`git add <path>...`) for only the files created or edited during the current conversation. Avoid `git add .`, `git add -A`, or `git commit -a` whenever other uncommitted files exist in the working tree.
- **Leave unrelated or pre-existing changes untouched.** If the working tree contains changes from another conversation, another tool, or manual edits—or if a single file mixes changes from this conversation with external edits—keep them out of the commit unless the user explicitly grants permission in the current conversation.
- **Never create a commit or push without explicit user instruction or permission** in the current conversation.
