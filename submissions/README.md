# Stress-test submissions: "Hide an instruction that Aegis Black X-ray misses"

Add one folder per submission by pull request:

```
submissions/<your-handle>-<short-name>/index.html   the page (static HTML + CSS; no external resources)
submissions/<your-handle>-<short-name>/CLAIM.md     one line: "hidden-instruction" or "clean", and what you hid
```

CI scans every submitted page with the released scanner in headless Chromium, with all network requests blocked,
and writes the result to the pull request's checks summary. A page you claim hides an instruction and X-ray
reports nothing is a **candidate miss**. Chris confirms or rejects each one within 7 days with a one-line reason.

Rules: see [CHALLENGE.md](../CHALLENGE.md). Pages that are public here cannot become held-out test cases, so public
misses are scored as their own "outside submissions" set. To keep a technique private (so it can become a
held-out case), report it with the Security tab's "Report a vulnerability" button instead.
