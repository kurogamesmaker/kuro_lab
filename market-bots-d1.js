import {
  marketJson, marketParseJson, marketGetAll, marketRequireAdmin, marketGetSharedRow,
  marketExecutePendingOrders, marketApplyStockTrade, marketGetHeldStockShares,
  marketGuardedBatch, marketAdminAudit, marketNormalizeState
} from "./kuro-market-d1.js";

const ORIGINS = new Set([
  "https://kurolab.cc.cd",
  "https://www.kurolab.cc.cd",
  "https://admin.kurolab.cc.cd"
]);
const MAX_INVESTORS_PER_TICK = 250;
const LABELS = {
  momentum: "トレンド型",
  value: "バリュー型",
  contrarian: "逆張り型",
  news: "ニュース反応型",
  balanced: "バランス型"
};

function newsBias(state, symbol) {
  const articles = (Array.isArray(state.newsArticles) ? state.newsArticles : [])
    .filter(article => article && article.status === "published" &&
      Array.isArray(article.factIds) && article.factIds.includes("quote-" + symbol));
  const body = articles.map(article => [article.title, article.summary, article.body].join(" ")).join(" ");
  if (!body) return 0;
  const up = ["上昇", "増加", "好調", "改善", "上回", "強気", "成長", "最高益", "上方修正", "好材料"]
    .filter(word => body.includes(word)).length;
  const down = ["下落", "減少", "悪化", "下回", "弱気", "赤字", "下方修正", "不振", "懸念", "悪材料"]
    .filter(word => body.includes(word)).length;
  return up > down ? 1 : down > up ? -1 : 0;
}

export function chooseSide(bot, company, state, account) {
  const price = Number(company.p);
  const open = Number(company.o);
  if (!(price > 0) || !(open > 0)) return null;
  const holding = account.hold[company.s] || { q: 0, a: 0 };
  const quantity = Math.max(0, Number(holding.q) || 0);
  const average = Number(holding.a) || 0;
  const change = price / open - 1;
  const gain = average > 0 ? price / average - 1 : 0;
  const bias = newsBias(state, company.s);

  if (quantity > 0) {
    const target = bot.strategy === "contrarian" ? 0.012 :
      bot.strategy === "value" ? 0.02 :
      bot.strategy === "balanced" ? 0.01 : 0.025;
    const stop = bot.strategy === "news" ? -0.045 : -0.05;
    return gain >= target || gain <= stop || (bot.strategy === "news" && bias < 0) ? "sell" : null;
  }

  switch (bot.strategy) {
    case "momentum":
      return change >= -0.05 && change <= 0.18 ? "buy" : null;
    case "value":
      return change <= 0.16 ? "buy" : null;
    case "contrarian":
      return change <= 0.005 ? "buy" : null;
    case "news":
      return bias > 0 || change <= -0.01 || (bias === 0 && change <= 0.15) ? "buy" : null;
    default:
      return change <= 0.18 ? "buy" : null;
  }
}

export function buyQuantity(company, price, cash, positionValue) {
  const shares = Math.max(1, Number(company.sh) || 1);
  const lot = Math.max(1, Math.min(5, Math.floor(shares * 0.0005)));
  const cashCap = Math.max(0, Math.floor(Math.min(2500, Math.max(0, cash)) / (price * 1.001)));
  const positionCap = Math.max(0, Math.floor((2500 - positionValue) / (price * 1.001)));
  return Math.max(0, Math.min(lot, cashCap, positionCap));
}

function jsonPathForSymbol(symbol) {
  return '$."' + String(symbol).replace(/"/g, "") + '".q';
}

async function getBotHeldShares(db, symbol) {
  const path = jsonPathForSymbol(symbol);
  const row = await db.prepare(
    "SELECT COALESCE(SUM(CASE WHEN CAST(COALESCE(json_extract(holdings_json, ?),0) AS REAL)>0 " +
    "THEN CAST(json_extract(holdings_json, ?) AS REAL) ELSE 0 END),0) AS total " +
    "FROM market_bot_accounts WHERE json_valid(holdings_json)=1"
  ).bind(path, path).first();
  return Math.max(0, Number(row?.total) || 0);
}

async function readBotAdmin(db) {
  const setting = await db.prepare(
    "SELECT enabled,max_trades_per_tick,cooldown_seconds,updated_at FROM market_bot_settings WHERE id=1"
  ).first();
  if (!setting) {
    throw Object.assign(new Error("BOT設定テーブルが未適用です。デプロイ完了後に再読み込みしてください。"), { status: 503 });
  }

  const [totals, tradeTotals, strategyRows, trades, batches, runtime] = await Promise.all([
    db.prepare(
      "SELECT COUNT(*) AS bot_count, " +
      "COALESCE(SUM(CASE WHEN enabled=1 THEN 1 ELSE 0 END),0) AS enabled_count, " +
      "COALESCE(SUM(cash),0) AS total_cash, COALESCE(SUM(trade_count),0) AS profile_trade_count " +
      "FROM market_bot_accounts"
    ).first(),
    db.prepare(
      "SELECT COUNT(*) AS trade_count,COALESCE(SUM(quantity),0) AS volume," +
      "COALESCE(SUM(notional),0) AS notional FROM market_bot_trades"
    ).first(),
    marketGetAll(db.prepare(
      "SELECT strategy,COUNT(*) AS count," +
      "COALESCE(SUM(CASE WHEN enabled=1 THEN 1 ELSE 0 END),0) AS enabled_count " +
      "FROM market_bot_accounts GROUP BY strategy ORDER BY strategy"
    )),
    marketGetAll(db.prepare(
      "SELECT t.id,t.bot_id,COALESCE(b.name,'投資家BOT') AS bot_name,t.symbol,t.side," +
      "t.quantity,t.price,t.notional,t.fee,t.created_at " +
      "FROM market_bot_trades t LEFT JOIN market_bot_accounts b ON b.bot_id=t.bot_id " +
      "ORDER BY t.created_at DESC LIMIT 100"
    )),
    marketGetAll(db.prepare(
      "SELECT batch_id,scheduled_at_ms,evaluated_count,trade_count,volume,notional,created_at " +
      "FROM market_bot_batches ORDER BY scheduled_at_ms DESC LIMIT 12"
    )),
    db.prepare(
      "SELECT cursor_bot_id,last_run_at,last_batch_id,version FROM market_bot_runtime WHERE id=1"
    ).first()
  ]);

  return {
    ok: true,
    settings: {
      enabled: Number(setting.enabled) === 1,
      maxTradesPerTick: Number(setting.max_trades_per_tick) || 3,
      cooldownSeconds: Number(setting.cooldown_seconds) || 180,
      maxEvaluationsPerTick: MAX_INVESTORS_PER_TICK,
      updatedAt: setting.updated_at || null
    },
    summary: {
      botCount: Number(totals?.bot_count) || 0,
      enabledCount: Number(totals?.enabled_count) || 0,
      totalCash: Number(totals?.total_cash) || 0,
      tradeCount: Number(tradeTotals?.trade_count) || 0,
      volume: Number(tradeTotals?.volume) || 0,
      notional: Number(tradeTotals?.notional) || 0
    },
    strategyStats: strategyRows.map(row => ({
      strategy: row.strategy,
      label: LABELS[row.strategy] || "自動売買型",
      count: Number(row.count) || 0,
      enabledCount: Number(row.enabled_count) || 0
    })),
    runtime: {
      lastRunAt: runtime?.last_run_at || null,
      lastBatchId: runtime?.last_batch_id || null
    },
    batches,
    trades,
    // Investor profiles remain internal; the admin endpoint never downloads all 10,000 rows.
    bots: []
  };
}

export async function handleKuroMarketBotsRequest(request, env) {
  const origin = request.headers.get("Origin") || null;
  const db = env?.KURO_BACKEND_DB;

  if (request.method === "OPTIONS") {
    const headers = {
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, content-type, accept",
      "Access-Control-Max-Age": "600",
      "Vary": "Origin"
    };
    if (origin && ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
    return new Response(null, { status: 204, headers });
  }
  if (!db) return marketJson({ error: "市場データベースに接続できません。" }, 503, origin);
  if (request.method === "POST" && origin && !ORIGINS.has(origin)) {
    return marketJson({ error: "Origin not allowed" }, 403, origin);
  }

  try {
    if (request.method === "GET") {
      await marketRequireAdmin(request, env);
      return marketJson(await readBotAdmin(db), 200, origin);
    }
    if (request.method !== "POST") return marketJson({ error: "method_not_allowed" }, 405, origin);

    const auth = await marketRequireAdmin(request, env);
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 12000) {
      throw Object.assign(new Error("リクエストが大きすぎます。"), { status: 413 });
    }
    let body;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch (_) {
      throw Object.assign(new Error("JSONが正しくありません。"), { status: 400 });
    }

    const action = String(body.action || "");
    const now = new Date().toISOString();
    if (action === "settings") {
      const enabled = body.enabled === true ? 1 : 0;
      const max = Math.floor(Number(body.maxTradesPerTick));
      const cooldown = Math.floor(Number(body.cooldownSeconds));
      if (!(max >= 1 && max <= 6) || !(cooldown >= 120 && cooldown <= 3600)) {
        throw Object.assign(new Error("取引数またはBOT待機時間が範囲外です。"), { status: 400 });
      }
      await db.prepare(
        "UPDATE market_bot_settings SET enabled=?,max_trades_per_tick=?,cooldown_seconds=?,updated_at=?,updated_by=? WHERE id=1"
      ).bind(enabled, max, cooldown, now, auth.user.id).run();
      await marketAdminAudit(db, auth.user.id, "market_bots_settings", null, {
        enabled: Boolean(enabled),
        maxTradesPerTick: max,
        cooldownSeconds: cooldown
      });
    } else if (action === "bot") {
      throw Object.assign(new Error("BOTは統合管理方式のため、投資家ごとの個別設定はできません。"), { status: 400 });
    } else {
      throw Object.assign(new Error("未対応のBOT管理操作です。"), { status: 400 });
    }

    return marketJson(await readBotAdmin(db), 200, origin);
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (status >= 500) {
      console.error("[KURO MARKET BOT API]", String(error?.message || error).slice(0, 180));
    }
    return marketJson({ error: error?.message || "BOT管理を処理できませんでした。" }, status, origin);
  }
}

async function loadNextInvestorBatch(db, cursor, limit) {
  // Page over all enabled investors; cooldown skips still advance the cursor.
  const columns = "bot_id,name,strategy,cash,holdings_json,trade_count,last_trade_at,version";
  const afterRows = await marketGetAll(db.prepare(
    "SELECT " + columns + " FROM market_bot_accounts " +
    "WHERE enabled=1 AND bot_id>? ORDER BY bot_id LIMIT ?"
  ).bind(cursor || "", limit));

  if (afterRows.length >= limit || !cursor) return afterRows.slice(0, limit);

  const remaining = limit - afterRows.length;
  const beforeRows = await marketGetAll(db.prepare(
    "SELECT " + columns + " FROM market_bot_accounts " +
    "WHERE enabled=1 AND bot_id<=? ORDER BY bot_id LIMIT ?"
  ).bind(cursor, remaining));
  return afterRows.concat(beforeRows).slice(0, limit);
}

export async function handleKuroMarketScheduledBots(env, options = {}) {
  const db = env?.KURO_BACKEND_DB;
  if (!db) return { skipped: true, reason: "market_database_unavailable" };

  try {
    const setting = await db.prepare(
      "SELECT enabled,max_trades_per_tick,cooldown_seconds FROM market_bot_settings WHERE id=1"
    ).first();
    if (!setting) return { skipped: true, reason: "market_bot_schema_not_ready" };
    if (Number(setting.enabled) !== 1) return { skipped: true, reason: "market_bots_disabled" };

    const scheduledAt = Number(options?.scheduledTime) > 0 ? Number(options.scheduledTime) : Date.now();
    const batchId = "market-bots-" + Math.floor(scheduledAt / 60000);
    const priorBatch = await db.prepare(
      "SELECT batch_id FROM market_bot_batches WHERE batch_id=? LIMIT 1"
    ).bind(batchId).first();
    if (priorBatch) return { skipped: true, reason: "duplicate_batch", batchId };

    const shared = await marketGetSharedRow(db);
    if (!shared) return { skipped: true, reason: "market_state_unavailable" };
    const state = marketNormalizeState(marketParseJson(shared.state_json, {}));
    if (state.halt) return { skipped: true, reason: "market_halted" };

    const runtime = await db.prepare(
      "SELECT cursor_bot_id,last_run_at,last_batch_id,version FROM market_bot_runtime WHERE id=1"
    ).first();
    if (!runtime) return { skipped: true, reason: "market_bot_runtime_not_ready" };

    const companies = state.cos.filter(company =>
      Number(company.p) > 0 && Number(company.o) > 0 && Number(company.sh) > 0
    );
    if (!companies.length) return { skipped: true, reason: "no_quoted_companies" };

    const now = new Date(scheduledAt).toISOString();
    const cooldownSeconds = Math.max(120, Math.min(3600, Number(setting.cooldown_seconds) || 180));
    const cooldownCutoff = scheduledAt - cooldownSeconds * 1000;
    const candidates = await loadNextInvestorBatch(
      db,
      String(runtime.cursor_bot_id || ""),
      MAX_INVESTORS_PER_TICK
    );
    if (!candidates.length) return { skipped: true, reason: "no_eligible_investors" };

    const maxTrades = Math.max(1, Math.min(6, Number(setting.max_trades_per_tick) || 3));
    const minute = Math.floor(scheduledAt / 60000);
    const intents = [];
    const usedSymbols = new Set();
    const shareAvailabilityBySymbol = new Map();

    for (const row of candidates) {
      if (row.last_trade_at && Date.parse(row.last_trade_at) > cooldownCutoff) continue;
      const account = {
        cash: Number(row.cash) || 0,
        hold: marketParseJson(row.holdings_json, {}),
        hist: []
      };
      const suffix = Number(String(row.bot_id).match(/([0-9]+)$/)?.[1] || 0);
      const company = companies[Math.abs(minute + suffix + Number(row.trade_count || 0)) % companies.length];
      const side = chooseSide(row, company, state, account);
      if (!side || intents.length >= maxTrades || usedSymbols.has(company.s)) continue;

      const holding = account.hold[company.s] || { q: 0, a: 0 };
      const heldQuantity = Math.max(0, Number(holding.q) || 0);
      const price = Number(company.p);
      let quantity = 0;
      let availableShares = Infinity;

      if (side === "sell") {
        quantity = Math.min(
          Math.floor(heldQuantity),
          Math.max(1, Math.min(5, Math.floor((Number(company.sh) || 1) * 0.0005)))
        );
      } else {
        const positionValue = heldQuantity * price;
        quantity = buyQuantity(company, price, account.cash, positionValue);
        if (!shareAvailabilityBySymbol.has(company.s)) {
          const [humanHeld, investorHeld] = await Promise.all([
            marketGetHeldStockShares(db, company.s),
            getBotHeldShares(db, company.s)
          ]);
          shareAvailabilityBySymbol.set(
            company.s,
            Math.max(0, Math.floor(Number(company.sh) - humanHeld - investorHeld))
          );
        }
        availableShares = shareAvailabilityBySymbol.get(company.s);
        quantity = Math.min(quantity, availableShares);
      }

      if (!(quantity > 0)) continue;
      const result = marketApplyStockTrade(account, state, side, company.s, quantity, price, availableShares);
      if (result.error) continue;

      const trade = account.hist[0] || {};
      trade.actor = "BOT";
      trade.botId = row.bot_id;
      trade.botName = row.name;
      account.hist[0] = trade;
      usedSymbols.add(company.s);
      intents.push({
        botId: row.bot_id,
        name: row.name,
        symbol: company.s,
        side,
        quantity,
        price,
        notional: price * quantity,
        fee: Number(trade.fee) || 0,
        cash: account.cash,
        holdings: account.hold,
        version: Number(row.version) || 1
      });
    }

    const cursorBotId = String(candidates[candidates.length - 1].bot_id);
    const totalVolume = intents.reduce((sum, item) => sum + item.quantity, 0);
    const totalNotional = intents.reduce((sum, item) => sum + item.notional, 0);
    const operations = [
      db.prepare(
        "INSERT INTO market_bot_batches(batch_id,scheduled_at_ms,evaluated_count,trade_count,volume,notional,created_at) " +
        "VALUES(?,?,?,?,?,?,?)"
      ).bind(batchId, scheduledAt, candidates.length, intents.length, totalVolume, totalNotional, now),
      db.prepare(
        "UPDATE market_bot_runtime SET cursor_bot_id=?,last_run_at=?,last_batch_id=?,version=version+1,updated_at=? " +
        "WHERE id=1 AND version=?"
      ).bind(cursorBotId, now, batchId, now, Number(runtime.version) || 1)
    ];

    if (intents.length) {
      operations.push(db.prepare(
        "UPDATE market_shared_state SET state_json=?,version=version+1,last_tick_ms=?,updated_at=?,updated_by=NULL " +
        "WHERE id=1 AND version=?"
      ).bind(JSON.stringify(state), scheduledAt, now, Number(shared.version)));
    }

    for (const item of intents) {
      operations.push(db.prepare(
        "UPDATE market_bot_accounts SET cash=?,holdings_json=?,trade_count=trade_count+1,last_trade_at=?," +
        "last_error='',version=version+1,updated_at=? WHERE bot_id=? AND version=?"
      ).bind(
        item.cash, JSON.stringify(item.holdings), now, now, item.botId, item.version
      ));
      operations.push(db.prepare(
        "INSERT INTO market_bot_trades(id,bot_id,symbol,side,quantity,price,notional,fee,created_at) " +
        "VALUES(?,?,?,?,?,?,?,?,?)"
      ).bind(
        crypto.randomUUID(), item.botId, item.symbol, item.side, item.quantity,
        item.price, item.notional, item.fee, now
      ));
    }

    // The batch marker, cursor, shared quote update, investor balances and trade
    // ledger commit together. A retry cannot execute the same minute twice.
    await marketGuardedBatch(db, operations);

    let pendingOrders = null;
    if (intents.length) {
      try {
        pendingOrders = await marketExecutePendingOrders(db, await marketGetSharedRow(db));
      } catch (pendingError) {
        console.error("[KURO MARKET BOT] pending order pass failed", String(pendingError?.message || pendingError).slice(0, 160));
      }
    }

    return {
      batchId,
      evaluated: candidates.length,
      executed: intents.length,
      volume: totalVolume,
      notional: totalNotional,
      executedAt: now,
      cursorBotId,
      pendingOrdersProcessed: Boolean(pendingOrders)
    };
  } catch (error) {
    const message = String(error?.message || error).slice(0, 180);
    if (/market_bot_batches\.batch_id|market_tx_guard|UNIQUE constraint failed/i.test(message)) {
      return { skipped: true, reason: "duplicate_or_concurrent_batch", error: message };
    }
    console.error("[KURO MARKET BOTS]", message);
    return { skipped: true, reason: "market_bot_tick_failed", error: message };
  }
}
