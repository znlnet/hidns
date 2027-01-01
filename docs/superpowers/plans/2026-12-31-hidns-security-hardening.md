# HiDNS Security Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the `znlnet/hidns` fork for personal Docker Compose use without removing existing DNS providers or changing the core DNS architecture.

**Architecture:** Keep the existing React + Express + TypeScript monorepo and provider registry. Apply focused security fixes at the GitHub Actions boundary, account API response boundary, SEA updater defaults, and container build/runtime boundary. Validate through existing Vitest suites and GitHub Actions.

**Tech Stack:** Node.js 24.22.1, TypeScript, Express, Vitest, pnpm, Docker Compose, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-31-hidns-security-hardening-design.md`

## Global Constraints

- Preserve all current DNS Provider adapters and capabilities.
- Do not modify `main`; work on `security/hardening-2026-12`.
- Keep Node.js at `>=24.22.1`.
- Use pnpm frozen lockfile for Docker dependency installation.
- Do not introduce new runtime dependencies for these fixes.
- Do not expose real DNS credentials in tests, logs, commits, or CI artifacts.

## Review Focus

- PR title/body containing shell metacharacters or newlines must remain data, never executable shell.
- PR body containing the output delimiter text must not corrupt GitHub Actions outputs.
- Provider hidden session fields must never be returned by account detail API, even with secret-display enabled.
- Default SEA startup and service installation must not silently enable self-update.
- Docker data bind mounts must remain writable by the non-root runtime user; missing JWT_SECRET must fail clearly.

---

### Task 1: Remove PR metadata shell injection

**Files:**
- Modify: `.github/workflows/pr-checks.yml`

**Interfaces:**
- Inputs: GitHub pull_request event fields.
- Outputs: job outputs title/body/author/branch/is_draft, consumed only through step environment variables.

- [ ] **Step 1: Encode PR title/body before writing job outputs**
  - In the PR info step, keep all event fields in `env:`.
  - Base64 encode title and body using `base64 -w0` and write only encoded single-line values to `$GITHUB_OUTPUT`.
  - Keep author, branch and draft values as outputs, but do not interpolate them into shell scripts.
- [ ] **Step 2: Consume values through environment variables**
  - Add `TITLE_B64` and `BODY_B64` to validation step env.
  - Decode with `printf '%s' "$TITLE_B64" | base64 -d` and equivalent for body.
  - Pass `BASE_REF` through env to git fetch/diff steps.
  - In summary step, pass title/author/branch via env and use printf, not expression interpolation in shell source.
- [ ] **Step 3: Review workflow for remaining untrusted interpolation**
  - Confirm no `github.event.pull_request.title`, `body`, `head_ref`, `base_ref`, or job output is embedded directly in a `run:` script.
- [ ] **Step 4: Validate YAML and shell fragments**
  - Run a YAML parse and inspect generated shell fragments for title/body payloads containing `$(touch /tmp/pwned)`, quotes, backticks, and newlines.
- [ ] **Step 5: Commit**
  - `fix(security): prevent pull request metadata shell injection`

### Task 2: Prevent hidden provider credentials leaking from account detail API

**Files:**
- Modify: `server/src/routes/accounts.ts`
- Modify: `server/src/routes/accounts.events.test.ts`

**Interfaces:**
- Existing helper: `hiddenConfigKeys(type: string): string[]`.
- Existing helper: `stripHiddenConfig(config, hiddenKeys)`.

- [ ] **Step 1: Add a regression test**
  - Mock a provider definition with `configFields: [{ key: 'sessionCookie', hidden: true }]`.
  - Mock security settings with `showDnsProviderSecrets: true`.
  - Request `GET /api/accounts/7` as an admin and assert `data.config` does not contain `sessionCookie`, while a normal non-hidden credential may be returned under the explicitly enabled admin setting.
- [ ] **Step 2: Run the focused test and confirm it fails**
  - Run: `pnpm --filter dnsmgr-server exec vitest run src/routes/accounts.events.test.ts`
  - Expected: new hidden-field assertion fails before the fix.
- [ ] **Step 3: Filter hidden fields before masking**
  - In `GET /:id`, parse config with `parseConfigRecord`, call `stripHiddenConfig(rawConfig, hiddenConfigKeys(account.type))`, then apply the existing showSecrets mask policy.
  - Keep current authorization and response shape.
- [ ] **Step 4: Re-run the focused test**
  - Expected: all tests in `accounts.events.test.ts` pass.
- [ ] **Step 5: Commit**
  - `fix(security): omit hidden provider session fields from account detail`

### Task 3: Make SEA self-updates opt-in for the fork

**Files:**
- Modify: `server/src/app.ts`
- Modify: `server/src/service/autoUpdater.ts`
- Modify: updater tests if an existing test suite is added or found.

**Interfaces:**
- CLI: `-u on|off`.
- Runtime flag: `HIDNS_AUTO_UPDATE=true|false`.

- [ ] **Step 1: Change default behavior**
  - Default parsed CLI value becomes `off`.
  - Installing a system service without an explicit `-u` argument persists `-u off`.
  - Explicit `-u on` remains supported.
- [ ] **Step 2: Point release lookup to the fork**
  - Change the release API from `HiPM-Tech/HiDNS` to `znlnet/hidns`.
- [ ] **Step 3: Verify behavior by focused tests or static checks**
  - Confirm default no-argument startup sets `HIDNS_AUTO_UPDATE=false`.
  - Confirm explicit `-u on` sets it true and `-u off` false.
  - Confirm updater release endpoint is the fork.
- [ ] **Step 4: Commit**
  - `fix(security): disable implicit upstream self-updates`

### Task 4: Harden Docker image and Compose deployment

**Files:**
- Modify: `Dockerfile`
- Modify: `docker-compose.yml`
- Modify: `.env.example`
- Modify: `README_zh.md`

**Interfaces:**
- Container port: 3001.
- Persistent data path: `/app/data`.
- Required deployment secret: `JWT_SECRET`.

- [ ] **Step 1: Freeze build inputs**
  - Change both Docker stages to `node:24.22.1-alpine`.
  - Change builder dependency install to `pnpm install --frozen-lockfile`.
- [ ] **Step 2: Run the production image as non-root**
  - Create/chown `/app/data` to `node:node`.
  - Set `USER node` before HEALTHCHECK/CMD.
- [ ] **Step 3: Harden Compose**
  - Build from the checked-out source instead of upstream `latest`.
  - Bind host port to `127.0.0.1:3001:3001`.
  - Require `JWT_SECRET` interpolation.
  - Set `TRUST_PROXY=1` for one local reverse-proxy hop.
  - Add `init: true`, `read_only: true`, tmpfs for `/tmp`, `cap_drop: [ALL]`, and `no-new-privileges:true`.
- [ ] **Step 4: Document deployment**
  - Explain generating a 32+ character secret, creating/chowning `data/`, reverse proxy HTTPS, and local-only port exposure.
- [ ] **Step 5: Validate**
  - Run Dockerfile build.
  - Run `docker compose config` with a test JWT_SECRET.
  - Confirm compose fails when JWT_SECRET is missing.
  - Start container and verify health endpoint and persistent SQLite writes.
- [ ] **Step 6: Commit**
  - `fix(docker): harden self-hosted deployment defaults`

### Task 5: Security report and full regression verification

**Files:**
- Create: `SECURITY_AUDIT.md`
- Create: `docs/superpowers/specs/2026-12-31-hidns-security-hardening-design.md`
- Create: `docs/superpowers/plans/2026-12-31-hidns-security-hardening.md`

- [ ] **Step 1: Record findings**
  - Separate confirmed defects, defense-in-depth improvements, and unverified hypotheses.
  - Explicitly document that provider credentials are currently persisted in account config JSON and require a separate at-rest encryption migration design.
  - Document that updater asset signature/hash validation remains incomplete and auto-update is opt-in.
- [ ] **Step 2: Run project gates**
  - `pnpm gate`
  - Docker image build and Compose validation.
- [ ] **Step 3: Review GitHub Actions results**
  - Confirm lint, tests, dependency audit and Docker build results.
- [ ] **Step 4: Final review**
  - Confirm no changes to `main`, no real credentials in repo, all providers retained, and no unreviewed update artifacts.
- [ ] **Step 5: Commit**
  - `docs(security): record HiDNS audit and hardening results`
