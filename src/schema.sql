CREATE TABLE IF NOT EXISTS accounts(
 email text PRIMARY KEY, password text NOT NULL, role text NOT NULL CHECK(role IN ('admin','viewer'))
);
CREATE TABLE IF NOT EXISTS sessions(
 digest text PRIMARY KEY, email text REFERENCES accounts ON DELETE CASCADE, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS workers(
 id uuid PRIMARY KEY, seen timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS jobs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL, payload jsonb NOT NULL,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','retrying','succeeded','dead','cancelled')),
 priority int NOT NULL, due timestamptz NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 started timestamptz, finished timestamptz, attempts int NOT NULL DEFAULT 0, max_attempts int NOT NULL,
 owner uuid, token uuid, expires timestamptz,
 creator text NOT NULL, request_key text, fingerprint text,
 period_seconds int, series uuid, error text,
 UNIQUE(creator,request_key),
 CHECK ((state='running')=(token IS NOT NULL AND expires IS NOT NULL AND owner IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ready ON jobs(priority DESC,due,created) WHERE state IN ('queued','retrying');
CREATE INDEX IF NOT EXISTS abandoned ON jobs(expires) WHERE state='running';
CREATE INDEX IF NOT EXISTS history ON jobs(created DESC);
CREATE INDEX IF NOT EXISTS outcomes ON jobs(finished);
CREATE TABLE IF NOT EXISTS events(
 seq bigserial PRIMARY KEY, job uuid REFERENCES jobs ON DELETE CASCADE, at timestamptz NOT NULL DEFAULT clock_timestamp(), message text NOT NULL
);
CREATE INDEX IF NOT EXISTS timeline ON events(job,seq);
CREATE TABLE IF NOT EXISTS artifacts(
 job uuid PRIMARY KEY REFERENCES jobs ON DELETE CASCADE, mime text NOT NULL, data bytea NOT NULL
);
CREATE OR REPLACE FUNCTION broadcast_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_notify('relay','changed');
 RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER job_change AFTER INSERT OR UPDATE OF state ON jobs FOR EACH ROW EXECUTE FUNCTION broadcast_update();
