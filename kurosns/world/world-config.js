// KURO WORLD realtime service. The Worker is hosted separately from the SNS API gateway.
window.KURO_WORLD_CONFIG = Object.freeze({
  realtimeEndpoint: "wss://kuro-world-realtime.kurogamesmaker.workers.dev",
  roomName: "kuro_world",
  maxPlayers: 100
});
