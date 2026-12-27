const test = require("node:test");
const assert = require("node:assert/strict");

test("AI selects only facts supplied by the server", async () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.AI_API_KEY;
  process.env.AI_API_KEY = "test-provider";
  global.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.messages.length, 2);
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: '["score","invented"]' } }] })
    };
  };
  try {
    const ai = require("../match-ai");
    const selected = await ai.selectFacts("What is the score?", [
      { id: "score", text: "Current score: 12/1." }
    ]);
    assert.deepEqual(selected, ["Current score: 12/1."]);
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = originalKey;
  }
});
