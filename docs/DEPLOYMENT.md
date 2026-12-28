# Deployment runbook

## Local containers

On this Windows PC, Docker Desktop 4.103.0 is already installed for the current user. The CLI directory is `%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin`. WSL 3.0.5 is installed and firmware virtualization is enabled. Enabling Virtual Machine Platform returned 3010 and requires a restart. After saving work and restarting Windows, start Docker Desktop in Linux container mode. Complete any first-run prompts personally. In a fresh PowerShell terminal run the following from TaskRelay.

```powershell
wsl.exe --status
docker version
docker compose version
npm.cmd run test:compose
```

Check for a Server section in docker version. If the engine cannot start, review Docker Desktop diagnostics. This machine has 4 GB physical RAM and the [Docker Desktop Windows requirements](https://docs.docker.com/desktop/setup/install/windows-install/) specify 8 GB. A restart alone cannot guarantee success. Local development remains available through npm run dev. The isolated Compose check is also configured for a Linux GitHub Actions runner.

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

## Publish the repository

With permission, create an empty GitHub repository called TaskRelay. Replace OWNER with its account. From TaskRelay run the following once using a configured GitHub SSH key.

```sh
git remote add origin git@github.com:OWNER/TaskRelay.git
git push -u origin main
```

GitHub Actions runs build, tests with Redis, Chromium and Compose verification. On a verified main push the release job publishes ghcr.io/owner/taskrelay tagged with the full commit SHA using GITHUB_TOKEN. Enable Actions and allow package writes. The host deployment below builds the chosen revision from source. Publishing the image alone does not update a server.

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

No public endpoint or remote repository was created. The Compose CLI validated all three configurations. Container execution and hosted Actions remain pending.
