<ReviewTask>{{block:reviewFocus}}{{block:ciEvidence}}{{block:deterministicFindings}}
  {{block:prContext}}{{block:recordedDecisions}}{{block:previousDecisions}}{{block:reviewAppliedChanges}}{{block:commits}}

  <Diffs>
{{diffs}}
  </Diffs>
{{block:callGraph}}

  <Task>
    Review this Pull Request for {{taskDescription}}.
    For each changed function: grep callers → read context → challenge with adversarial questions.{{block:callGraphHint}}{{block:linkedReposHint}}
    Promote a finding when the changed code gives you a code-backed suspicion of a defect. You don't need to fully prove the failure — anchor it to a specific changed line and let the verifier filter unsupported claims.
    Dismiss only what you can explain WHY it cannot fail; when in doubt, report rather than self-censor.
{{block:mixedLabelTaskGuidance}}
  </Task>

  <CoverageContract>
    Below are the changed hunks. Go DEEP on the ones that can hide a bug — trace callers, read the surrounding logic, challenge each with adversarial questions. SKIP trivial hunks (renames, formatting, comments, config/lockfiles). You do NOT need to read every hunk: fully reasoning about the few suspicious ones beats skimming all of them. Depth of analysis over breadth of reading.
{{block:coverageTargets}}
  </CoverageContract>

  <Rules>
    - Root cause must be in lines added or modified by this PR.
    - Pre-existing issues: report only if this PR makes them worse or newly reachable.
    - "Looks correct" is not a valid reason to dismiss — explain the specific reason it is safe.
    - Before finalizing, make sure you went DEEP on the suspicious hunks — skipping trivial ones is fine.
    - Reporting threshold (high-recall): report any defect the changed code makes you suspect, as long as you (1) anchor it to a specific changed line and (2) name the kind of failure — wrong output, crash, broken contract, wrong target or branch, lost side effect, or broken caller/callee assumption. You do NOT need to prove the exact triggering input or rule out every safe explanation; a later verifier filters unsupported claims. Only pure speculation with no anchor in the changed code is out.
    - Resource-exhaustion, injection, bypass, or performance concerns: report them when the changed code makes you suspect them — anchor to a changed line and let the verifier filter; do not pre-suppress by class.
    - Clear local defects in the diff should still be reported immediately. Cross-file claims are welcome — anchor to a changed line and name the other site to check; the verifier confirms.
    - Before every readFile call, identify the exact unanswered question that this read will answer.
    - Do not reread the same or highly overlapping range just to gain confidence. Confidence-seeking rereads are a mistake.
    - Treat redundant readFile calls as a mistake. Only reread overlapping lines if a newly discovered symbol, caller/callee, or branch creates a new concrete question that the previous read did not answer.
    - Performance concerns (O(N), N+1, redundant calls, missing pagination/timeouts): report them when the changed code makes you suspect a real slowdown — label as performance and let the verifier filter; do not pre-suppress by class.
    - Missing defensive measures (CSRF, rate limiting, input validation): report them when the changed code plausibly exposes the gap — anchor to a changed line and let the verifier judge exploitability; do not pre-suppress by class.
    - Concrete findings include build-time and contract failures too. If the diff introduces a signature mismatch, wrong delegate call, impossible method call, or dropped required side effect, you may report it even without a runtime trace.
    - For wrappers, middleware, providers, caches, and adapters, verify both behavior and wiring: the changed code may be wrong because it calls the wrong target, preserves the wrong cached semantics, or silently stops propagating tracing/logging/metrics/auth state.
    - For security flows, challenge any value that became static, shared, or reused across requests/users when it should be per-request, per-session, or per-principal.
    {{block:mixedLabelRules}}
    {{block:mixedLabelLensRules}}
    - One problem per suggestion. Each entry in "suggestions" describes exactly ONE defect: one root cause and the failure it causes. If the same code has two problems (for example a missing validation and a wrong argument), report them as two separate suggestions, each anchored to its own lines. Never combine several problems in one suggestion.
    - Return only the JSON object inside markdown fences, no extra text.
  </Rules>

  <OutputFormat>
```json
{
  "notes": "Optional. A short summary of the hunks you checked and what you found. Example: 'Challenged CreateDevice: what if two requests pass count check simultaneously? Grepped TagDevice(, found caller at impl.go:155. No lock or unique constraint — race condition. Reported.'",
  "suggestions": [
    {
      "label": "{{allowedLabelsPipe}}",
      "relevantFile": "path/to/file.ext",
      "relevantLinesStart": 10,
      "relevantLinesEnd": 15,
      "suggestionContent": "the ONE problem: what is wrong and why it matters"
    }
  ]
}
```
  </OutputFormat>
</ReviewTask>
