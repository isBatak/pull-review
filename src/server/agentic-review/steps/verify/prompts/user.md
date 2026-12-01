{{block:evidenceBundle}}

You may use up to 6 tool-call steps.

Recommended approach:
1. Name the facts the finding relies on that the cited code does not show.
2. Read where each is decided: the definition, schema or type, the callers, the guard before it, the library.
3. Look for a comment, doc or test that states the criticized behavior is intended.
4. Return a final JSON verdict.

Output JSON:
```json
{
  "index": {{index}},
  "keep": true,
  "rationale": "why the evidence supports keep/drop",
  "confidence": "high|medium|low"
}
```
