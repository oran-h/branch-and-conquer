# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues, pull requests, or discussions.

Instead, report vulnerabilities privately through GitHub's **Private Vulnerability Reporting** feature:

1. Open the repository's **Security** tab on GitHub.
2. Select **Advisories** -> **Report a vulnerability**.
3. Provide a clear description of the issue, affected files or workflows, reproduction steps, and potential impact.

Private security reports are handled directly by the project maintainer and are never shared with third-party public AI review services.

## Scope

Reports are welcome for any security issue affecting:

- The web application and game runtime (`apps/web`)
- Core simulation and state/save parsing (`packages/*`)
- CI/CD workflows, scripts, and automation tooling (`.github/`, `scripts/`, `tools/`)
- Dependency or supply-chain risks and asset integrity

## Response Process

- The maintainer aims to acknowledge private reports promptly and evaluate severity and reproduction steps.
- Valid issues will be fixed privately where appropriate and disclosed once a remediation is deployed or merged.
- Please allow reasonable time to resolve the issue before any public disclosure.
