// KURO WORLD realtime and its token-auth gateway both run through Kurogamesmaker Cloudflare Workers.
window.KURO_WORLD_CONFIG = Object.freeze({
  realtimeEndpoint: "wss://kuro-world-realtime.kurogamesmaker.workers.dev",
  roomName: "kuro_world",
  maxPlayers: 100
});
