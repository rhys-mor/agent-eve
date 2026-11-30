# Plan: make the Code Reviewer's redaction test able to fail (#833)

- **Issue:** #833 - _The Code Reviewer's redaction test cannot fail: its fixture never contains the secret it
  asserts is absent_
- **Branch:** `fix/833-redaction-test-can-fail`, cut from `origin/main @ f23638f`
- **Scope:** the test and nothing else. The redactor itself is correct and separately tested; no source change.

## Why this exists (from #833)

`tests/dark-factory/reviewer-code-wiring-814.test.ts` has exactly one `renderFinding` call, and its fixture hands
the redactor a finding that contains no credential:

```ts
finding: "the provider is constructed inline",        // no secret in it
...
expect(rendered).not.toContain(SECRET);               // holds whatever the redactor does
```

So the behaviour the test's own name claims - _replaces a configured credential value with a marker_ - is never
exercised, and nothing requires a marker to appear. The redactor could be deleted and this test would stay green.

The sibling written for the Security Guard does it correctly (`finding: \`hard-coded token ${SECRET} in source\``plus an assertion that`[redacted]`appears), so the pattern exists in this repo and #814's file diverged from it.
It also omits the Security Guard's other case: with nothing configured, no`[redacted]` may appear, because an
empty value would match everywhere.

## The change

| file                                                  | change                                                                                                   |
|:------------------------------------------------------|:---------------------------------------------------------------------------------------------------------|
| `tests/dark-factory/reviewer-code-wiring-814.test.ts` | the fixture's finding carries the credential; the marker is asserted; the empty-credential case is added |

Two lines are already prepared for the first half - carried over from the work that missed PR #830 - and they
were verified in that session: with them the file's 19 assertions passed. The empty-credential case is lifted in
shape from the Security Guard's, not invented here.

**No source change.** `redactCredentials` and `credentialValues` are R4b-i's, tested there, and untouched.

## Acceptance criteria mapping (#833)

| AC                                                                                                         | how it is proven                                                                                       |
|:-----------------------------------------------------------------------------------------------------------|:-------------------------------------------------------------------------------------------------------|
| the fixture's finding carries the credential, so the assertion can fail if the redactor stops replacing it | the finding interpolates `SECRET`; removing the redaction from `renderFinding` turns the case red      |
| the marker's presence is asserted, not only the secret's absence                                           | `expect(rendered).toContain("[redacted]")`                                                             |
| the empty-credential case is covered                                                                       | a case with `{}` that asserts no `[redacted]` appears (an empty value would match everywhere)          |
| the guard is proven live, and the rest of the suite is unaffected                                          | a mutation check: strip the redaction, watch the case flip, restore byte-for-byte; then the full suite |

**AC4 is the same requirement #833 puts on the fix, and the same one #815's own guard missed** - the reason this
issue exists is a test that was never seen to fail, so the proof here is a mutation rather than a green run.

## Risks

- **Another vacuous fixture.** Guarded by AC4: the case must be shown to fail with the redaction removed, using a
  mutation that is asserted to have reached disk before its result is trusted.
- **The redactor is blunter than the risk bullet first claimed, and I checked rather than assumed.**
  `redactCredentials` drops only BLANK values (`length > 0`) and then replaces every occurrence via
  `split`/`join`, so any non-blank value is redacted wherever it appears - there is no minimum length. That makes
  the empty-value case a real guard (a blank value would insert the marker between every character) rather than a
  formality, and it means the fixture should use a realistic value as the Security Guard's does.

## Gate

Plan approval (opt-in, #378). On approval: RED the two failing cases, GREEN them, then prove the case is live by
mutation, then the targeted suite, `tsc`, cspell over the changed file, and the full suite before any PR.
