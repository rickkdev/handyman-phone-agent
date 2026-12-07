# Project instructions

## Keep GitHub synchronized

- Commit completed project changes and push them to GitHub before handing the task back, unless the user explicitly requests otherwise.
- Push every commit you create immediately to the current branch's configured upstream. If no upstream exists, set it on the existing `origin` remote.
- Do not leave completed work only in the working tree or as unpushed local commits.
- Run the checks appropriate to the change before committing. For application changes, run `npm run verify`.
- Before pushing, inspect the staged files for secrets and local runtime data. Never commit `.env` files, credentials, `.local/`, databases, or `.audit/` artifacts.
- After pushing, verify that the local branch and its remote branch point to the same commit and that the working tree is clean.
- If a push fails, preserve the work and report the exact blocker. Do not claim synchronization succeeded. Do not force-push or overwrite remote changes without explicit authorization.

## Reference project

Keep `../phone-agent-template` and its `.env` unchanged. Read only the required development credentials server-side. Do not alter its phone numbers, assistants, or webhooks.

Real calls, messages, number purchases, number registration or migration, and deployment require explicit authorization for that action.
