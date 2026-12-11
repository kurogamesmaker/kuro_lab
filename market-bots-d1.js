import {
 marketJson,marketParseJson,marketGetAll,marketRequireAdmin,marketGetSharedRow,
 marketExecutePendingOrders,marketApplyStockTrade,marketGuardedBatch,marketAdminAudit,marketNormalizeState
} from "./kuro-market-d1.js";
const ORIGINS=new Set(["https://kurolab.cc.cd","https://www.kurolab.cc.cd","https://admin.kurolab.cc.cd"]);
const LABELS={momentum:"トレンド型",value:"バリュー型",contrarian:"逆張り型",news:"ニュース反応型",balanced:"バランス型"};
function newsBias(state,symbol){
 const articles=(Array.isArray(state.newsArticles)?state.newsArticles:[]).filter(a=>a&&a.status==="published"&&Array.isArray(a.factIds)&&a.factIds.includes("quote-"+symbol));
 const body=articles.map(a=>[a.title,a.summary,a.body].join(" ")).join(" ");if(!body)return 0;
 const up=["上昇","増加","好調","改善","上回","強気","成長","最高益","上方修正","好材料"].filter(w=>body.includes(w)).length;
 const down=["下落","減少","悪化","下回","弱気","赤字","下方修正","不振","懸念","悪材料"].filter(w=>body.includes(w)).length;
 return up>down?1:down>up?-1:0;
}
export function chooseSide(bot,c,state,account){
 const p=Number(c.p),o=Number(c.o);if(!(p>0)||!(o>0))return null;
 const change=p/o-1,h=account.hold[c.s]||{q:0,a:0},q=Math.max(0,Number(h.q)||0),avg=Number(h.a)||0;
 const gain=avg>0?p/avg-1:0,bias=newsBias(state,c.s);
 if(q>0){const target=bot.strategy==="contrarian"?0.012:bot.strategy==="value"?0.02:bot.strategy==="balanced"?0.01:0.025;
  const stop=bot.strategy==="news"?-0.045:-0.05;
  return gain>=target||gain<=stop||(bot.strategy==="news"&&bias<0)?"sell":null;
 }
 switch(bot.strategy){
  case "momentum":return change>=-0.05&&change<=0.18?"buy":null;
  case "value":return change<=0.16?"buy":null;
  case "contrarian":return change<=0.005?"buy":null;
  case "news":return bias>0||change<=-0.01||(bias===0&&change<=0.15)?"buy":null;
  default:return change<=0.18?"buy":null;
 }
}
export function buyQuantity(c,p,cash,position){
 const shares=Math.max(1,Number(c.sh)||1),lot=Math.max(1,Math.min(5,Math.floor(shares*0.0005)));
 const cashCap=Math.max(0,Math.floor(Math.min(2500,Math.max(0,cash))/(p*1.001)));
 const positionCap=Math.max(0,Math.floor((2500-position)/(p*1.001)));
 return Math.max(0,Math.min(lot,cashCap,positionCap));
}
async function readBotAdmin(db){
 const setting=await db.prepare("SELECT enabled,max_trades_per_tick,cooldown_seconds,updated_at FROM market_bot_settings WHERE id=1").first();
 if(!setting)throw Object.assign(new Error("BOT設定テーブルが未適用です。デプロイ完了後に再読み込みしてください。"),{status:503});
 const rows=await marketGetAll(db.prepare("SELECT bot_id,name,strategy,enabled,cash,holdings_json,trade_count,last_trade_at,last_error FROM market_bot_accounts ORDER BY bot_id"));
 const trades=await marketGetAll(db.prepare("SELECT t.id,t.bot_id,b.name AS bot_name,t.symbol,t.side,t.quantity,t.price,t.notional,t.fee,t.created_at FROM market_bot_trades t LEFT JOIN market_bot_accounts b ON b.bot_id=t.bot_id ORDER BY t.created_at DESC LIMIT 100"));
 const totals=await db.prepare("SELECT COUNT(*) AS count,COALESCE(SUM(quantity),0) AS volume,COALESCE(SUM(notional),0) AS notional FROM market_bot_trades").first();
 const list=rows.map(r=>({botId:r.bot_id,name:r.name,strategy:r.strategy,strategyLabel:LABELS[r.strategy]||"自動売買型",enabled:Number(r.enabled)===1,cash:Number(r.cash)||0,holdings:marketParseJson(r.holdings_json,{}),tradeCount:Number(r.trade_count)||0,lastTradeAt:r.last_trade_at||null,lastError:String(r.last_error||"")}));
 return {ok:true,settings:{enabled:Number(setting.enabled)===1,maxTradesPerTick:Number(setting.max_trades_per_tick)||3,cooldownSeconds:Number(setting.cooldown_seconds)||180,updatedAt:setting.updated_at||null},
  summary:{botCount:list.length,enabledCount:list.filter(x=>x.enabled).length,tradeCount:Number(totals?.count)||0,volume:Number(totals?.volume)||0,notional:Number(totals?.notional)||0},bots:list,trades};
}
export async function handleKuroMarketBotsRequest(request,env){
 const origin=request.headers.get("Origin")||null,db=env?.KURO_BACKEND_DB;
 if(request.method==="OPTIONS"){const headers={"Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"authorization, content-type, accept","Access-Control-Max-Age":"600","Vary":"Origin"};if(origin&&ORIGINS.has(origin))headers["Access-Control-Allow-Origin"]=origin;return new Response(null,{status:204,headers});}
 if(!db)return marketJson({error:"市場データベースに接続できません。"},503,origin);
 if(request.method==="POST"&&origin&&!ORIGINS.has(origin))return marketJson({error:"Origin not allowed"},403,origin);
 try{
  if(request.method==="GET"){await marketRequireAdmin(request,env);return marketJson(await readBotAdmin(db),200,origin);}
  if(request.method!=="POST")return marketJson({error:"method_not_allowed"},405,origin);
  const auth=await marketRequireAdmin(request,env),raw=await request.text();
  if(new TextEncoder().encode(raw).byteLength>12000)throw Object.assign(new Error("リクエストが大きすぎます。"),{status:413});
  let body;try{body=raw?JSON.parse(raw):{};}catch(_){throw Object.assign(new Error("JSONが正しくありません。"),{status:400});}
  const action=String(body.action||""),now=new Date().toISOString();
  if(action==="settings"){
   const enabled=body.enabled===true?1:0,max=Math.floor(Number(body.maxTradesPerTick)),cooldown=Math.floor(Number(body.cooldownSeconds));
   if(!(max>=1&&max<=6)||!(cooldown>=120&&cooldown<=3600))throw Object.assign(new Error("取引数またはBOT待機時間が範囲外です。"),{status:400});
   await db.prepare("UPDATE market_bot_settings SET enabled=?,max_trades_per_tick=?,cooldown_seconds=?,updated_at=?,updated_by=? WHERE id=1").bind(enabled,max,cooldown,now,auth.user.id).run();
   await marketAdminAudit(db,auth.user.id,"market_bots_settings",null,{enabled:Boolean(enabled),maxTradesPerTick:max,cooldownSeconds:cooldown});
  }else if(action==="bot"){
   const botId=String(body.botId||"");
   if(!/^kuro-bot-[a-z]+-[0-9]{2}$/.test(botId)||typeof body.enabled!=="boolean")throw Object.assign(new Error("BOT IDまたは稼働状態が正しくありません。"),{status:400});
   const result=await db.prepare("UPDATE market_bot_accounts SET enabled=?,version=version+1,updated_at=? WHERE bot_id=?").bind(body.enabled?1:0,now,botId).run();
   if(Number(result?.meta?.changes||0)===0)throw Object.assign(new Error("BOTが見つかりません。"),{status:404});
   await marketAdminAudit(db,auth.user.id,"market_bot_toggle",null,{botId,enabled:body.enabled});
  }else throw Object.assign(new Error("未対応のBOT管理操作です。"),{status:400});
  return marketJson(await readBotAdmin(db),200,origin);
 }catch(error){const status=Number(error?.status)||500;if(status>=500)console.error("[KURO MARKET BOT API]",String(error?.message||error).slice(0,180));return marketJson({error:error?.message||"BOT管理を処理できませんでした。"},status,origin);}
}
export async function handleKuroMarketScheduledBots(env){
 const db=env?.KURO_BACKEND_DB;if(!db)return{skipped:true,reason:"market_database_unavailable"};
 try{
  const setting=await db.prepare("SELECT enabled,max_trades_per_tick,cooldown_seconds FROM market_bot_settings WHERE id=1").first();
  if(!setting)return{skipped:true,reason:"market_bot_schema_not_ready"};
  if(Number(setting.enabled)!==1)return{skipped:true,reason:"market_bots_disabled"};
  const shared=await marketGetSharedRow(db);if(!shared)return{skipped:true,reason:"market_state_unavailable"};
  const state=marketNormalizeState(marketParseJson(shared.state_json,{}));
  if(state.halt)return{skipped:true,reason:"market_halted"};
  const companies=state.cos.filter(c=>Number(c.p)>0&&Number(c.o)>0&&Number(c.sh)>0);
  if(!companies.length)return{skipped:true,reason:"no_quoted_companies"};
  const nowMs=Date.now(),now=new Date(nowMs).toISOString();
  const cooldown=Math.max(120,Math.min(3600,Number(setting.cooldown_seconds)||180)),before=new Date(nowMs-cooldown*1000).toISOString();
  const rows=await marketGetAll(db.prepare("SELECT bot_id,name,strategy,cash,holdings_json,history_json,trade_count,version FROM market_bot_accounts WHERE enabled=1 AND (last_trade_at IS NULL OR last_trade_at<=?) ORDER BY CASE WHEN last_trade_at IS NULL THEN 0 ELSE 1 END,last_trade_at,bot_id LIMIT 30").bind(before));
  if(!rows.length)return{skipped:true,reason:"bot_cooldown"};
  const max=Math.max(1,Math.min(6,Number(setting.max_trades_per_tick)||3)),minute=Math.floor(nowMs/60000),intents=[],usedSymbols=new Set();
  for(const row of rows){
   if(intents.length>=max)break;
   const account={cash:Number(row.cash)||0,hold:marketParseJson(row.holdings_json,{}),hist:marketParseJson(row.history_json,[])};
   const suffix=Number(String(row.bot_id).match(/([0-9]{2})$/)?.[1]||0);
   const c=companies[Math.abs(minute+suffix+Number(row.trade_count||0))%companies.length];
   if(usedSymbols.has(c.s))continue;
   const side=chooseSide(row,c,state,account);
   if(!side)continue;
   const holding=account.hold[c.s]||{q:0,a:0};let q=0;
   if(side==="sell")q=Math.min(Math.floor(Number(holding.q)||0),Math.max(1,Math.min(5,Math.floor((Number(c.sh)||1)*0.0005))));
   else q=buyQuantity(c,Number(c.p),account.cash,Math.max(0,Number(holding.q)||0)*Number(c.p));
   if(!(q>0))continue;
   const price=Number(c.p),result=marketApplyStockTrade(account,state,side,c.s,q,price);if(result.error)continue;
   const trade=account.hist[0]||{};trade.actor="BOT";trade.botId=row.bot_id;trade.botName=row.name;account.hist[0]=trade;
   c.botVol=(Number(c.botVol)||0)+q;
   usedSymbols.add(c.s);
   intents.push({botId:row.bot_id,symbol:c.s,side,quantity:q,price,notional:price*q,fee:Number(trade.fee)||0,cash:account.cash,hold:account.hold,hist:account.hist.slice(0,100),version:Number(row.version)||1});
  }
  if(!intents.length)return{skipped:true,reason:"no_strategy_signal"};
  const ops=[db.prepare("UPDATE market_shared_state SET state_json=?,version=version+1,last_tick_ms=?,updated_at=?,updated_by=NULL WHERE id=1 AND version=?").bind(JSON.stringify(state),nowMs,now,Number(shared.version))];
  for(const x of intents){
   ops.push(db.prepare("UPDATE market_bot_accounts SET cash=?,holdings_json=?,history_json=?,trade_count=trade_count+1,last_trade_at=?,last_error='',version=version+1,updated_at=? WHERE bot_id=? AND version=?").bind(x.cash,JSON.stringify(x.hold),JSON.stringify(x.hist),now,now,x.botId,x.version));
   ops.push(db.prepare("INSERT INTO market_bot_trades(id,bot_id,symbol,side,quantity,price,notional,fee,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),x.botId,x.symbol,x.side,x.quantity,x.price,x.notional,x.fee,now));
  }
  await marketGuardedBatch(db,ops);
  await marketExecutePendingOrders(db,await marketGetSharedRow(db));
  return{executed:intents.length,executedAt:now,trades:intents.map(x=>({botId:x.botId,symbol:x.symbol,side:x.side,quantity:x.quantity,price:x.price}))};
 }catch(error){console.error("[KURO MARKET BOTS]",String(error?.message||error).slice(0,220));return{skipped:true,reason:"market_bot_tick_failed",error:String(error?.message||error).slice(0,160)};}
}
