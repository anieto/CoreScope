# Live Map embed

A simplified Live Map for showing current mesh activity inside another site, such as a homepage preview behind a "Watch live activity" button. It shows real packets as they arrive over the Analyzer's live connection, framed to the whole network, with no Analyzer navigation or panels.

## URL

```
https://analyzer.example.org/#/live?embed=1&region=all&theme=light
https://analyzer.example.org/#/live?embed=1&region=all&theme=dark
```

| Parameter | Values | Meaning |
|-----------|--------|---------|
| `embed` | `1` (required) | Embed mode. Only honored on `#/live` when the page **loads** with it (see "Settings isolation"). |
| `region` | `all`, or region codes (`AUS`, `AUS,SAT`) | `all` selects All Regions and frames the existing Texas bounds (see [live-map-links.md](live-map-links.md)). Omitted also means All in the embed, because it starts from default settings. |
| `theme` | `light`, `dark` | Theme for this load only; never saved. Omitted: the visitor's OS preference. To follow a site theme switch, reload the iframe with the other value. |
| `lat`, `lon`, `zoom` | numbers | Optional explicit viewport; wins over region framing, as on the full Live Map. |

The parent site controls the iframe's size. The embed fills it at any size and frames the region again whenever the iframe is resized, until the visitor moves the map.

## What the embed shows

- The map, node markers and live packet animations. Nothing is replayed: the map starts empty and fills from the live connection, so nothing recorded is ever presented as live.
- The basemap attribution (bottom right).
- One status pill (top left):

  | Pill | Meaning |
  |------|---------|
  | Loading… | Map and data are loading. |
  | Connecting… | Ready, live connection not open yet. |
  | Live · waiting for activity | Live connection open, no packet yet. |
  | Live | Live connection open and packets arriving. |
  | Reconnecting… | The live connection dropped; reconnecting automatically. |
  | Activity data unavailable | Node data could not load (fatal, see `error`). |
  | Live map unavailable | The embed did not become ready (fatal, see `error`). |

  "Live" is shown only while the live connection is open.
- An "Open full map ↗" link (top right) opening the full Live Map in a new tab.

Hidden: navigation, the stats header and its settings, the packet feed, node details, the legend, the replay/timeline bar, and the zoom, layer and fullscreen controls. The embed never takes the mouse wheel or a one-finger touch drag, so the parent page keeps scrolling over it; pinch zoom and desktop drag still work.

With `prefers-reduced-motion: reduce`, each packet's path is drawn at once and fades out, and node pulses fade without growing, instead of moving dots and expanding rings. The full Live Map is unchanged.

## Settings isolation

The embed never reads or changes the visitor's saved Analyzer settings (region, map view, theme, layers, toggles). `public/embed-session.js`, the first script on the page, replaces `localStorage` and `sessionStorage` with empty in-memory stores when the page **loads** with `#/live?embed=1`. Everything the embed saves disappears with the iframe. Storage events from the visitor's other Analyzer tabs are ignored. A normal tab that navigates to an embed URL without reloading is not an embed session: it stays a normal Live Map. If a browser does not allow the stores to be replaced, `embed=1` is ignored rather than risk writing the visitor's settings.

## Messages to the parent site

The embed posts status messages to its parent window. They let the parent tell whether live activity is working; `iframe.onload` does not (it also fires for a refused or failed embed).

Every message is an object:

```js
{ source: 'corescope-live-embed', version: 1, type: 'ready' }
{ source: 'corescope-live-embed', version: 1, type: 'transport', state: 'connected' }
{ source: 'corescope-live-embed', version: 1, type: 'transport', state: 'disconnected' }
{ source: 'corescope-live-embed', version: 1, type: 'error', code: 'init_failed', fatal: true }
{ source: 'corescope-live-embed', version: 1, type: 'error', code: 'data_unavailable', fatal: true }
```

| Type | When |
|------|------|
| `ready` | Sent once. The map is drawn, framed (All Regions = Texas, unless the URL asks otherwise), and node positions have loaded, so the embed can be shown. `ready` does **not** mean live data is flowing; that is `transport`. |
| `transport` | Sent right after `ready` with the current state, then on every change. `connected`: the live connection is open. `disconnected`: it closed, failed, or went silent (no heartbeat for 75 s); the embed reconnects by itself and sends `connected` when it does. |
| `error` | The embed cannot show live activity. `data_unavailable`: node data failed to load. `init_failed`: not ready within 30 s. Always `fatal: true`; no `ready` or `transport` follows. Show a fallback and remove the iframe. |

Messages contain only these fields: no packet contents, node names, keys, errors or other data. They are sent only to the origins configured in `embed.allowedParentOrigins` (one `postMessage` per origin; the browser delivers only the one matching the real parent), never to `"*"`. A page that is not framed, or a server with no origins configured, sends nothing. Once the iframe starts to unload, it sends nothing more.

Future fields may be added to a message; new types or incompatible changes bump `version`. Ignore unknown types.

### Parent example

```js
const ANALYZER = 'https://analyzer.meshtexas.org';
let frame = null;

function startLive(container, theme) {
  stopLive();
  frame = document.createElement('iframe');
  frame.title = 'Live mesh activity';
  frame.src = ANALYZER + '/#/live?embed=1&region=all&theme=' + theme;
  frame.style.cssText = 'width:100%;height:100%;border:0';
  frame.hidden = true;                       // keep the recording visible until ready
  container.appendChild(frame);
}

function stopLive() {                        // stop, offscreen, tab hidden
  if (frame) { frame.remove(); frame = null; } // releases the connection and timers
}

window.addEventListener('message', (e) => {
  if (e.origin !== ANALYZER || !frame || e.source !== frame.contentWindow) return;
  const m = e.data;
  if (!m || m.source !== 'corescope-live-embed' || m.version !== 1) return;
  if (m.type === 'ready') frame.hidden = false;
  else if (m.type === 'transport') { /* e.g. note m.state === 'connected' */ }
  else if (m.type === 'error') { stopLive(); /* show the recording again */ }
});
```

Check `e.origin` and `e.source` on every message. Also time out on the parent side (no `ready` within, say, 30 s) in case the iframe never loads.

## Cleanup

Removing the iframe ends the embed: the browser discards its document, which closes the live connection and every timer. The embed also closes its connection for good on `pagehide`, so it lets go immediately; it does not depend on `visibilitychange`. If a browser restores the page from the back/forward cache, it reloads. Removing the iframe when stopped, offscreen or the tab is hidden is the parent's job.

## Server configuration

```json
"embed": {
  "allowedParentOrigins": ["https://meshtexas.org", "https://www.meshtexas.org", "https://new.meshtexas.org"]
}
```

- Exact origins only: `https://host[:port]`, no path, query, wildcard or trailing dot. `http` is accepted only for `localhost`, `127.0.0.1` and `[::1]`, for local testing. Invalid entries are logged at startup and ignored; valid ones are logged as `[embed] UI may be framed by: …`.
- With at least one origin, every page of the UI is served with `Content-Security-Policy: frame-ancestors 'self' <origins>`. The `#/live?embed=1` part of the URL never reaches the server, so the policy covers the whole UI: no other site can frame any Analyzer page, which also protects the admin pages from clickjacking. Existing third-party embeds of `#/map?embed=1` or `#/channels?embed=1` on other sites stop working unless their origin is listed.
- `/api/config/client` returns `embed.parentOrigins`, the list the embed posts to.
- Empty or absent (the default): no framing header (framing is unrestricted, as before) and no messages.
- The setting is read at startup; restart the server after changing it. It is an operator security setting, so it is not in the customizer.
- No proxy change is needed as long as the proxy passes the server's response headers through and does not add its own `X-Frame-Options` or `frame-ancestors`.

## Local testing

Never add a localhost origin to a production config. Locally:

1. Run the server with a test config allowing only the local parent, for example `{"embed":{"allowedParentOrigins":["http://localhost:8099"]}}` (`-config-dir`), on port 13000 with the migrated e2e fixture (`corescope-migrate -db …`).
2. Serve a parent page on `http://localhost:8099` that creates the iframe as in the example above, pointed at `http://localhost:13000/#/live?embed=1&region=all&theme=light`, and logs messages.
3. Check: `ready` then `transport: connected`; stop the server (`transport: disconnected`, pill "Reconnecting…") and start it (`connected`); resize the iframe (re-framed); remove the iframe (server logs `[ws] client disconnected`); load the parent from `http://127.0.0.1:8099` (not listed: the browser refuses the frame, `onload` still fires, no messages).
4. Settings: in a normal tab of `http://localhost:13000`, set a theme, region and map view, use the embed, then confirm the normal tab's `localStorage` is unchanged.

## Code

- `public/embed-session.js`: embed session detection and storage isolation.
- `public/live-embed.js`: status pill, message schema and delivery.
- `public/live.js`: embed layout, framing and readiness, reduced motion, no feed or timeline work.
- `public/app.js`: `shouldEmbedRoute` allows `live` in an embed session; `corescope:ws-state` events, `isWSOpen()`, `stopWS()`.
- `cmd/server/embed_config.go`: `embed.allowedParentOrigins`, the framing header and the client config field.
- Tests: `tests/unit/test-live-embed.js`, `tests/unit/test-embed-mode-1369.js`, `tests/unit/test-live-url-region-view.js`, `cmd/server/embed_config_test.go`.


## Cooperative marker rendering (December 6, 2026)

Embed startup constructs node markers without attaching them to the map until region/explicit viewport framing is complete. Node construction and visible-marker attachment use `live-render-batch.js`: O(n) total work, yielding after at most 32 items or approximately 6ms of work (an individual item may exceed that budget). No additional API calls or node copies are introduced. The existing 10,000-node/configured safety cap still applies.

New viewport revisions supersede pending attachment work; navigation cancels work through the existing page generation guard. The embed sends `ready` only after marker attachment finishes. Full-map rendering remains synchronous, using its existing marker path, styles, interactions, and packet handling. This change introduces no deployment configuration.

### Validation

- 10,000-item unit coverage checks order, bounded per-task work, cancellation and errors. Tests exercise the actual marker function to verify no embed DOM attachment before framing and unchanged full-map attachment. Viewport tests cover delayed readiness and navigation during attachment.
- Local browser comparison with the same 1,559 visible public nodes: baseline longest task 177ms; optimized longest task 63ms. A subsequent optimized dark-mode load recorded no tasks over 50ms. These local observations are not throttled Lighthouse results and must not be presented as production scores.
- Browser rendering verified the retained role markers, Texas framing, light/dark artwork and normal full-map controls. The local read-only API proxy does not relay WebSockets, so live packet delivery was not exercised in this comparison.
- ESLint: 0 errors, 87 existing warnings. 256 of 259 standalone unit suites passed. The three failing suites also fail on the untouched parent revision in this macOS environment: `test-manage-workflow.js`, `test-issue-1956-release-routing.js` (old Bash lacks mapfile), and `test-preflight-xss-gate.js` (shell parsing). No Go code changed; Go is unavailable in this environment.
- Before deployment, run the complete suite in the Linux build environment. After deployment, verify real packet activity and repeat desktop PageSpeed against the website embed.
