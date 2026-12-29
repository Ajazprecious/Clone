export function createRealtimeHub() {
  const subscribers = new Set();
  let listener = null;
  let reconnectTimer = null;
  let closed = false;

  function broadcast(change) {
    const message = `event: change\ndata: ${JSON.stringify(change)}\n\n`;
    for (const response of subscribers) {
      if (response.destroyed || response.writableEnded) {
        subscribers.delete(response);
        continue;
      }
      response.write(message);
    }
  }

  function scheduleReconnect(db) {
    if (closed || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect(db);
    }, 5000);
    reconnectTimer.unref?.();
  }

  async function connect(db) {
    if (closed || listener) return;
    let client;
    try {
      client = await db.connect();
      if (typeof client.on !== "function") {
        client.release();
        return;
      }
      await client.query("LISTEN fooda_updates");
      listener = client;
      client.on("notification", (notification) => {
        if (notification.channel !== "fooda_updates") return;
        try {
          broadcast(JSON.parse(notification.payload));
        } catch (error) {
          console.error("Invalid realtime notification:", error.message);
        }
      });
      client.on("error", (error) => {
        console.error("Realtime database listener error:", error.message);
        if (listener !== client) return;
        listener = null;
        client.release(true);
        scheduleReconnect(db);
      });
      client.on("end", () => {
        if (listener !== client) return;
        listener = null;
        scheduleReconnect(db);
      });
    } catch (error) {
      if (client) client.release(true);
      console.error(
        "Could not start realtime database listener:",
        error.message,
      );
      scheduleReconnect(db);
    }
  }

  return {
    start(db) {
      void connect(db);
    },
    stream(req, res) {
      res.status(200).set({
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders?.();
      res.write("event: ready\ndata: {}\n\n");
      subscribers.add(res);

      const heartbeat = setInterval(() => {
        if (!res.write(": keep-alive\n\n")) return;
      }, 25000);
      heartbeat.unref?.();
      const cleanup = () => {
        clearInterval(heartbeat);
        subscribers.delete(res);
      };
      res.on("close", cleanup);
    },
    close() {
      closed = true;
      clearTimeout(reconnectTimer);
      if (listener) {
        listener.removeAllListeners("notification");
        listener.release();
        listener = null;
      }
      for (const response of subscribers) response.end();
      subscribers.clear();
    },
  };
}
