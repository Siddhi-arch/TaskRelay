# Run locally

Follow [the local instructions](../README.md#run-locally) for Node 24 and embedded PostgreSQL. For Docker, run node scripts/env.mjs once to create private settings and docker compose up --build to start PostgreSQL, initialization, one API and one worker. Visit http://localhost:3000. Stop with docker compose down to keep the database volume.

Use sample files. All signed-in users share one workspace. Keep this stack on loopback. The [Pages demo](https://siddhi-arch.github.io/TaskRelay/) runs in a browser tab and resets on reload.
