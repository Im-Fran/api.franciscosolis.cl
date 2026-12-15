# Security Policy

## Supported versions

Only what is deployed is supported: the `api.franciscosolis.cl` code on `dev` and the
latest production tag. Fixes land on `dev` and ship with the next tag; older
tags are not patched.

## Reporting a vulnerability

**Please do not open a public issue for a security problem.**

Report it privately through GitHub:
[**Report a vulnerability**](https://github.com/Im-Fran/api.franciscosolis.cl/security/advisories/new)
(repository → **Security** → **Advisories** → **Report a vulnerability**).

Helpful things to include:

- What the issue is, and what an attacker gets out of it.
- Steps to reproduce, or a proof of concept.
- The affected URL or endpoint, and whether it is production or development.

What to expect:

- An acknowledgement within a few days.
- An assessment and a plan once the report is confirmed.
- A fix in the next release, with credit in the advisory unless you would
  rather not be named.

Please give a reasonable window for a fix before disclosing publicly.

## Scope

In scope: the API at `franciscosolis.cl` and its subdomains, as built from this
repository — for example authentication or authorization bypasses, injection,
exposure of other people's data, or a flaw in how a secret or token is handled.

Out of scope: vulnerabilities in third-party services (Cloudflare, MercadoPago,
Google), social engineering, denial of service through volume, and findings that
need a device or account that is already compromised.
