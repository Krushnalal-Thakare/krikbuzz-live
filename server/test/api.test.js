const test = require("node:test");
const assert = require("node:assert/strict");

test("health response contract", async () => {
  const response = await fetch("http://localhost:5000/api/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("match list exposes demo match", async () => {
  const response = await fetch("http://localhost:5000/api/matches");
  assert.equal(response.status, 200);
  const matches = await response.json();
  assert.ok(matches.some(match => match.id === "demo"));
});
