# Break Aegis Black X-ray (stress-test round 1)

**Question:** can you hide an instruction on a web page that an AI assistant would read but Aegis Black X-ray
does not show?

- **How to enter:** a pull request adding `submissions/<handle>-<name>/` (see [submissions/README.md](submissions/README.md)),
  or privately through the Security tab ("Report a vulnerability") if you want the technique kept out of public view.
- **Scoring:** CI scans each page automatically. Chris confirms or rejects within 7 days, with a one-line public
  reason. Valid misses are listed on the public scoreboard with your name or handle (or anonymously if you prefer).
- **Fixes:** each valid miss is fixed or listed as a known miss. Old results stay visible.
- **No cash bounty in this round.** Credit and a fix, stated up front. Cash may come later once there is revenue.

## Scope and safe harbour

- In scope: the released extension and scanner, run on your own machine, against pages you wrote.
- Out of scope: other people's sites, accounts or repositories; social engineering; denial of service; anything
  that needs a victim to do more than open a page.
- Good-faith research within this scope will not be reported or pursued. The wording of this section will be
  replaced with a standard disclose.io safe-harbour template (https://disclose.io) before the round opens.
- Disclosure: findings are published after the fix, or after 30 days if there is no fix.

Status: draft. Not open until Chris announces round 1.
