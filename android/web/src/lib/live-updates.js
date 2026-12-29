import { getToken } from "@/api/client";

const API_URL = import.meta.env.VITE_API_URL || "";

function shouldInvalidate(queryKey, changeType) {
  const parts = queryKey
    .filter((part) => typeof part === "string")
    .join(" ")
    .toLowerCase();
  if (changeType === "orders") return /order|rider/.test(parts);
  if (changeType === "riders") return /order|rider/.test(parts);
  if (changeType === "catalog")
    return /restaurant|menu|chef|drink|promo|platform/.test(parts);
  return false;
}

function handleChange(queryClient, change) {
  if (!["orders", "riders", "catalog"].includes(change?.type)) return;
  return queryClient.invalidateQueries({
    predicate: (query) => shouldInvalidate(query.queryKey, change.type),
  });
}

function parseEvent(chunk, queryClient) {
  let eventName = "message";
  const data = [];
  for (const line of chunk.split(/\r?\n/)) {
    if (line.startsWith("event:")) eventName = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trim());
  }
  if (eventName !== "change" || !data.length) return;
  try {
    void handleChange(queryClient, JSON.parse(data.join("\n")));
  } catch (error) {
    console.error("Could not process live update:", error);
  }
}

export function watchLiveUpdates(queryClient) {
  let controller;
  let retryTimer;
  let stopped = false;

  async function connect() {
    if (stopped || !getToken()) return;
    controller = new AbortController();
    try {
      const url = new URL("/api/events", API_URL || window.location.origin);
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${getToken()}` },
        signal: controller.signal,
      });
      if (!response.ok || !response.body)
        throw new Error(`Live updates unavailable (${response.status})`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!stopped) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf("\n\n")) !== -1) {
          parseEvent(buffer.slice(0, boundary), queryClient);
          buffer = buffer.slice(boundary + 2);
        }
      }
    } catch (error) {
      if (!stopped && error.name !== "AbortError")
        console.warn("Live updates disconnected:", error.message);
    }
    if (!stopped) {
      retryTimer = window.setTimeout(connect, 5000);
    }
  }

  const restart = () => {
    controller?.abort();
    clearTimeout(retryTimer);
    connect();
  };
  window.addEventListener("fooda:session", restart);
  connect();

  return () => {
    stopped = true;
    controller?.abort();
    clearTimeout(retryTimer);
    window.removeEventListener("fooda:session", restart);
  };
}
