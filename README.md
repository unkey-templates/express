# Projects & Tasks REST API

![Interactive API reference for projects, tasks, labels, and comments](docs/screenshot.png)

**Live demo:** [express-web-grok-bot.unkey.app](https://express-web-grok-bot.unkey.app)

A fork-ready Express 5 and TypeScript API for projects, tasks, labels, and comments. It stores data in Postgres with Drizzle, checks every path, query, and body with Zod, and publishes an OpenAPI 3.1 document generated from those same schemas. Interactive docs are at `/docs`. Errors use `application/problem+json` (RFC 9457). Callers authenticate with bearer API keys that are stored as SHA-256 hashes and looked up by prefix.

Use it as the base for an internal tracker, a backend for a web or mobile client, or a reference for how a small production API is put together: cursor pagination, filtering, structured logs, a health check that actually talks to the database, and a shutdown path that closes the HTTP server and the pool.

- `GET /` returns the service name and links to `/docs`, `/openapi.json`, and `/healthz`
- `GET /healthz` returns 200 JSON after a successful Postgres query
- `GET /openapi.json` is the OpenAPI 3.1 spec, and `GET /docs` renders it
- Send `Authorization: Bearer` and the API key on every `/v1` route
- CRUD for projects, tasks, comments, and labels, plus create, list, and revoke for API keys
- Cursor pagination (`cursor`, `limit`, `nextCursor`, `hasMore`) and filters (`status`, `priority`, `label`, `q`)

## API

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/v1/projects` | List projects. Filter with `status` and `q`. |
| POST | `/v1/projects` | Create a project. |
| GET, PATCH, DELETE | `/v1/projects/:projectId` | Read, update, or delete a project. Delete cascades to tasks and comments. |
| GET | `/v1/projects/:projectId/tasks` | List tasks. Filter with `status`, `priority`, `label`, and `q`. |
| POST | `/v1/projects/:projectId/tasks` | Create a task. `labelIds` attaches labels. |
| GET, PATCH, DELETE | `/v1/tasks/:taskId` | Read, update, or delete a task. |
| GET, POST | `/v1/tasks/:taskId/comments` | List or add comments. |
| PATCH, DELETE | `/v1/tasks/:taskId/comments/:commentId` | Edit or delete a comment. |
| GET, POST | `/v1/labels` | List or create labels. Names are unique, ignoring case. |
| GET, PATCH, DELETE | `/v1/labels/:labelId` | Read, update, or delete a label. |
| GET, POST | `/v1/auth/keys` | List or create API keys. Admin keys only. |
| DELETE | `/v1/auth/keys/:keyId` | Revoke a key. Admin keys only. |

List responses look like `{ "data": [], "nextCursor": null, "hasMore": false }`. Pass `nextCursor` back as `cursor` to read the next page. `limit` defaults to 20 and maxes out at 100.

Keys have a role. `admin` can change data and manage keys. `reader` can call GET routes and receives 403 on writes. A missing or unknown key receives 401. Validation failures receive 422. Unknown records receive 404. A duplicate label name receives 409. Every one of those responses is `application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, `requestId`, and `errors`.

`npm run db:seed` inserts a demo admin key for local and test databases. It is safe to run again. The plaintext key is:

```text
ptk_4f8c1a2b_c0ffee0123456789abcdef0123456789abcdef0123456789
```

```bash
curl -s http://127.0.0.1:8080/v1/projects \
  -H "Authorization: Bearer ptk_4f8c1a2b_c0ffee0123456789abcdef0123456789abcdef0123456789"
```

Create a new key before you point this API at anything besides your own machine. The seed key is there so local curl, tests, and the docs examples work on a freshly migrated database.

## Deploy to Unkey

You need an Unkey workspace with a Compute plan.

[Fork this repository](https://github.com/unkey-templates/express/fork), then in the [Unkey dashboard](https://app.unkey.com) connect the fork to an app. Unkey detects Node from `package.json` and `.nvmrc` and builds automatically. There is no Dockerfile. The build runs `npm run build`. The start command is `npm start`, which runs `node dist/server.js` and listens on `0.0.0.0` and `PORT` (Unkey sets `PORT` to 8080).

### Connect PlanetScale Postgres

In the app's connections, add your PlanetScale Postgres database. Name the pooled read-write variable `DATABASE_URL` and keep the direct variable `DATABASE_UNPOOLED_URL`.

`DATABASE_URL` is the runtime URL. On PlanetScale Postgres it goes through PgBouncer on port 6432. The app opens that pool with prepared statements disabled so the transaction pooler can serve it. Migrations use `DATABASE_UNPOOLED_URL` when it is set, and `DATABASE_URL` otherwise. Schema changes need the direct connection on port 5432.

The credential Unkey injects into a deployment cannot run DDL. Apply migrations yourself with a PlanetScale credential that can change schema (a role you create in PlanetScale, not the short-lived deployment credential):

```bash
export DATABASE_UNPOOLED_URL='postgres://...'
npm run db:migrate
npm run db:seed
```

The server does not migrate when it starts, and `npm run build` does not migrate.

### Health check and OpenAPI

Prefer the terminal? The same setup with [Unkey CLI](https://www.unkey.com/docs/platform/cli/install) 2.1.1:

```bash
npm install -g unkey@2.1.1
unkey login

# Once per workspace: prints a URL to install the Unkey GitHub App on your account or org.
unkey github install

unkey projects create --name="Projects and Tasks" --slug=projects-tasks

unkey apps create --project <project> --name web --slug web \
  --git='{"repository":"<owner>/<repo>","defaultBranch":"main"}'

unkey environments settings update --project <project> --app web --environment production \
  --healthcheck='{"method":"GET","path":"/healthz"}' \
  --openapi-spec-path=/openapi.json

unkey environments settings update --project <project> --app web --environment preview \
  --healthcheck='{"method":"GET","path":"/healthz"}' \
  --openapi-spec-path=/openapi.json

unkey deployments create --project <project> --app web --environment production
```

`--openapi-spec-path=/openapi.json` tells the gateway where this app serves its spec, so request validation and spec diff can run against the document generated from the Zod schemas.

When the deployment reaches `ready`, the deployment page shows your `unkey.app` domain. Every push to `main` ships to production, and every other branch gets a preview deployment.

## Run it locally

Needs Node.js 26.15.0 (see `.nvmrc` and `engines.node`) and Postgres. `docker compose up -d` starts Postgres 17 with the user, password, and database from `.env.example`.

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://127.0.0.1:8080/docs

Run the same checks CI runs:

```bash
npm run lint
npm run typecheck
npm test          # Vitest against Postgres. Set DATABASE_URL first.
npm run build
./scripts/smoke.sh
```

`./scripts/smoke.sh` builds if `dist/` is missing, starts `PORT=8080 npm start`, and requires 200 from `/`, `/healthz`, `/openapi.json`, and `/docs`. It then sends SIGTERM and waits for the process to close the server and the pool.

## Environment variables

| Variable | What it does | Default |
| --- | --- | --- |
| `DATABASE_URL` | Pooled Postgres URL for the running API. Required. | unset |
| `DATABASE_UNPOOLED_URL` | Direct Postgres URL for `npm run db:migrate`. Falls back to `DATABASE_URL`. | unset |
| `PORT` | Port the HTTP server binds on `0.0.0.0`. Unkey sets this. | `8080` |
| `LOG_LEVEL` | Pino level: `fatal`, `error`, `warn`, `info`, `debug`, `trace`, or `silent`. | `info` |
| `CORS_ORIGIN` | `*` or a comma-separated allowlist. `X-Request-Id` is exposed. | `*` |
| `NODE_ENV` | `development`, `test`, or `production`. Development logs are pretty-printed. | `development` |
| `UNKEY_REGION` | Region the instance runs in. Set by Unkey, included on `GET /`. | `local` |
| `UNKEY_DEPLOYMENT_ID` | ID of the running deployment. Set by Unkey, included on `GET /`. | unset |

Add variables per environment in the dashboard under **App settings** > **Environments**, or with `unkey environments variables`. Mark secrets as sensitive so they are write-only.

## Project structure

```text
.
├── src/
│   ├── server.ts          # listens on 0.0.0.0:$PORT, closes HTTP and the pool on SIGTERM/SIGINT
│   ├── app.ts             # helmet, cors, pino-http, routes, Scalar docs
│   ├── auth/              # SHA-256 keys, prefix lookup, bearer middleware
│   ├── db/                # Drizzle schema, migrate, seed, cursor pagination
│   ├── http/              # Zod schemas, validation, RFC 9457 errors
│   ├── openapi/           # OpenAPI 3.1 document built from those Zod schemas
│   └── routes/
├── drizzle/               # committed SQL migrations
├── test/                  # Vitest + supertest against Postgres
├── scripts/smoke.sh
├── docker-compose.yml     # local Postgres only
├── .nvmrc                 # Node 26.15.0
└── .github/workflows/ci.yml
```

## For coding agents

Start with [unkey.com/agents](https://unkey.com/agents) for how to connect to Unkey over MCP or the CLI. Everything below runs without an Unkey credential unless it says otherwise.

**Set up and check the code.** Run from the repository root with `DATABASE_URL` pointing at Postgres. Every command must exit 0.

```bash
npm ci
npm run db:migrate
npm run lint && npm run typecheck && npm test && npm run build
./scripts/smoke.sh
```

**Do not migrate on startup or during build.** Unkey deployment credentials cannot run DDL. Keep schema changes in `drizzle/` and apply them with `npm run db:migrate`, which reads `DATABASE_UNPOOLED_URL` and falls back to `DATABASE_URL`. Keep the runtime pool on `prepare: false`.

**Deploy.** Needs Unkey CLI 2.1.1 and a CLI session from `unkey login`. The login is OAuth in the browser, so a human has to approve it: run `unkey login --no-browser`, hand them the printed URL, and wait for `Signed in.`. Then confirm the workspace before you deploy:

```bash
unkey whoami
unkey workspace list    # if you have more than one, pick it with: unkey workspace switch <workspace-id>
```

Then connect the repo, set the health check and OpenAPI path on production and preview, and deploy. Unkey detects Node and builds automatically.

```bash
# Once per workspace: prints a URL to install the Unkey GitHub App on your account or org.
unkey github install

unkey projects create --name="Projects and Tasks" --slug=projects-tasks

unkey apps create --project <project> --name web --slug web \
  --git='{"repository":"<owner>/<repo>","defaultBranch":"main"}'

unkey environments settings update --project <project> --app web --environment production \
  --healthcheck='{"method":"GET","path":"/healthz"}' \
  --openapi-spec-path=/openapi.json

unkey environments settings update --project <project> --app web --environment preview \
  --healthcheck='{"method":"GET","path":"/healthz"}' \
  --openapi-spec-path=/openapi.json

unkey deployments create --project <project> --app web --environment production
```

`deployments create` returns a deployment ID straight away. Poll it until `status` is `ready` (or `failed`, `cancelled`, `stopped`, `superseded`, `skipped`):

```bash
unkey deployments get --deployment-id=<deployment-id> --json
```

Remind the operator to run `npm run db:migrate` with their own PlanetScale credential before the new code expects new tables or columns.

**Verify.** Success means these exit 0. The deployment page and `deployments get` list the domains.

```bash
unkey healthcheck https://<your-domain>.unkey.app/
unkey healthcheck https://<your-domain>.unkey.app/healthz
unkey healthcheck https://<your-domain>.unkey.app/openapi.json
unkey healthcheck https://<your-domain>.unkey.app/docs
```

**Rules for changes.** Keep `GET /healthz` returning 200 only when Postgres answers. Keep `npm start` listening on `0.0.0.0` and `PORT`. Keep `/openapi.json` generated from the Zod schemas that validate requests. Keep error bodies as `application/problem+json`. Keep API keys hashed. Run the check commands above before you open a pull request.

## Learn more

- [Unkey compute docs](https://www.unkey.com/docs/compute)
- [Health checks](https://www.unkey.com/docs/compute/configure/health-checks)
- [Build settings](https://www.unkey.com/docs/compute/configure/build-settings)
- [PlanetScale on Unkey](https://www.unkey.com/docs/compute/integrations/planetscale/overview)
- [Unkey for agents](https://unkey.com/agents)

## License

MIT
