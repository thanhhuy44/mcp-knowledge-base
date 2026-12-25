# Service Level Agreement

Acme Cloud targets 99.9% monthly uptime for the production API, web console, and search endpoints on all paid plans. Uptime is measured over each calendar month using external synthetic checks taken every 60 seconds from at least three regions.

A minute counts as unavailable when all monitoring regions fail to receive a successful response within 30 seconds. Scheduled maintenance announced at least 48 hours in advance on the status page is excluded from the uptime calculation, as are outages caused by force majeure, customer misconfiguration, or customer-controlled infrastructure.

## Incident response

Acme Cloud classifies incidents from P1 to P3. For a P1 outage, on-call engineers begin response within 30 minutes and post an update on `status.acmecloud.example` within 60 minutes. P2 incidents receive an initial response within 2 hours, and P3 incidents within 1 business day. A written postmortem is published within 5 business days after a P1 incident is resolved.

## Service credits

If monthly uptime falls below 99.9%, Business and Enterprise customers may request a service credit. Uptime from 99.0% to 99.899% earns a 10% credit of the monthly subscription fee. Uptime from 98.0% to 98.999% earns a 25% credit. Uptime below 98.0% earns a 50% credit. Credits are capped at 50% of the monthly fee and must be requested within 30 days after the affected month by emailing `sla@acmecloud.example`. Approved credits appear on the next invoice and are not paid in cash.
