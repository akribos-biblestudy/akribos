# Akribos

Bible study site with parallel translations, Strong's numbers, Greek and Hebrew lexicons,
morphology, cross references and verse lists.

This is version 2: a rewrite in SvelteKit and PostgreSQL, self-hosted with Docker. The original
Python 2 / Django application is still on the `main` branch.

## Stack

| Layer    | Choice                                                      |
| -------- | ----------------------------------------------------------- |
| App      | SvelteKit 2 / Svelte 5, TypeScript, `adapter-node`, Node 24 |
| Styling  | Tailwind CSS 4                                              |
| Database | PostgreSQL 17 with Drizzle ORM, `unaccent` and `pg_trgm`    |
| Search   | PostgreSQL full-text search, German snowball stemming       |
| Email    | Brevo transactional API                                     |
| Hosting  | Docker Compose on Coolify                                   |
| Tests    | Vitest (unit and component), Playwright (end to end)        |

Code, identifiers, comments and documentation are English. German appears only in the UI message
catalogue and in content data (book names, licence notices, lexicon entries).

## Local development

Requires Node 24+, pnpm and Docker.

```sh
pnpm install
cp .env.example .env      # defaults already match the dev database
pnpm db:start             # PostgreSQL 17 in Docker on port 5432
pnpm db:migrate           # apply migrations
pnpm dev
```

For a reviewable local demo instead, one non-destructive command starts PostgreSQL, applies pending
migrations, adds the compact development fixture and starts Vite on every network interface:

```sh
pnpm dev:demo
```

Open <http://localhost:5173>. Sign in as `reader@example.com` / `seed-reader-password` for the normal
notes and sermon workflows, or as `admin@example.com` / `seed-admin-password` for article publication.
Running the command again does not clear an existing developer database or duplicate fixture documents.
It only restores the documented credentials and roles of these two reserved `example.com` accounts.

To play the tutorial videos in the local preview, install the same archive the production build uses:

```sh
sh scripts/install-tutorial-videos.sh
```

To preview video changes, render the episodes in the adjacent `akribos-videos` checkout first.
Follow its README for the required fonts and editors. The finished videos stay outside Git.
Then generate the web copies using FFmpeg:

```sh
(cd ../akribos-videos && python3 scripts/render.py --mp4-only)
bash scripts/prepare-tutorial-videos.sh ../akribos-videos
```

The MP4s, WebP posters and German WebVTT tracks are served from `static/videos/` and are ignored
by Git. Docker builds and end-to-end CI runs install the pinned archive automatically. A standalone
installation serving the files separately can set `PUBLIC_TUTORIAL_VIDEO_BASE_URL` to their base
URL. If it is on a different origin, allow the app's origin via CORS for the video and caption files.

Without `pnpm db:seed`, the site runs but has no scripture in it. Import the bundled sources — about
two minutes in total for 109,428 verses and 750,000 tagged words:

```sh
pnpm data:import data/bibles/GER_ELB1905_STRONG.xml
pnpm data:import data/bibles/GER_SCH1951_STRONG.xml
pnpm data:import data/bibles/GER_LUTH1912.xml
pnpm data:import data/bibles/GER_ILGRDE.xml
pnpm data:import data/bibles/GRC_GNTTR_TEXTUS_RECEPTUS_NT.xml
pnpm data:import data/strongsgreek.xml
pnpm data:import --target GNTTR data/books    # Robinson morphology, as an overlay
```

Everything the CLI does is also available in the admin UI at `/admin`; the CLI just avoids clicking
through the wizard seven times. To reach `/admin`, set `BOOTSTRAP_ADMIN_EMAIL` in `.env` and register
with that address. See [docs/importing.md](docs/importing.md) for the supported formats and the
warnings the bundled files produce.

### Useful scripts

| Command            | Purpose                                                            |
| ------------------ | ------------------------------------------------------------------ |
| `pnpm dev`         | dev server with HMR                                                |
| `pnpm dev:demo`    | migrate, add the compact demo fixture and start on `0.0.0.0`       |
| `pnpm check`       | `svelte-check` and TypeScript diagnostics                          |
| `pnpm lint`        | Prettier and ESLint                                                |
| `pnpm test:unit`   | Vitest in watch mode; needs no database                            |
| `pnpm test:e2e`    | Playwright against a production build and its own fixture database |
| `pnpm test`        | both, once                                                         |
| `pnpm db:generate` | generate a migration after editing the schema                      |
| `pnpm db:seed`     | small fixture used by the end-to-end tests                         |
| `pnpm db:studio`   | Drizzle Studio                                                     |

## Deployment

Coolify runs the web service from `compose.yaml` and PostgreSQL 17 as separate resources. Connect
them over a private network. Keep the database port private and disable Coolify auto-deploy on push.
The app applies migrations at startup. Keep the `uploads` and `backups` volumes across deployments.

| Variable                    | Notes                                                      |
| --------------------------- | ---------------------------------------------------------- |
| `AKRIBOS_DB_HOST`           | required private host of the production PostgreSQL service |
| `SERVICE_PASSWORD_POSTGRES` | existing password of the production `strongs` role         |
| `SERVICE_BASE64_64_SESSION` | preserve the session secret across deployments             |
| `SERVICE_BASE64_64_BACKUP`  | preserve the key that encrypts the S3 backup credentials   |
| `BREVO_API_KEY`             | transactional email, logged when unset                     |
| `MAIL_FROM`                 | sender address verified in Brevo                           |
| `BOOTSTRAP_ADMIN_EMAIL`     | the first account registered with this address gets admin  |

GitHub Actions deploys published prereleases to `dev.akribos.de` and stable releases from `main`
to `akribos.de` after CI passes. A push alone never deploys. Dev has its own database, secrets
and storage. Scheduled app backups are disabled there.

For a planned migration, set the Actions repository variable `AKRIBOS_LIVE_DEPLOY_HOLD=1` before
publishing the stable release. The image is still published. Switch manually in Coolify using the
[deployment and rollback procedure](docs/operations.md#deploying).

Backup, restore and upgrade procedures are in [docs/operations.md](docs/operations.md); the design and
the reasoning behind it are in [docs/architecture.md](docs/architecture.md).

## Licences

Application code is licensed under the **GNU Affero General Public License, version 3 only**
(`AGPL-3.0-only`). See [LICENSE](LICENSE) for the full terms.

You may use, modify and redistribute the application under those terms. Distributed derivative
versions must remain under the AGPLv3 and provide corresponding source code. If you run a modified
version as a network service, its users must be offered the corresponding source code as well.
Previously published versions retain their original licences.

The reading fonts use the SIL Open Font License 1.1. [Akribos Text](docs/typography.md)
combines Source Serif 4 with Gentium Book. See the [combined copyright and licence notice](data/fonts/akribos-text/OFL.txt)
and the [separate notice for Noto Sans Hebrew](data/fonts/pdf/OFL-Noto-Sans-Hebrew.txt).

Bible translations and reference works each carry their own licence, recorded per resource and
displayed in the reader. Bundled Bible translations are believed to be in the public domain.
Schlachter 2000 and the Neue Genfer Übersetzung are supported by the importer but not distributed
here.
