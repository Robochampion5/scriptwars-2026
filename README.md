# scriptwars-2026

Solo entry for Script Wars 2026, a 24-hour vanilla web development contest: five small apps, one folder each.

```
scriptwars-2026/
├── README.md
├── index.html            hub page linking to the apps
├── .gitignore
├── vercel.json           adds the trailing slash to folder URLs on Vercel
├── 01-cadence-lock/
├── 02-pixel-replay/
├── 03-portal-tab/
├── 04-logstream-50k/
└── 05-gatecraft/
```

Every app folder has the same shape: `index.html`, `style.css`, `core.js` (pure logic), `script.js` (UI), `README.md` and `screenshots/`. LogStream also has `generator.js`.

| # | Task | Points | Live | Folder |
|---|---|---|---|---|
| 1 | CadenceLock | 100 | [open](https://scriptwars-2026.vercel.app/01-cadence-lock/) | [01-cadence-lock](01-cadence-lock/) |
| 2 | PixelReplay | 100 | [open](https://scriptwars-2026.vercel.app/02-pixel-replay/) | [02-pixel-replay](02-pixel-replay/) |
| 3 | PortalTab | 200 | [open](https://scriptwars-2026.vercel.app/03-portal-tab/) | [03-portal-tab](03-portal-tab/) |
| 4 | LogStream 50K | 200 | [open](https://scriptwars-2026.vercel.app/04-logstream-50k/) | [04-logstream-50k](04-logstream-50k/) |
| 5 | GateCraft | 400 | [open](https://scriptwars-2026.vercel.app/05-gatecraft/) | [05-gatecraft](05-gatecraft/) |

## Pure vanilla

Only HTML, CSS and JavaScript. No frameworks, CSS kits, libraries, packages, build step or external resources.

## Run

Open any app folder's `index.html` in a browser, or serve this folder with any static server (for example `python3 -m http.server`). The hub's folder links need a server.
