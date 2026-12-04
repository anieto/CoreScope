# MeshTexas Live Map links

`#/live?region=all` explicitly selects **All Regions**, clears a remembered regional selection, and frames the existing Texas bounds. `all` is case-insensitive. It works on a fresh load and when navigating between Analyzer pages, including when All was already selected. It does not require a list of IATA codes, a fixed zoom, or currently reporting nodes.

`#/live?region=AUS` (or comma-separated region codes) continues to select and frame the requested region. A plain `#/live`, an absent region parameter, or an empty `region=` retains the visitor’s remembered selection and viewport.

Valid `lat`, `lon`, and optional `zoom` viewport parameters take precedence over automatic region framing. Region configuration and initial coordinates finish loading before the explicit URL view is finalized; stale page initialization does not move a later map. Theme, map layers, and other unrelated preferences are preserved.

For an iframe preview on another site, use the Live Map embed (`#/live?embed=1&region=all`), which starts on All Regions without touching the visitor's saved settings: see [live-map-embed.md](live-map-embed.md).

This reuses the existing Texas extent and padding. It introduces no new configuration or customizer values, and no work in packet/render hot paths.

## Deployment and validation

The two frontend files are deployed to the live MeshTexas Analyzer as `corescope:local-6d5ba06b-allregion`, as confirmed by the deployment owner. Their expected SHA-256 prefixes are `2735693b60e2` (`public/live.js`) and `a0f7fd4066a2` (`public/region-filter.js`).

The Analyzer capability must be deployed before changing the MeshTexas website's general Live Map links to `https://analyzer.meshtexas.org/#/live?region=all`. Community links keep their individual region codes. No fixed viewport or region-code list is needed on the website.

Local checks December 3, 2026:

- URL-region suite: 18 passed; setSelected suite: 4 passed; existing Live-region suite: 13 passed.
- New Live URL-view regression suite passed, including initialization ordering, stale navigation, explicit viewport precedence, and regional framing.
- Required frontend suites passed: packet filter 105, aging 18, frontend helpers 825.
- Frontend lint: zero errors (87 existing warnings). Test inventory and diff whitespace checks passed.
- Local in-app browser: AUS → All frames Texas; already-All reload frames Texas at 390×844; BPT remains selected by its regional URL. A temporary read-only public-API proxy was used; live WebSocket packet playback was not under test.
- Full `sh test-all.sh` stops in the unchanged management-script suite: CRLF normalization and packet/node status parsing fail with macOS shell utilities that lack the GNU behavior used by the Linux deployment script. The complete suite did not pass in that local validation run. Docker validation was unavailable then because its daemon was not running.

Rollback: revert the website link change first if the Analyzer capability is removed, then revert the Analyzer commit. Ordinary Analyzer navigation and unrelated saved preferences retain their existing behavior.
