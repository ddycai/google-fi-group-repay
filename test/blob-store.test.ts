import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { getGlobalDispatcher, MockAgent, setGlobalDispatcher } from "undici";
import { blobStore } from "../src/blob-store.js";

const originalDispatcher = getGlobalDispatcher();
const originalToken = process.env.BLOB_READ_WRITE_TOKEN;
const originalStoreId = process.env.BLOB_STORE_ID;
let agent: MockAgent;

beforeEach(() => {
  delete process.env.BLOB_STORE_ID;
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_teststore_secret";
  agent = new MockAgent();
  agent.disableNetConnect();
  setGlobalDispatcher(agent);
});

afterEach(async () => {
  await agent.close();
  setGlobalDispatcher(originalDispatcher);
  if (originalToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
  else process.env.BLOB_READ_WRITE_TOKEN = originalToken;
  if (originalStoreId !== undefined) process.env.BLOB_STORE_ID = originalStoreId;
});

for (const [kind, served] of [["weak", 'W/"abc123"'], ["strong", '"abc123"']] as const) {
  test(`a ${kind} ETag from a read is sent as a strong one on the next write`, async () => {
    const state = { history: [], completed: ["earlier"] };
    let ifMatch: string | undefined;
    agent.get("https://teststore.private.blob.vercel-storage.com")
      .intercept({ path: /state\.json/, method: "GET" })
      .reply(200, JSON.stringify(state), { headers: { etag: served } });
    agent.get("https://vercel.com")
      .intercept({ path: /blob/, method: "PUT" })
      .reply((options) => {
        ifMatch = new Headers(options.headers as Record<string, string>).get("x-if-match") ?? undefined;
        return { statusCode: 200, data: JSON.stringify({ url: "u", downloadUrl: "d", pathname: "p", etag: '"next"' }) };
      });

    const snapshot = await blobStore.read();
    assert.deepEqual(snapshot.state, state);
    assert.equal(await blobStore.write(snapshot, state), true);
    assert.equal(ifMatch, '"abc123"');
  });
}
