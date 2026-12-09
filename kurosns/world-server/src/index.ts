import { defineRoom, defineServer } from "colyseus";
import { WorldRoom } from "./rooms/WorldRoom.js";

const port = Number(process.env.PORT || 2567);

const server = defineServer({
  rooms: {
    kuro_world: defineRoom(WorldRoom),
  },
  express: (app: import("express").Express) => {
    app.get("/health", (_req: import("express").Request, res: import("express").Response) => {
      res.json({ ok: true, service: "kuro-world-colyseus", maxPlayersPerRoom: 100 });
    });
  },
});

server.listen(port);
