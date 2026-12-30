# Security Policy

React Trash Mail is a self-hosted disposable email workspace. Because it
receives untrusted mail over SMTP and renders it in a browser, security
reports are taken seriously and handled privately until a fix is available.

## Supported versions

| Version | Supported |
| --- | --- |
| Latest published Docker image (`latest` tag) | ✅ |
| `main` branch | ✅ |
| Older Docker images, tags, or forks | ❌ |

Security fixes land on `main` and are published in the next Docker image.
If you self-host, please update to the latest image before reporting an
issue, and include the image digest or commit SHA you are running.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's private
vulnerability reporting:

1. Go to the repository's **Security** tab.
2. Choose **Report a vulnerability** and fill in the advisory form.

Do **not** open a public issue, pull request, or discussion for a suspected
vulnerability, and do not include exploit details in public channels before
a fix is released.

A useful report includes:

- The affected component (for example SMTP ingestion, mailbox access
  control, authentication, IMAP, the web UI, or the Docker image).
- The version, image digest, or commit SHA affected.
- Step-by-step reproduction instructions, ideally with a minimal
  proof of concept using fictional mail and accounts.
- The impact you believe it has (for example reading another user's mail,
  account takeover, or stored XSS via a crafted message).
- Any suggested fix or mitigation, if you have one.

Never include real users' mail, passwords, tokens, invite codes, or other
secrets in a report. Redact them or reproduce with test data.

## Response expectations

This is a small, maintainer-led project, so timelines are best-effort:

- **Acknowledgement:** within 7 days of your report.
- **Triage:** we will confirm whether the report is in scope and
  reproducible, and share an initial severity assessment.
- **Fix:** confirmed vulnerabilities are fixed on `main` and shipped in a
  new Docker image. We will coordinate a disclosure date with you,
  normally after the fixed image is available.
- **Credit:** reporters are credited in the advisory/release notes unless
  you prefer to remain anonymous.

Please give us a reasonable window to ship a fix before disclosing
publicly. If you have not heard back within 14 days, you may follow up on
the same private advisory thread.

## Scope

In scope:

- Code in this repository: the mail server, web UI, browser extension,
  scripts, and the published Docker image.
- Authentication and session handling, invite flows, passkeys/SSO, and
  API keys.
- Mailbox ownership and access control, including private mailboxes,
  sharing, watch/RSS grants, forwarding, and IMAP access.
- Handling of untrusted input: SMTP messages, attachments, and HTML mail
  rendering/sanitization.
- Deployment defaults shipped in this repository (Dockerfile,
  `docker-compose.yml`) that leave a default installation exposed.

Out of scope:

- Vulnerabilities in third-party dependencies with no exploitable path in
  this project (please report those upstream; a heads-up here is still
  welcome if you believe this project is affected).
- Misconfiguration of a specific self-hosted deployment that departs from
  the documented setup (for example publishing MongoDB to the internet).
- Social engineering, physical attacks, and volumetric denial of service.
- Reports that require an already-compromised admin account or host,
  unless they show a privilege boundary being crossed.
- Automated scanner output without a demonstrated, reproducible impact.

## Safe harbor

Good-faith security research on your own installation, or on accounts and
mailboxes you own, is welcome. Please avoid accessing, modifying, or
deleting other people's mail or data, and stop and report as soon as you
have confirmed an issue.
