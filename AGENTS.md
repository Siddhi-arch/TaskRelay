# Working on TaskRelay
Keep PostgreSQL authoritative. Fence every worker write with its live lease. Keep handlers allowlisted and free of external side effects. Never commit secrets or local database files.
Run npm run build and npm test before shipping. Update docs/DEVELOPMENT_LOG.md with design changes and observed results. Use a dedicated disposable database for tests.
