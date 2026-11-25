# Agent entry point

All agent documentation lives in `agent_docs/`. Before doing anything, read and follow
`agent_docs/AGENTS.md`. Do not add content to this file (owner rule R4: agent files live in
`agent_docs/`; this pointer is the approved exception).

@agent_docs/AGENTS.md

<!-- rtk-instructions v2 -->
# Command output

Command output here is condensed to save tokens, keeping every signal and
dropping costly noise. Treat it as the complete result: run commands
normally, and batch related commands into one call to avoid extra turns.
Truncated results state their recovery path in their own output. Re-run a
command as `rtk bypass <cmd>` only when its result is unusable: empty when
output was clearly expected, contradicting its exit code, or garbled.
<!-- /rtk-instructions -->