# PARKED: GitHub incident — #759's live e2e and the PR

Parked 2026-11-25 while GitHub had an unresolved **critical** incident
("Investigating degraded experiences across GitHub products", high database load).
Components at fault: **Issues = MAJOR OUTAGE**, **Pull Requests = MAJOR OUTAGE**,
Actions = partial, Git Operations / Webhooks = degraded.
Status page: https://www.githubstatus.com/  ·  API: https://www.githubstatus.com/api/v2/status.json

Evidence it is theirs, not ours: on the same endpoint and token, **GETs return 200 and writes
return 500**. The same calls (plan comments, Approved comments, labels) succeeded earlier the same
day on WebFeedPOC#262 and #264.

## State at park time

- Work tree: `C:\Users\cuill\agent-eve`, branch **`fix/awaiting-signoff-759`**
- HEAD: **`0ab67a5`** — complete: tasks 1, 3, 3b, 4, 5, 6, 7 + ADR 0098 + the plan amendments
- **1 commit unpushed** (`0ab67a5`, the plan amendments) — the push is a blocked write
- Suite at last full run: **3176 passed / 56 skipped / 0 failed**; tsc clean; cspell clean;
  ADR integrity 9 passed
- **`fix/awaiting-signoff-759` is 0 behind main** (`32a5b03`)
- Ledger: clean, **no stale claims** (verified `no-claim` on local-promotion-site#39)
- `fix/756-empty-fix-pass` @ `08fe9ab`: the #756 RED, pushed, control passing (2 failed | 1 passed)

## The one thing still unproven

#759's acceptance criterion — **a finished run leaves `awaiting-signoff`** — has **never been
observed live**. Three e2e attempts on WebFeedPOC ended `blocked` at the check-wait (that repo's
e2e does not settle inside the 20-minute bound), and the wiring landed after the first of them.
The label is applied **only on a `done` verdict**, so it needs a repo whose checks finish green.

## Resume checklist, in order

```bash
# 1. Has the incident cleared? Writes must return 200/201, not 5xx.
curl -s -o /dev/null -w '%{http_code}\n' -X POST \
  -H "Authorization: token <pat>" -d '{"body":"probe"}' \
  https://api.github.com/repos/ricardoblackskye/local-promotion-site/issues/40/comments

# 2. Push the parked amendments.
cd /c/Users/cuill/agent-eve
git -C . push origin fix/awaiting-signoff-759        # 0ab67a5
git ls-remote --heads origin fix/awaiting-signoff-759 # verify remote == local

# 3. The e2e, from THIS branch (the runner executes from the work tree, so the fix must be
#    checked out). Issue: local-promotion-site#40, the known-good story, no dark-factory label.
bash "$LOCALAPPDATA/Temp/lps40-run.sh"

# 4. It parks for approval. Approve (exact wording "Approved"), then RESUME — a park HOLDS the
#    claim; an ABORT releases it (then a fresh run is required, not --resume).
bash "$LOCALAPPDATA/Temp/lps40-run.sh" --resume

# 5. The assertion: #40 must show `awaiting-signoff` BESIDE df:done, plus a comment naming the PR
#    and asking for Approved/Rejected. NOT df:done removed + df:running added + a dispatch notice.
#    It can also take a DoD re-entry (--resume) once the PR's checks settle.
# 6. Then GATE 6: the PR for fix/awaiting-signoff-759 (carries Closes #759, ADR 0098, the tasks).
```

## Other parked items (all GitHub writes)

| Item | Action when writes return |
| --- | --- |
| WebFeedPOC#264 | stale `df:running` (its DELETE 500'd) — remove it |
| WebFeedPOC#263 | #262's PR — close unmerged (the e2e choice: test only, not a candidate) |
| agent-eve#759 | two comments left by the misdirected run — delete via `DELETE /repos/.../issues/comments/{id}` |
| `fix/756-empty-fix-pass` | GREEN still to write (retry + report an empty fix pass); RED is pushed |

## Not blocked (local only, if wanted before then)

- #756's GREEN: retry once on an empty pass, and record that nothing was produced. The finding
  cannot become a third `FindingDisposition` status (`"resolved" | "accepted"` only), so it is a
  behavioural change, not an enum change.
- The prose sweep belongs **in the gate** as a step: `behaviour` slipped past cspell today and the
  sweep caught it.
