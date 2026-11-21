# Legacy UI design audit

Date: 2026-11-21. Reference: owner-supplied Downloads/index.html and the initial redesign.
Scope: presentation only. Preserve the current font family, state, API calls and workflows.

## Findings and corrections

| Finding | Correction |
| --- | --- |
| White text on legacy amber buttons has only 3.19:1 contrast. | Retain blue primary actions; use dark amber warning text on pale amber, with existing icons and explanations. |
| Legacy control borders contrast 1.48:1 against white; sorter arrows contrast 1.42:1 against their header. Initial placeholders were faint. | Separate pale decorative borders from stronger control outlines; darken placeholders and sort indicators. |
| Component palette generation produces a muddy success background from dark green. | Explicit semantic background and border tokens, plus targeted green/gold preset-tag styles. |
| Tiny 10-11.5px metadata and 20px icon targets impede readability and interaction. | Preserve the font family; restore the application's 14px base, use 12-13px secondary labels, 36px standard controls, 28px small controls, and larger primary coarse-pointer targets. |
| Six summaries are cramped beside the desktop sidebar; single-column phone summaries push the table too far down. | Three balanced desktop columns, six on wide screens, two on phones where room allows. Compact summary headers without redundant dividers. |
| Generic Workspace heading gives weak page context. | Semantic page title, smaller Workspace label; keep username/logout together and allow long labels to wrap. |
| Placeholder-only filters lose context after typing; fixed widths wrap unevenly. | Shared persistent filter labels, flexible field widths, a divider and wrapping action group. No changes to Apply/Reset behavior. |
| Advanced slider values consume the track width on phones. | Wrap the value onto its own line on narrow screens; keep values and handlers. |
| Priority header/sorter collide; long Elastic data can widen the page. | Increase Priority's fixed width; contain Elastic overflow inside its table. No sorting/paging changes. |
| Focus, dialog spacing and motion preferences need explicit treatment. | Visible keyboard focus, skip link, consistent modal sections, wrapping messages and reduced-motion CSS. |

## Contrast measurements

Calculated from sRGB relative luminance:

| Foreground / background | Ratio |
| --- | --- |
| White / primary blue #2563eb | 5.17:1 |
| White / hover #1d4ed8 | 6.70:1 |
| Placeholder #64748b / white | 4.76:1 |
| Muted #64748b / #f8fafc | 4.55:1 |
| Input border #7c8da3 / white | 3.39:1 |
| Active navigation #1d4ed8 / #eff6ff | 6.16:1 |
| Success #047857 / #ecfdf5 | 5.21:1 |
| Error #be123c / #fff1f2 | 5.72:1 |

References: [W3C text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
and [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
These are focused design checks, not certification of complete WCAG conformance.

## Verification scope

Chrome fixture-based checks cover populated tables and long Elastic values at 320, 390,
768, 1024, 1440 and 1920px, without page-wide horizontal overflow. Visual review covers
desktop/mobile tables and dialogs. Computed styles are checked because generated
component styles can differ from the intended palette. Existing regression tests and
static checks protect functionality. Final results are recorded in change_log.md.
No live data mutations, environment edits or new database services.
