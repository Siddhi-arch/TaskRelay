# HTTP and WebSocket API

The same host serves the dashboard and API. Use JSON for every POST including empty actions. A supplied Origin must match ORIGIN. Authenticate with the session cookie. Anonymous access is limited to login, static files and GET /health. A viewer can read the entire workspace. Admin is required for job mutations.

| Route | Behavior |
|---|---|
| POST /api/login | email and password, 204 with relay cookie |
| GET /api/me | email, role and expiry |
| POST /api/logout | Empty object, revokes session, 204 |
| POST /api/jobs | 202 with id. Optional Idempotency-Key up to 128 letters, digits, underscores, dots, colons or hyphens |
| GET /api/jobs | Latest 25. Optional state, q for ID or type, offset from 0 to 1000000 |
| GET /api/jobs/:id | Payload, timing, attempts, current error, series and ordered events |
| GET /api/jobs/:id/result | Download PDF, JSON or PNG on success |
| POST /api/jobs/:id/cancel | Empty object, pending or running jobs, 204 |
| POST /api/jobs/:id/retry | Empty object, dead jobs only, 204 |
| GET /api/metrics | State counts, terminal total and ok, latency in ms, hourly buckets, throughput and workers |

## PowerShell producer for local mode

```powershell
$base = 'http://localhost:3000/api'
$secret = Get-Content .local/credentials.json -Raw | ConvertFrom-Json
$body = @{email='admin@taskrelay.local'; password=$secret.admin} | ConvertTo-Json
Invoke-RestMethod "$base/login" -Method Post -ContentType application/json -Body $body -SessionVariable session
$job = Invoke-RestMethod "$base/jobs" -WebSession $session -Method Post -ContentType application/json -Headers @{'Idempotency-Key'='invoice-example-1'} -Body '{"kind":"invoice","payload":{"customer":"Studio","cents":12900},"priority":8}'
Invoke-RestMethod "$base/jobs/$($job.id)" -WebSession $session
```

## Inputs

Use kind and payload. Optional priority 0–9 defaults to 5. maxAttempts 1–8 defaults to 3. due accepts a UTC ISO timestamp ending in Z. periodSeconds accepts 60–31536000, with first execution due immediately unless specified. scheduled_report requires due or periodSeconds. Unknown fields fail validation.

| kind | payload example |
|---|---|
| report | `{"title":"Operations","lines":["First line","Second line"]}` |
| scheduled_report | Same report payload with scheduling fields on the outer job |
| invoice | `{"customer":"Studio","cents":2500}` |
| csv | `{"csv":"a,b\n1,2"}` |
| image | base64 of PNG/JPEG bytes without data URL prefix and numeric width 1–2048 |
| email | `{"to":"hello@example.org","subject":"Example"}` |

Body cap 800 KB. CSV cap 50,000 characters with a header row. Images allow up to 700,000 base64 characters, 12 million input pixels and output height up to 4096. Report text uses standard PDF fonts with limited character coverage.

Errors return an error string. Expect 400 for validation, 401 for authentication, 403 for authorization or request origin/type, 404 for missing resources, 409 for state or key conflicts, 413 for oversized requests, 429 for throttling and 500 for internal errors. Limit by IP per minute is 10 login requests and 600 other API requests. Compose uses Redis with atomic increment and expiry. Development uses an in-memory counter.

Use Socket.IO on the same origin with transport websocket and the session cookie. On change, re-fetch current data. The signal has no payload or replay cursor. Reconnect and poll to cover gaps.
