# Dependency exceptions

These packages have a known advisory and stay on their current major for now; each entry says where the package runs, what keeps it out of what is shipped or limits its use, and when it is upgraded.

## ts-node-dev, with chokidar and braces (backend, high)

- Where it runs: the local development restarter (`npm run start:dev`). No fixed version exists upstream.
- What keeps it out of production: it is not installed in the API runtime image, the one QA, production and on-premise servers build and run (`target: runtime` in their compose files). That image holds the compiled `dist/` and the production dependencies only. It stays in the `dev` stage of `backend/Dockerfile`, which the local development stack builds.
- Planned upgrade: none for the server images, which no longer install it (delivery 2). The development stack keeps it while no fixed version exists.

## svgo, with css-select and css-what (marketing/web, fixed by an override)

- Where it runs: `astro` installs `svgo` for its optional SVG optimizer, which the site does not enable. The served image holds the generated pages only.
- What fixes the advisories: `svgo` 4.1.0 still asks for `css-select` 6 and `css-what` 7. The `overrides` of `marketing/web/package.json` install `css-select` 7 and `css-what` 8.1, which bring the fixed `domutils`.
- When to remove it: as soon as a published `svgo` asks for these versions itself (svg/svgo#2357).

## glob, with typeorm (backend, fixed by an override)

- Where it runs: `typeorm` 0.3 lists the migration files with it when the API starts. The patterns are ours and no `ignore` option is set, which is what the advisories are about.
- What fixes the advisories: `typeorm` 0.3.31 still asks for `glob` 10. The `overrides` of `backend/package.json` install `glob` 15. Dependabot cannot raise a version set by an override: raise it by hand.
- When to remove it: with the upgrade to `typeorm` 1.x.

## js-yaml, with @mdxeditor/editor (frontend, fixed by an override)

- Where it runs: the front matter dialog of the text editor, in the browser. No screen opens that dialog.
- What fixes the advisory: `@mdxeditor/editor` asks for `js-yaml` 4.3.2 exactly, up to its version 5.1.1. The `overrides` of `frontend/package.json` install 4.3.3.
- When to remove it: as soon as the installed `@mdxeditor/editor` asks for 4.3.3 or later itself.

## Planned major upgrades

This table lists the major upgrades that are planned or queued for planning, including those with no known advisory. It covers every dependency the script reports and is reviewed at the start of each delivery with `node scripts/deps/outdated-majors.mjs`, which compares the majors resolved in the lockfiles of `backend`, `frontend` and `marketing/web` with the latest published ones and lists the Node and GitHub Actions versions in use. The latest version of an action is read on its release page. No upgrade of the table has a date yet.

| Package | Folder | Current | Target | Why it waits |
|---|---|---|---|---|
| Node.js | backend, frontend and marketing images, CI | 24 | 26 (LTS since 2026-10-28) | Major to plan. 24 is a long-term support version too. |
| `@anthropic-ai/sdk` | backend | 0.137.x | 1.x | 1.0 moves to a new version of the Anthropic API (2026-10-21). |
| `@nestjs/common` | backend | 11.x | 12.x | Nest 12 ships as ES modules; all `@nestjs/*` packages and `nestjs-zod` move together. |
| `@nestjs/config` | backend | 4.x | 12.x | ES module, released with Nest 12; it also accepts Nest 11. |
| `@nestjs/core` | backend | 11.x | 12.x | With `@nestjs/common`. |
| `@nestjs/platform-express` | backend | 11.x | 12.x | With `@nestjs/common`. |
| `@nestjs/schedule` | backend | 6.x | 12.x | ES module, released with Nest 12; it also accepts Nest 11. It refuses two scheduled tasks with the same name at start-up. |
| `@nestjs/typeorm` | backend | 11.x | 12.x | ES module, released with Nest 12; it also accepts Nest 11. |
| `@types/multer` | backend | 1.x | 2.x | Major to plan. `multer` 2 is already installed by `@nestjs/platform-express`. |
| `@types/node` | backend | 24.x | 26.x | Follows the Node.js of the images. |
| `date-holidays` | backend | 3.x | 4.x | Needs Node.js 26: after the images. |
| `fast-csv` | backend | 4.x | 6.x | Major to plan. It reads the CSV imports: compare the rows read before and after. |
| `helmet` | backend | 7.x | 9.x | 8 raises the HSTS duration from 180 to 365 days; 9 refuses header options it used to accept. |
| `nodemailer` | backend | 10.x | 11.x | 11 refuses malformed addresses that 10 accepts. |
| `openai` | backend | 6.x | 7.x | 7.0 only drops Node.js 20. Major to plan. |
| `pino` | backend | 9.x | 10.x | No file of the backend imports it: remove it instead of upgrading. |
| `pino-http` | backend | 9.x | 11.x | With `pino`: not imported either. |
| `stripe` | backend | 20.x | 23.x | 21 and 23 change the default API version, 21 the type of decimal amounts, 22 the way methods take their arguments. |
| `typeorm` | backend | 0.3.x | 1.x | 1.0 throws on `null` or `undefined` in a `where`, which 0.3 ignores: every query has to be checked. |
| `typescript` | backend | 5.x | 7.x | `ts-node` runs the specs through the TypeScript API, which 7 no longer exports from its main entry. |
| `undici` | backend | 7.x | 8.x | 8 turns HTTP/2 on by default; outgoing requests to checked addresses go through it. |
| `@ag-grid-community/locale` | frontend | 32.x | 37.x | With `ag-grid-community`. |
| `@fontsource-variable/inter` | frontend | 5.x | 6.x | Major to plan. 6.0 came out on 2026-12-25. |
| `@fontsource-variable/jetbrains-mono` | frontend | 5.x | 6.x | With `@fontsource-variable/inter`. |
| `@hookform/resolvers` | frontend | 5.x | 7.x | 6 and 7 change the Effect and TypeBox resolvers; the forms use the Zod one. Major to plan. |
| `@mdxeditor/editor` | frontend | 4.x | 5.x | 5 moves from Lexical 0.48 to 0.54: the plugins of the editor have to follow. |
| `@mui/icons-material` | frontend | 5.x | 9.x | With `@mui/material`. |
| `@mui/material` | frontend | 5.x | 9.x | Used across the whole interface; 7 replaces the `Grid` component. |
| `@testing-library/jest-dom` | frontend | 7.x | 8.x | 8.0 only drops vitest below 5, and vitest 5 is installed. Major to plan. |
| `@types/react` | frontend | 18.x | 19.x | With `react`. |
| `@types/react-dom` | frontend | 18.x | 19.x | With `react`. |
| `ag-charts-community` | frontend | 9.x | 15.x | With `ag-charts-react`, which asks for the exact same version. |
| `ag-charts-react` | frontend | 9.x | 15.x | 10 renames the chart component and several chart options. |
| `ag-grid-community` | frontend | 32.x | 37.x | 33 asks to register the grid modules, and to declare the legacy themes the lists use. |
| `ag-grid-react` | frontend | 32.x | 37.x | With `ag-grid-community`. |
| `jsdom` | frontend | 30.x | 31.x | 31 replaces its CSS engine and its canvas support: test results may change. |
| `react` | frontend | 18.x | 19.x | The installed `ag-charts-react` 9 stops at React 18: upgrade the charts first. |
| `react-dom` | frontend | 18.x | 19.x | With `react`. |
| `react-i18next` | frontend | 16.x | 18.x | 18 changes how `Trans` renders HTML entities, and what the tests that replace `i18n` must provide. |
| `typescript` | frontend | 5.x | 7.x | Major to plan. The installed `react-i18next` 16 stops at TypeScript 6. |
| `puppeteer-core` | marketing/web | 25.x | 26.x | 26 changes how clicks and keys are sent, which the screenshot scripts use. |
| `typescript` | marketing/web | 5.x | 7.x | Major to plan. |
| `actions/attest-build-provenance` | .github/workflows | v3 | v4 | 4 is a wrapper around `actions/attest`, which its authors recommend instead. |
| `actions/checkout` | .github/workflows | v4 | v7 | 5 runs on Node.js 24, 7 no longer checks out a fork on `pull_request_target`. |
| `actions/setup-node` | .github/workflows | v4 | v7 | 5 runs on Node.js 24, 5 and 6 change the automatic cache. |
| `actions/upload-artifact` | .github/workflows | v4 | v7 | 6 runs on Node.js 24. Major to plan. |

The entries of the previous sections whose fix needs a new major are upgraded with their row of this table.
