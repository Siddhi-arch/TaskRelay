# Deployment runbook

## Public GitHub Pages demo

[Open TaskRelay](https://siddhi-arch.github.io/TaskRelay/). No account or browser extension is required. The Pages build uses the repository path /TaskRelay/ for application and worker assets. It never requests a session, sends payloads to the server or opens a Socket.IO connection. A refresh starts a fresh sample session. Keep the tab open while testing scheduled jobs.

The verify job builds and exercises the demo in Chromium. Successful main builds upload only demo-dist. The pages job deploys that artifact through GitHub Actions. A fresh fork needs Pages configured to use GitHub Actions and a matching Vite base path in package.json. Use npm run demo:build followed by npm run demo:test for local checks.

The Pages site demonstrates the job lifecycle inside one browser. To exercise durable claims, crash recovery and authentication, use the Docker setup below. Render remains an optional full-stack deployment.

## Free Render demo

The [Render Blueprint](../render.yaml) requests three free resources in Singapore. One web container runs two independent workers and the API. PostgreSQL and Redis-compatible Key Value accept private connections only. The public dashboard requires sign-in.

1. Open [Deploy TaskRelay on Render](https://render.com/deploy?repo=https://github.com/Siddhi-arch/TaskRelay). Select a free workspace without a payment method or existing free Postgres or Key Value instances. Stop if any resource shows a charge or requires a payment method. Never replace an existing database.
2. Confirm the web service, Postgres and Key Value all say **Free**. Approve the Blueprint. Wait for **Live**, then open the assigned HTTPS URL and visit `/health`. Expect `{"ok":true}`.
3. In the web service's Environment settings, reveal the generated ADMIN_PASSWORD privately. Sign in as **admin@taskrelay.local**. For read-only access use **viewer@taskrelay.local** and VIEWER_PASSWORD. Keep both values private. These passwords are separate from local credentials. Initialization creates accounts once and does not rotate existing passwords on redeploy.
4. Check **Live** and two worker heartbeats. Submit a CSV job, wait for success and download the result. Confirm the record count matches the input. Keep the assigned hostname as the origin. A custom hostname requires setting ORIGIN to its exact HTTPS origin.
5. Automatic deployment is disabled. For updates, confirm GitHub Actions passed on the chosen commit and deploy it manually from Render.

Render's [free service limits](https://render.com/docs/free) include sleep after 15 minutes without inbound traffic and database expiry after 30 days. Scheduled jobs wait during sleep and can resume while PostgreSQL remains available. Key Value counters can reset on restart. Export any data you need before database expiry. Free quotas are shared across a workspace. Do not add billing details or enable paid upgrades for this demo.

Run `npm run test:hosted` to check the layout locally. This uses a 512 MB application container, production cookies and a simulated external HTTPS origin over loopback HTTP. It verifies job completion and both worker heartbeats. Public DNS and provider-issued certificates require a live deployment.

## Local containers

On this Windows PC, Docker Desktop 4.103.0 is installed for the current user. The CLI directory is `%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin`. The restart after enabling Virtual Machine Platform is complete. Docker Engine 29.10.2 started on WSL 2 and passed the isolated test. To repeat it, start Docker Desktop in Linux container mode and run the following from TaskRelay in PowerShell.

```powershell
wsl.exe --status
docker version
docker compose version
$env:COMPOSE_PARALLEL_LIMIT = '1'
npm.cmd run test:compose
```

Wait for a Server section in docker version. The first engine startup took several minutes on this PC. Its 4 GB physical RAM is below the 8 GB in the [Docker Desktop Windows requirements](https://docs.docker.com/desktop/setup/install/windows-install/). The parallel limit reduces simultaneous Compose operations. The test removes its own stack on completion. To keep the dashboard running, start the normal stack below.

On another host, install Docker Engine with Compose v2.24.4 or newer, or Docker Desktop using Linux containers. Use Node 24 for the secret generator. Stop the development launcher to free port 3000. Skip the first command if .env already exists. This workspace already has one.

```sh
node scripts/env.mjs
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps -a
docker compose logs --tail=40 migrate api worker
curl --fail http://localhost:3000/health
docker compose up -d --scale worker=4
```

The initializer exits after applying schema and seeding accounts. It never overwrites an existing password. Sign in with ADMIN_EMAIL and ADMIN_PASSWORD from .env. The database uses a persistent volume and the API publishes only on loopback. Use docker compose down to stop while retaining data. Keep .env outside version control. Its generator refuses to overwrite existing files. Use URL-safe database passwords.

## GitHub publication and CI

[Siddhi-arch/TaskRelay](https://github.com/Siddhi-arch/TaskRelay) is public. [GitHub Actions](https://github.com/Siddhi-arch/TaskRelay/actions/workflows/ci.yml) runs the build, tests with Redis, Chromium, standard Compose and the single-container hosted layout. The release job targets ghcr.io/siddhi-arch/taskrelay tagged with the full commit SHA. Render builds directly from source and needs no registry credentials.

## Public HTTPS on a cloud VM

1. Provision a Linux VM with Docker Engine, Compose v2.24.4+, Git, curl and Node 24 available to a trusted deployment account. A provider may charge for the machine, DNS or bandwidth. Set a DNS A record for your hostname to the VM public address. Configure AAAA only if IPv6 is routed. Allow public TCP 80 and 443. Restrict SSH to administrators. Keep 3000, 5432 and 6379 private.
2. On the VM clone the repository with a read-only deploy key if private. Substitute your actual owner and hostname.

```sh
git clone git@github.com:OWNER/TaskRelay.git
cd TaskRelay
umask 077
node scripts/env.mjs
sed -i 's/^DOMAIN=.*/DOMAIN=relay.example.org/' .env
docker compose -f compose.yaml -f compose.cloud.yaml config --quiet
docker compose -f compose.yaml -f compose.cloud.yaml up -d --build --wait
docker compose -f compose.yaml -f compose.cloud.yaml ps -a
curl --retry 10 --retry-all-errors --retry-delay 5 --fail https://relay.example.org/health
```

3. Replace relay.example.org in both commands before running. Caddy terminates TLS and forwards WebSocket upgrades. The overlay removes direct API publishing, enables secure cookies and trusts exactly one proxy. Open the HTTPS origin, log in, check two workers, submit a report and download it. Keep the hostname in DOMAIN without scheme or trailing slash.
4. Before updates, take an encrypted off-host backup of the database and .env, test restore to a separate system and record the deployed commit. A local dump can be made with `docker compose exec -T db pg_dump -U relay -Fc relay > ../taskrelay.dump` on Linux. Review changes, run `git pull --ff-only` and repeat the cloud compose up command. For rollback check out the prior SHA and rebuild if schema compatible. Recover incompatible changes from a verified backup. Always include both Compose files for cloud lifecycle operations.

## Boundaries

This is a single-host deployment. It has no automatic PostgreSQL failover, managed backups or outbound email. Separate schema and runtime SQL privileges, resource quotas, secret rotation, audit retention and database failover are recommended before storing customer data. Deploy workers on additional machines only with private authenticated database access. Point DATABASE_URL at the same PostgreSQL service. Each worker runs `node --import tsx src/worker.ts` using the built image. Use verified TLS for remote connections.

The local container test passed. The VM overlay passed configuration validation. The optional VM procedure is separate from the free Render demo.
