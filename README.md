# Express on Unkey

An Express 5 API in strict TypeScript that runs as a long-lived server on Unkey.

This is a small Express 5 API written in strict TypeScript. It compiles with `tsc`, runs as one Node.js process, and shuts down cleanly when a new deployment replaces it. Unkey detects Node from `package.json` and `.nvmrc` and builds automatically, then serves the app on an `unkey.app` domain. Every push to GitHub ships a new version. Use it as the base for a REST API, a webhook receiver, or a backend for your frontend.

- `GET /` returns a response rendered by the server
- `GET /healthz` returns `{"status":"ok"}` with a 200, for Unkey's health check
- Listens on `0.0.0.0` and the port in `PORT`. Unkey sets `PORT` to 8080 by default
- Node.js 26.15.0, recorded in `.nvmrc` and `package.json` `engines.node`
- CI on every push: lint, typecheck, tests, build, and a smoke test of `/` and `/healthz`

## Deploy to Unkey

[Fork this repository](https://github.com/unkey-templates/express/fork), then connect the fork to an app. In the [Unkey dashboard](https://app.unkey.com), open a project and connect the GitHub repository. Or, with [Unkey CLI](https://www.unkey.com/docs/platform/cli/install) 2.1.1:

```bash
unkey apps create --project <project> --name web --slug web \
  --git='{"repository":"<owner>/<repo>","defaultBranch":"main"}'
```

Unkey detects Node from `package.json` and `.nvmrc` and builds automatically, no Dockerfile needed.

Set the health check for production and preview, then deploy:

```bash
unkey environments settings update --project <project> --app web --environment production \
  --healthcheck='{"method":"GET","path":"/healthz"}'

unkey environments settings update --project <project> --app web --environment preview \
  --healthcheck='{"method":"GET","path":"/healthz"}'

unkey deployments create --project <project> --app web --environment production
```

When the deployment reaches `ready`, the deployment page shows your `unkey.app` domain. Every push to `main` ships to production, and every other branch gets a preview deployment.

## Run it locally

Needs Node.js 26.15.0 (see `.nvmrc`).

```bash
npm install
npm run dev
```

Then, in another terminal:

```bash
curl -s http://localhost:8080/healthz
```

```text
{"status":"ok"}
```

```bash
curl -s http://localhost:8080/
```

```text
{"message":"Express on Unkey","region":"local","time":"2026-12-17T03:55:11.652Z"}
```

To run the compiled server the way Unkey does:

```bash
npm run build
PORT=8080 npm start
```

Then check both routes:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/healthz
```

Both print `200`.

Run the same checks CI runs:

```bash
npm run lint       # ESLint with typescript-eslint strict type-checked rules
npm run typecheck  # tsc --noEmit (strict)
npm test           # Vitest and supertest
npm run build      # tsc to dist/
```

## Environment variables

| Variable | What it does | Default |
| --- | --- | --- |
| `PORT` | Port the server listens on. Unkey sets it. | `8080` |
| `UNKEY_REGION` | Region the instance runs in. Set by Unkey, shown on `/`. | `local` |
| `UNKEY_DEPLOYMENT_ID` | ID of the running deployment. Set by Unkey. | unset |

Add your own variables per environment in the dashboard under **App settings** > **Environments**, or with `unkey environments variables`. Mark secrets as sensitive so they're write-only.

## Project structure

```text
.
├── src/
│   ├── app.ts       # createApp(): routes, 404 and error handlers
│   ├── config.ts    # loadConfig(): PORT and UNKEY_REGION, validated
│   └── server.ts    # listens on 0.0.0.0:PORT, closes cleanly on SIGTERM
├── test/            # Vitest and supertest
├── .nvmrc           # Node.js 26.15.0 for local installs and Unkey's builder
├── package.json     # engines.node and the start script
├── eslint.config.js
└── .github/workflows/ci.yml
```

## How it works

`createApp()` builds the Express app without listening, so tests drive it with supertest and never open a port. `server.ts` is the only file that listens. On `SIGTERM` it stops taking new connections and lets in-flight requests finish, which is what Unkey sends when a new deployment replaces an instance.

## For coding agents

Start with [unkey.com/agents](https://unkey.com/agents) for how to connect to Unkey over MCP or the CLI. Everything below runs without an Unkey credential unless it says otherwise.

**Set up and check the code.** Run from the repository root. Every command must exit 0.

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

**Check the server the way Unkey runs it.** Build, start on port 8080, and confirm `/` and `/healthz` return 200.

```bash
npm run build
PORT=8080 npm start
```

In another terminal:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/healthz
```

Both lines must be `200`.

**Deploy.** Needs Unkey CLI 2.1.1 and a CLI session from `unkey login`. The login is OAuth in the browser, so a human has to approve it: run `unkey login --no-browser`, hand them the printed URL, and wait for `Signed in.`. Then confirm the workspace before you deploy:

```bash
unkey whoami
unkey workspace list    # if you have more than one, pick it with: unkey workspace switch <workspace-id>
```

Then connect the repo to an app, set the health check, and deploy. Unkey detects Node from `package.json` and `.nvmrc` and builds automatically, no Dockerfile needed.

```bash
# Once per workspace: prints a URL to install the Unkey GitHub App on your account or org.
unkey github install

unkey apps create --project <project> --name web --slug web \
  --git='{"repository":"<owner>/<repo>","defaultBranch":"main"}'

unkey environments settings update --project <project> --app web --environment production \
  --healthcheck='{"method":"GET","path":"/healthz"}'

unkey environments settings update --project <project> --app web --environment preview \
  --healthcheck='{"method":"GET","path":"/healthz"}'

unkey deployments create --project <project> --app web --environment production
```

`deployments create` returns a deployment ID straight away. Poll it until `status` is `ready` (or `failed`, `cancelled`, `stopped`, `superseded`, `skipped`):

```bash
unkey deployments get --deployment-id=<deployment-id> --json
```

**Verify.** Success means both of these exit 0. The deployment page and `deployments get` list the domains.

```bash
unkey healthcheck https://<your-domain>.unkey.app/
unkey healthcheck https://<your-domain>.unkey.app/healthz
```

**Rules for changes.** Keep `GET /healthz` cheap and returning 200. Keep listening on `0.0.0.0` and `PORT`. Keep Node.js 26.15.0 in `.nvmrc` and `engines.node`. Do not add a Dockerfile. Run the check commands above before you open a pull request.

## Learn more

- [Unkey compute docs](https://www.unkey.com/docs/compute)
- [Health checks](https://www.unkey.com/docs/compute/configure/health-checks)
- [Environment variables](https://www.unkey.com/docs/compute/configure/environment-variables)
- [Unkey for agents](https://unkey.com/agents)

## License

MIT
