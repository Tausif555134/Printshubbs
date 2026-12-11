import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../src/worker.ts", import.meta.url), "utf8");

test("Better Auth is configured with D1 and secret supplied by binding", () => {
  assert.match(worker, /from "better-auth"/);
  assert.match(worker, /database: env\.DB/);
  assert.match(worker, /secret: env\.BETTER_AUTH_SECRET/);
  assert.doesNotMatch(worker, /BETTER_AUTH_SECRET\s*[:=]\s*["'][A-Za-z0-9]+["']/);
});

test("new auth lives under a separate route and does not edit legacy tables", () => {
  for (const model of ["ba_user", "ba_session", "ba_account", "ba_verification"]) {
    assert.ok(worker.includes('"'+model+'"'));
  }
  assert.match(worker, /url\.pathname\.startsWith\("\/api\/auth\/"\)/);
});

test("origin allowlist excludes third-party origins", () => {
  assert.match(worker, /if \(origin && !TRUSTED_ORIGINS\.includes\(origin\)\)/);
  assert.doesNotMatch(worker, /Access-Control-Allow-Origin.*\*/);
});
