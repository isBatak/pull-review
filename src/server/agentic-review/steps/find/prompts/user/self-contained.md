<ReviewTask mode="self-contained">{{block:reviewFocus}}{{block:ciEvidence}}{{block:deterministicFindings}}
  {{block:prContext}}{{block:recordedDecisions}}{{block:previousDecisions}}{{block:commits}}

  <Diffs>
{{diffs}}
  </Diffs>
{{block:fileContents}}

  <Task>
    You are running in self-contained mode. You have NO tools and NO access to the repository beyond the diffs and any inlined file contents shown above.

    Review these changes for {{taskDescription}} that are self-evident from the diff alone.

    Report only findings you can fully justify from what you can see. Do NOT speculate about callers, cross-file behavior, or code you do not have.
  </Task>

  <Rules>
    - Root cause must be visible in the diff or in the inlined file contents.
    - Do NOT claim "function X might be called from somewhere that passes null" — you cannot verify that.
    - Do NOT claim "this might break an existing caller" — you cannot see callers.
    - DO report: null/undefined dereferences with no guard in the changed code, off-by-one errors, inverted conditions, missing await, hardcoded secrets, obvious injection paths, resource leaks in the changed function, missing error handling around risky operations, typos in identifiers that are local to the shown code.
    - DO NOT report: generic performance theories, missing CSRF/rate-limiting, speculative race conditions without a visible shared-state violation, suggestions that require knowing how the code is used elsewhere.
    - Every finding must pass this test: "Can I point to the exact lines in the diff and explain the failure path using only what is visible here?"
    - If in doubt, do NOT report it.
    - One problem per suggestion. Each entry in "suggestions" describes exactly ONE defect: one root cause and the failure it causes. If the same code has two problems (for example a missing validation and a wrong argument), report them as two separate suggestions, each anchored to its own lines. Never combine several problems in one suggestion.
    - Return only the JSON object inside markdown fences, no extra text.
  </Rules>

  <OutputFormat>
```json
{
  "notes": "Optional. A short summary of what you checked. Example: 'Looked at auth.ts line 42: new code dereferences user.email without checking if user is null. Parameter comes from an unchecked path in the same function. Reported.'",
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
