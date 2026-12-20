// @ts-check
// Keep every open tab in step. Server-Sent Events tell us when the saved list changed
// (from any tab or device); BroadcastChannel covers tabs in this browser when SSE is off.

/**
 * @param {{ sse: boolean, currentVersion: () => number, onStale: () => void }} options
 * @returns {{ notifyLocalChange: () => void, close: () => void }}
 */
export function startLiveSync({ sse, currentVersion, onStale }) {
  /** @type {number | undefined} */
  let timer;
  const stale = () => {
    clearTimeout(timer);
    timer = window.setTimeout(onStale, 150); // several events in a row cause one reload
  };

  /** @type {EventSource | null} */
  let source = null;
  if (sse && "EventSource" in window) {
    source = new EventSource("/api/v1/saved/stream");
    const check = (/** @type {MessageEvent} */ e) => {
      const { version } = JSON.parse(e.data);
      if (version > currentVersion()) stale();
    };
    source.addEventListener("saved", check);
    source.addEventListener("hello", check);
    source.addEventListener("resync", () => stale());
  }

  const channel = "BroadcastChannel" in window ? new BroadcastChannel("saved-jobs") : null;
  if (channel && !source) channel.onmessage = () => stale();

  return {
    notifyLocalChange: () => channel?.postMessage({ at: Date.now() }),
    close() {
      source?.close();
      channel?.close();
    },
  };
}
