# Rate Limits

Acme Cloud allows 120 API requests per minute per workspace by default. All API keys in a workspace share that 120 requests-per-minute allowance, so creating additional keys does not increase the limit.

Limits are enforced over a rolling 60-second window. Each response includes `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` headers so clients can pace their traffic. Document uploads, search queries, and metadata requests all count as one request each, regardless of response size.

When a client exceeds the limit, Acme Cloud returns HTTP status `429 Too Many Requests` with a `Retry-After` header giving the number of seconds to wait. Clients should honor `Retry-After` and retry with exponential backoff plus jitter. Requests rejected with 429 do not count toward the next window, but repeated retries without a delay can keep the client rate-limited.

Team, Business, and Enterprise workspaces may request a permanent limit increase by contacting support at `support@acmecloud.example`. Include the workspace ID, expected peak requests per minute, and a short description of the integration. Acme Cloud reviews increase requests within 2 business days and typically grants up to 600 requests per minute for approved Business workspaces.

Automated ingestion jobs and batch exports are subject to the same 120 requests-per-minute limit. For large migrations, ask support about a temporary maintenance window. Acme Cloud may adjust default limits with 30 days' notice, and current limits are always listed on the status page.
