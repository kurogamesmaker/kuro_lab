-- A host's own WebSocket vote is not echoed to its socket. Persist that vote
-- through the host state path and check the start quorum locally.
DO $unon_host_final_vote_start$
DECLARE
  v_html text;
BEGIN
  SELECT html_content INTO v_html
  FROM public.game_studio_games
  WHERE id='faa155cb-2143-4361-9a96-dc759d334e46'::uuid
  FOR UPDATE;
  IF v_html IS NULL THEN RAISE EXCEPTION 'UNON game not found'; END IF;

  IF position($old$async function lobbyVote(kind){
 const conn=room;if(!conn)throw new Error("ルームに接続していません。");
 if(kind!=="ready"&&kind!=="start")throw new Error("投票内容が正しくありません。");
 await conn.send("unon-vote",{vote:kind});
 const latest=await readDurableState(conn),state=latest&&latest.state;
 if(state&&(state.phase==="playing"||state.phase==="finished")){
  const snap=await api.gameState(conn.id);
  return {started:!!snap,snap:snap};
 }
 return {started:false};
}$old$ in v_html)>0 THEN
    v_html:=replace(v_html,
$old$async function lobbyVote(kind){
 const conn=room;if(!conn)throw new Error("ルームに接続していません。");
 if(kind!=="ready"&&kind!=="start")throw new Error("投票内容が正しくありません。");
 await conn.send("unon-vote",{vote:kind});
 const latest=await readDurableState(conn),state=latest&&latest.state;
 if(state&&(state.phase==="playing"||state.phase==="finished")){
  const snap=await api.gameState(conn.id);
  return {started:!!snap,snap:snap};
 }
 return {started:false};
}$old$,
$new$async function lobbyVote(kind){
 const conn=room;if(!conn)throw new Error("ルームに接続していません。");
 if(kind!=="ready"&&kind!=="start")throw new Error("投票内容が正しくありません。");
 await conn.send("unon-vote",{vote:kind});
 // Durable Objects do not echo a player's own vote to that same socket.
 // If the host is the final voter, explicitly persist the host's vote and
 // run the quorum check locally instead of waiting for a broadcast that never arrives.
 if(isHostConnection(conn)){
  await persistHostLobby(players=>{
   const self=players.find(p=>p.id===UID);
   if(self){self.ready=true;if(kind==="start")self.start=true}
  },conn);
  await maybeStartLobby(conn);
 }
 const latest=await readDurableState(conn),state=latest&&latest.state;
 if(state&&(state.phase==="playing"||state.phase==="finished")){
  const snap=await api.gameState(conn.id);
  return {started:!!snap,snap:snap};
 }
 return {started:false};
}$new$);
  ELSIF position($new$// Durable Objects do not echo a player's own vote to that same socket.$new$ in v_html)=0 THEN
    RAISE EXCEPTION 'UNON lobbyVote anchor not found';
  END IF;

  UPDATE public.game_studio_games
  SET html_content=v_html,updated_at=now()
  WHERE id='faa155cb-2143-4361-9a96-dc759d334e46'::uuid;
END
$unon_host_final_vote_start$;
