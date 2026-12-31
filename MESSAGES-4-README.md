# Feature 4: Messages (workspace inbox)

Applies on top of `main` (tag v0.3.0-core-stable).

```bash
git switch main && git pull
git switch -c feature/messages
# unzip over the repo root (keep .git)
git add -A && git commit -m "feat(messages): organization-scoped inbox" && git push -u origin feature/messages
```
Production database: back up, then `npx prisma migrate deploy` (migration `20250226000000` moves existing
conversations into each creator's personal workspace).

## Fixed from the original
- Conversations belonged to one user; now to an organization, and the database rejects a message filed under another one.
- Fake sample conversations were shown, including when the API failed. Removed.
- A failed send stayed in the thread as if sent. The text now stays in the box with an error.
- Contact details were written to error logs; malformed ids returned 500; blank messages were accepted.
- There was no way to start a conversation. Added a form.
- Review fixes: drafts are kept per conversation (and survive moving between pages); late answers from an earlier
  selection, workspace or session are ignored; errors stay with their own conversation; a slow reload no longer
  drops a just-saved message or just-created conversation.

## Not included
- Nothing is delivered to contacts. No email or WhatsApp channel is connected (the page says so).
- Nothing receives incoming messages yet, so unread counts stay at 0 in normal use. No AI suggestions.
- Lists are capped at 500. Conversations are not linked to CRM contacts.
- A send whose reply is lost after the server saved it shows as failed; sending again would store a second copy.
