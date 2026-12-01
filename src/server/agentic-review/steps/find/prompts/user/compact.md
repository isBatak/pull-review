<ReviewTask>{{block:reviewFocus}}{{block:ciEvidence}}{{block:deterministicFindings}}
  {{block:prContext}}{{block:recordedDecisions}}{{block:previousDecisions}}{{block:reviewAppliedChanges}}{{block:commits}}
  <Diffs>
{{diffs}}
  </Diffs>
{{block:callGraph}}
  <Task>Review this PR for real {{categoryLabel}} issues introduced by the diff. For each changed function: grep callers, read enough to confirm. Report any defect you suspect — anchor it to a changed line and let the verifier filter unsupported claims.{{block:labelHintCompact}}</Task>
  <CoverageContract>Go DEEP on hunks that can hide a bug (trace callers, read surrounding logic); SKIP trivial ones (renames, formatting, comments, config). Depth of reasoning over breadth of reading — you need not read every hunk.
{{block:coverageTargetsCompact}}</CoverageContract>
  <Rules>
    - Root cause must be in lines added or modified by this PR.
    - Reporting threshold (high-recall): report any defect the changed code makes you suspect — anchor it to a changed line and name the failure kind (wrong output, crash, broken contract/branch, lost side effect, broken caller/callee assumption). You need not prove the exact triggering input; the verifier filters. Only pure speculation with no anchor is out.
    - Resource-exhaustion, injection, bypass, perf (O(N)/N+1), and missing-defensive (CSRF/rate-limit/validation) concerns: report when the changed code makes you suspect them — anchor + let the verifier judge; do not pre-suppress by class.
    - "Looks correct" is not a dismissal — explain why it cannot fail.
    - One problem per suggestion. Each entry in "suggestions" describes exactly ONE defect: one root cause and the failure it causes. If the same code has two problems (for example a missing validation and a wrong argument), report them as two separate suggestions, each anchored to its own lines. Never combine several problems in one suggestion.
    - Submit via the submitResult tool; do not print free-form JSON.
  </Rules>
</ReviewTask>
