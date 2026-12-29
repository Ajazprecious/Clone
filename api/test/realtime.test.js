import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createRealtimeHub } from "../src/realtime.js";

test("realtime hub streams change notifications without exposing payload data", async () => {
  const client = new EventEmitter();
  client.query = async () => ({});
  client.release = () => {};
  const hub = createRealtimeHub();
  hub.start({ connect: async () => client });
  await new Promise((resolve) => setImmediate(resolve));

  const response = new EventEmitter();
  response.chunks = [];
  response.status = () => response;
  response.set = () => response;
  response.flushHeaders = () => {};
  response.write = (chunk) => {
    response.chunks.push(chunk);
    return true;
  };
  response.end = () => response.emit("close");
  hub.stream(new EventEmitter(), response);
  client.emit("notification", {
    channel: "fooda_updates",
    payload: JSON.stringify({ type: "orders" }),
  });

  assert.match(response.chunks.join(""), /event: ready/);
  assert.match(
    response.chunks.join(""),
    /event: change\ndata: \{"type":"orders"\}/,
  );
  hub.close();
});
