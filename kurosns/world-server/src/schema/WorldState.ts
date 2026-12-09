import { schema, t, type SchemaType } from "@colyseus/schema";

export const WorldPlayer = schema({
  userId: t.string(),
  name: t.string(),
  x: t.number().default(0),
  z: t.number().default(0),
  yaw: t.number().default(0),
});
export type WorldPlayer = SchemaType<typeof WorldPlayer>;

export const WorldState = schema({
  players: t.map(WorldPlayer),
});
export type WorldState = SchemaType<typeof WorldState>;
