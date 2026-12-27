# MY MMD V Final local review

This preview combines the existing Care Back AD, the Next LV Home with collapsible menus, and Companion selection. It uses simulated member data and stores a separate selection for Curated and SĪGIL in the current browser. Account-backed persistence across devices is outside the preview.

From this directory, run `node server.mjs` and open either review URL.

- Curated: `http://127.0.0.1:8874/start?world=curated`
- SĪGIL Private: `http://127.0.0.1:8874/start?world=sigil`

With Playwright and Chrome installed, run `node check.mjs` from this directory while the server is running. To use another loopback port, set the same `MMD_PREVIEW_PORT` in both processes.

## Verified at 390 CSS px

| World | Close AD and show Home | Expand and collapse menu | Select Companion | After reload |
| --- | --- | --- | --- | --- |
| Curated | Passed | Passed | HITO | HITO retained |
| SĪGIL Private | Passed | Passed | HIRO | HIRO retained |

Both choices were tested in the same browser context, then each world was revisited after reload to verify the selections remained separate.

- [Curated Home](screenshots/curated-home.png) · [Curated Companion after reload](screenshots/curated-companion.png)
- [SĪGIL Home](screenshots/sigil-home.png) · [SĪGIL Companion after reload](screenshots/sigil-companion.png)
