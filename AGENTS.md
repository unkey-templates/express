# Agent instructions

This repository is the Unkey Express template: a Projects & Tasks REST API. The full guide for agents is the "For coding agents" section of [README.md](./README.md). The short version:

Start with [unkey.com/agents](https://unkey.com/agents) for how to connect to Unkey over MCP or the CLI. Everything below runs without an Unkey credential unless it says otherwise.

**Set up and check the code.** Run from the repository root with `DATABASE_URL` pointing at Postgres. Every command must exit 0.

```bash
npm ci
npm run db:migrate
npm run lint && npm run typecheck && npm test && npm run build
./scripts/smoke.sh
```

**Do not migrate on startup or during build.** Unkey deployment credentials cannot run DDL. Keep schema changes in `drizzle/` and apply them with `npm run db:migrate`, which reads `DATABASE_UNPOOLED_URL` and falls back to `DATABASE_URL`. Keep the runtime pool on `prepare: false`.

**Do not add an API key table.** Unkey API keys live in a keyspace. The gateway verifies `Authorization: Bearer` on `/v1/` and forwards `X-Unkey-Principal`. This app checks `tasks.read` and `tasks.write`. Public routes stay `/`, `/assets`, `/demo`, `/healthz`, `/openapi.json`, and `/docs`.

**Keep `/demo` public, read-only, and limited to sample rows.** `src/demo/store.ts` only queries the fixed IDs in `src/demo/sample-data.ts`. Do not widen those queries: anyone can call `/demo` without a key, so a wider query would publish private rows. The page at `/` is plain HTML, CSS, and JS in `public/`, with no build step.

**Check the server the way Unkey runs it.** `./scripts/smoke.sh` builds if needed, starts `PORT=8080 npm start`, and requires 200 from `/`, `/healthz`, `/openapi.json`, and `/docs`.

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
