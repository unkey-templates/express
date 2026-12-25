# Projects & Tasks REST API

![Demo page showing a project's tasks and comments next to the JSON response from the API](docs/screenshot.png)

**Live demo:** [express-web-workspace-templates.unkey.app](https://express-web-workspace-templates.unkey.app)

A fork-ready Express 5 and TypeScript API for projects, tasks, labels, and comments. It stores data in Postgres with Drizzle, checks every path, query, and body with Zod, and publishes an OpenAPI 3.1 document generated from those same schemas. The page at `/` lets anyone browse sample data and see the JSON behind each click, without a key. Interactive docs are at `/docs`. Errors use `application/problem+json` (RFC 9457). On Unkey, the gateway verifies API keys for `/v1` and forwards the caller in `X-Unkey-Principal`. This app does not store API keys.

Use it as the base for an internal tracker, a backend for a web or mobile client, or a reference for how a small production API is put together: cursor pagination, filtering, structured logs, a health check that reports the database without restarting the app when it is down, and a shutdown path that closes the HTTP server and the pool.

- `GET /` is the demo page. With `Accept: application/json` it returns the service name and links to `/docs`, `/openapi.json`, and `/healthz`
- `GET /demo/...` serves sample data without a key, in the same shape as `/v1`
- `GET /healthz` returns 200 JSON and reports whether Postgres answers (`database` is `up` or `down`)
- `GET /openapi.json` is the OpenAPI 3.1 spec, and `GET /docs` renders it
- `/v1` expects the gateway principal. Reads need `tasks.read`. Writes need `tasks.write`.
- CRUD for projects, tasks, comments, and labels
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

List responses look like `{ "data": [], "nextCursor": null, "hasMore": false }`. Pass `nextCursor` back as `cursor` to read the next page. `limit` defaults to 20 and maxes out at 100.

GET routes require `tasks.read`. POST, PATCH, and DELETE require `tasks.write`. A missing or malformed `X-Unkey-Principal` receives 401. A key that lacks the permission receives 403. Validation failures receive 422. Unknown records receive 404. A duplicate label name receives 409. A write body that is not `application/json` receives 415, and one over 100 KB receives 413. Every one of those responses is `application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, `requestId`, and `errors`. Responses under `/v1` carry `Cache-Control: no-store`, because they are scoped to one key.

`npm run db:seed` inserts the sample projects, labels, tasks, and comments. It is safe to run again. It does not create API keys.

### Public demo routes

The page at `/` reads from these routes. They need no key, accept the same query parameters as their `/v1` versions, and return the same response bodies.

| Method | Path |
| --- | --- |
| GET | `/demo/projects` |
| GET | `/demo/projects/:projectId/tasks` |
| GET | `/demo/tasks/:taskId` |
| GET | `/demo/tasks/:taskId/comments` |
| GET | `/demo/labels` |

They only return the sample rows listed in `src/demo/sample-data.ts`. Rows come from Postgres after `npm run db:seed`, and the app fills in any that are missing, so the page works on an empty database too. The `X-Demo-Source` header says which: `postgres`, `mixed`, or `sample`. Projects and tasks you create through `/v1` never appear here. Edits to a sample row do.

## Deploy to Unkey

You need an Unkey workspace with a Compute plan. Unkey detects Node from `package.json` and `.nvmrc` and builds automatically. There is no Dockerfile. The build runs `npm run build`. The start command is `npm start`, which runs `node dist/server.js` and listens on `0.0.0.0` and `PORT` (Unkey sets `PORT` to 8080).

The server needs `DATABASE_URL` and exits on boot without it, so do these steps in order. The first deployment fails until the database is connected, and the last step deploys again.

1. [Fork this repository](https://github.com/unkey-templates/express/fork). In the [Unkey dashboard](https://app.unkey.com), open **Projects** > **Create project**, pick **GitHub repository**, pick your fork, keep the build on Automatic, and choose **Deploy**.
2. In **App settings** > **Environments**, set **Health check path** to `/healthz` on production and preview. In **App settings** > **Advanced**, set the OpenAPI spec path to `/openapi.json`.
3. Connect PlanetScale Postgres (below), choosing **Connect**.
4. Run the migrations (below).
5. Add Key Auth on the v1 routes (below).
6. On the app's **Deployments** page, choose **Create deployment** for production.

When the deployment reaches `ready`, the deployment page shows your `unkey.app` domain. Every push to `main` ships to production, and every other branch gets a preview deployment.

### Connect PlanetScale Postgres

On the project's **Databases** page, create or connect a PlanetScale Postgres database, then connect it to the app with a branch for production and one for preview. Under **Advanced options**, set **Read-write URL** to `DATABASE_URL` and **Unpooled URL** to `DATABASE_UNPOOLED_URL`. Production has no live deployment yet, so the button says **Connect**, and the next production deployment gets the database.

`DATABASE_URL` is the runtime URL. On PlanetScale Postgres it goes through PgBouncer on port 6432. The app opens that pool with prepared statements disabled so the transaction pooler can serve it. Migrations use `DATABASE_UNPOOLED_URL` when it is set, and `DATABASE_URL` otherwise. Schema changes need the direct connection on port 5432.

### Run the migrations

The credential Unkey injects into a deployment cannot run DDL. Apply migrations yourself with a PlanetScale credential that can change schema (a role you create in PlanetScale, not the short-lived deployment credential). The seed opens `DATABASE_URL`, so set both URLs, or it falls back to your local `.env`:

```bash
export DATABASE_URL='postgres://...:6432/...'
export DATABASE_UNPOOLED_URL='postgres://...:5432/...'
npm run db:migrate
npm run db:seed
```

The server does not migrate when it starts, and `npm run build` does not migrate. Run the migrations against the preview branch too.

### Deploy from the terminal

Prefer the terminal? Steps 1 and 2 with [Unkey CLI](https://www.unkey.com/docs/platform/cli/install) 2.1.1:

```bash
npm install -g unkey@2.1.1
unkey login

# Once per workspace: prints a URL to install the Unkey GitHub App on your account or org.
unkey github install

unkey projects create --name="Projects and Tasks" --slug=projects-tasks

unkey apps create --project=projects-tasks --name=web --slug=web \
  --git='{"repository":"<owner>/<repo>","defaultBranch":"main"}'

for env in production preview; do
  unkey environments settings update --project=projects-tasks --app=web --environment=$env \
    --healthcheck='{"method":"GET","path":"/healthz"}' \
    --openapi-spec-path=/openapi.json
done
```

`--openapi-spec-path=/openapi.json` tells the gateway where this app serves its spec, so request validation and spec diff can run against the document generated from the Zod schemas.

Connecting a database is not in the CLI, so connect PlanetScale in the dashboard, run the migrations, and add Key Auth. Then deploy:

```bash
unkey deployments create --project=projects-tasks --app=web --environment=production
```

### Key Auth on the v1 routes

`/`, `/assets`, `/demo`, `/healthz`, `/openapi.json`, and `/docs` stay public. The Unkey gateway protects `/v1/*` with a Key Auth policy. Invalid, missing, or rate-limited keys are rejected with 401, 403, or 429 before Express sees them. The gateway strips client-supplied `X-Unkey-*` headers and sets one `X-Unkey-Principal` JSON header. This app reads that header and checks `tasks.read` or `tasks.write`. Postgres does not store API keys.

The policy matches the literal prefix `/v1/`, so this app routes case-sensitively to keep its own paths and the policy's paths in step. Two kinds of traffic skip the gateway and can therefore carry any header, including a forged principal: private traffic from another app over an app connection, and anything that reaches the process directly, such as local development. Treat the principal header as trustworthy only on gateway traffic.

Create a keyspace, the two permissions, and a key. The CLI still calls a keyspace an API, and a keyspace has two ids. `unkey apis create` prints the API id (`api_...`), which `unkey keys create` takes as `--api-id`. The policy needs the keyspace id (`ks_...`), which is on the keyspace's Settings page in the dashboard.

```bash
npm install -g unkey@2.1.1
unkey login

unkey apis create --name="Projects and Tasks"

unkey permissions create --name="Read tasks" --slug=tasks.read
unkey permissions create --name="Write tasks" --slug=tasks.write

unkey keys create --api-id=<api id> --name="Editor" \
  --external-id=user_123 \
  --permissions=tasks.read,tasks.write
```

In the dashboard, the same steps are Keyspaces (APIs), then Permissions, then a key in that keyspace with `tasks.read` and `tasks.write`.

Attach Key Auth to `/v1/` on production and preview, then redeploy. A policy change applies on the next deployment. `credits` is 0 so a successful check does not spend credits.

```bash
POLICY='[{"name":"Key auth for /v1","enabled":true,"match":[{"path":{"path":{"prefix":"/v1/"}}}],"keyauth":{"keyspaces":["<keyspace id>"],"locations":[{"bearer":{}}],"credits":0}}]'

unkey gateway policies set --project=projects-tasks --app=web --environment=production --policies="$POLICY"
unkey gateway policies set --project=projects-tasks --app=web --environment=preview --policies="$POLICY"

unkey deployments create --project=projects-tasks --app=web --environment=production
```

Or in the dashboard: open the app, choose Policies, Add policy, type Key Auth, set the path prefix to `/v1/`, pick the keyspace, and save it for production and preview. Callers send `Authorization: Bearer` and the Unkey API key. The OpenAPI document describes that bearer scheme, which is what Scalar shows at `/docs`.

## Run it locally

Needs Node.js 26.15.1 (see `.nvmrc` and `engines.node`) and Postgres. `docker compose up -d` starts Postgres 17 with the user, password, and database from `.env.example`.

```bash
cp .env.example .env
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://127.0.0.1:8080 for the demo page, or http://127.0.0.1:8080/docs for the API reference.

Locally there is no gateway, so `/v1` reads `X-Unkey-Principal` from the client. That header is trustworthy only after the Unkey gateway has stripped anything the caller sent and set the header itself. On your machine anyone who can reach the port can send a fake principal. Use it for local curl and tests. To verify real keys locally, run Frontline in front of this app: [Local development with the gateway](https://www.unkey.com/docs/compute/gateway/local-development).

```bash
curl -s http://127.0.0.1:8080/v1/projects \
  -H 'X-Unkey-Principal: {"version":"v1","subject":"user_123","type":"API_KEY","source":{"key":{"keyId":"key_local","keySpaceId":"ks_local","name":"Local","roles":[],"permissions":["tasks.read","tasks.write"]}}}'
```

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

Add variables per environment in the dashboard under **App settings** > **Environments**, or with `unkey environments variables`. Mark secrets as sensitive so they are write-only.

## Project structure

```text
.
├── src/
│   ├── server.ts          # listens on 0.0.0.0:$PORT, closes HTTP and the pool on SIGTERM/SIGINT
│   ├── app.ts             # helmet, cors, pino-http, routes, Scalar docs
│   ├── auth/              # reads the gateway principal, checks tasks.read and tasks.write
│   ├── db/                # Drizzle schema, migrate, seed, cursor pagination
│   ├── demo/              # sample data and the query behind the public /demo routes
│   ├── http/              # Zod schemas, validation, RFC 9457 errors
│   ├── openapi/           # OpenAPI 3.1 document built from those Zod schemas
│   └── routes/
├── public/                # demo page served at /, plain HTML, CSS, and JS
├── drizzle/               # committed SQL migrations
├── test/                  # Vitest + supertest against Postgres
├── scripts/smoke.sh
├── docker-compose.yml     # local Postgres only
├── .nvmrc                 # Node 26.15.1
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

**Keep `/demo` public, read-only, and limited to sample rows.** `src/demo/store.ts` only queries the fixed IDs in `src/demo/sample-data.ts`. Do not widen those queries: anyone can call `/demo` without a key, so a wider query would publish private rows.

**Deploy.** Needs Unkey CLI 2.1.1 and a CLI session from `unkey login`. The login is OAuth in the browser, so a human has to approve it: run `unkey login --no-browser`, hand them the printed URL, and wait for `Signed in.`. Then confirm the workspace before you deploy:

```bash
unkey whoami
unkey workspace list    # if you have more than one, pick it with: unkey workspace switch <workspace-id>
```

Then connect the repo and set the health check and OpenAPI path on production and preview. Unkey detects Node and builds automatically. The server exits on boot without `DATABASE_URL`, so do not deploy yet.

```bash
# Once per workspace: prints a URL to install the Unkey GitHub App on your account or org.
unkey github install

unkey projects create --name="Projects and Tasks" --slug=projects-tasks

unkey apps create --project=projects-tasks --name=web --slug=web \
  --git='{"repository":"<owner>/<repo>","defaultBranch":"main"}'

for env in production preview; do
  unkey environments settings update --project=projects-tasks --app=web --environment=$env \
    --healthcheck='{"method":"GET","path":"/healthz"}' \
    --openapi-spec-path=/openapi.json
done
```

Connecting PlanetScale is not in the CLI. Ask the operator to connect the database in the dashboard with variable names `DATABASE_URL` and `DATABASE_UNPOOLED_URL`, to run `npm run db:migrate` with their own PlanetScale credential, and to add the Key Auth policy on `/v1/`. Then deploy:

```bash
unkey deployments create --project=projects-tasks --app=web --environment=production
```

`deployments create` returns a deployment ID straight away. Poll it until `status` is `ready` (or `failed`, `cancelled`, `stopped`, `superseded`, `skipped`):

```bash
unkey deployments get --deployment-id=<deployment-id> --json
```

After that, remind the operator to run `npm run db:migrate` with their own PlanetScale credential before new code expects new tables or columns.

**Verify.** Success means these exit 0. The deployment page and `deployments get` list the domains.

```bash
unkey healthcheck https://<your-domain>.unkey.app/
unkey healthcheck https://<your-domain>.unkey.app/healthz
unkey healthcheck https://<your-domain>.unkey.app/openapi.json
unkey healthcheck https://<your-domain>.unkey.app/docs
```

**Rules for changes.** Keep `GET /healthz` returning 200 while the process can serve, with `database` reporting `up` or `down`. Never fail it on a database outage: Unkey restarts instances that fail the check, and a restart does not fix the database. Keep `npm start` listening on `0.0.0.0` and `PORT`. Keep `/openapi.json` generated from the Zod schemas that validate requests. Keep error bodies as `application/problem+json`. Do not add an API key table. The gateway verifies Unkey API keys and this app reads `X-Unkey-Principal`. Run the check commands above before you open a pull request.

## Learn more

- [Unkey compute docs](https://www.unkey.com/docs/compute)
- [Health checks](https://www.unkey.com/docs/compute/configure/health-checks)
- [Build settings](https://www.unkey.com/docs/compute/configure/build-settings)
- [PlanetScale on Unkey](https://www.unkey.com/docs/compute/integrations/planetscale/overview)
- [Unkey for agents](https://unkey.com/agents)

## License

MIT
