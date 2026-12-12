# Aegis Black X-ray privacy policy

Last updated: 12 December 2026

Aegis Black X-ray does not collect, store, sell or send any data.

- It runs only when you click its toolbar button, and only on the tab you clicked it on.
- It reads that page inside your browser to look for hidden text, shows you the result, and forgets it when the popup closes.
- It makes no network requests of any kind: no analytics, no crash reports, no remote configuration, no update checks of its own. The extension's own security policy blocks network connections (`connect-src 'none'`).
- It asks for two permissions: `activeTab` (access to the current tab after you click) and `scripting` (to run the scan in that tab). It cannot see other tabs, your history, cookies or passwords.
- "Copy report" puts the report on your clipboard. Where it goes from there is up to you.

The source code is public under the MIT licence, so you can check all of this yourself.
