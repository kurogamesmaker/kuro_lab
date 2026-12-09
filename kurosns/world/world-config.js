// Public Colyseus WebSocket endpoint for KURO WORLD.
// Use wss:// so browser clients connect over TLS.
// Never place Supabase service-role credentials or private server secrets in this public file.
window.KURO_WORLD_CONFIG = Object.freeze({
  colyseusEndpoint: "wss://kuro-world-server-production.up.railway.app",
  roomName: "kuro_world",
  maxPlayers: 100
});
