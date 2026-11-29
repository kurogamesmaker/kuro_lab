import { parseKuroIpNetwork } from "./kuro-ip-utils.js";
const SUPABASE_URL = "https://cprvpphlfpmiegjiutjn.supabase.co";
const SUPABASE_KEY = "sb_publishable_BYPUfB0lrh26jV8_6ZQnpQ_wfAKOVyn";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_ORIGINS = new Set([
  "https://kurolab.cc.cd",
  "https://www.kurolab.cc.cd",
  "https://admin.kurolab.cc.cd"
]);
const TOOL_NAMES = new Set(["admin", "center", "shop-studio", "game-studio", "security-monitor"]);
const encoder = new TextEncoder();

function json(body, status = 200, origin = null) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "authorization, apikey, content-type, x-client-info";
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function decodeJwtPayload(token) {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(base64 + "=".repeat((4 - base64.length % 4) % 4)));
  } catch (_) {
    return null;
  }
}

async function authenticate(request) {
  const token = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || "";
  if (!token || token.length > 8192 || token.split(".").length !== 3) {
    return { error: json({ error: "ログイン状態を確認できません。再ログインしてください。" }, 401, request.headers.get("Origin")) };
  }
  let user;
  try {
    const response = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: { "apikey": SUPABASE_KEY, "Authorization": "Bearer " + token, "Accept": "application/json" },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return { error: json({ error: "ログイン状態を確認できません。再ログインしてください。" }, 401, request.headers.get("Origin")) };
    user = await response.json();
  } catch (_) {
    return { error: json({ error: "認証サービスに接続できません。" }, 503, request.headers.get("Origin")) };
  }
  if (!user || !UUID_RE.test(String(user.id || "")) || user.is_anonymous === true) {
    return { error: json({ error: "KUROアカウントでログインしてください。" }, 401, request.headers.get("Origin")) };
  }
  const claims = decodeJwtPayload(token) || {};
  if (String(claims.sub || "") !== user.id) {
    return { error: json({ error: "認証情報が一致しません。" }, 401, request.headers.get("Origin")) };
  }
  return { user, claims, token };
}

async function getToolRole(db, tool, userId, env) {
  if (["admin", "center", "security-monitor", "game-studio"].includes(tool)) {
    return await db.prepare("SELECT user_id, role FROM admin_users WHERE user_id = ? LIMIT 1").bind(userId).first();
  }
  if (tool === "shop-studio") {
    const storeDb = env?.KURO_STORE_DB;
    if (!storeDb) return null;
    return await storeDb.prepare("SELECT user_id, role FROM kuro_store_studio_members WHERE user_id = ? AND is_active = 1 LIMIT 1").bind(userId).first();
  }
  return null;
}

export async function handleKuroD1AdminCheck(request, env) {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: json({}, 204, origin).headers });
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, origin);
  const auth = await authenticate(request);
  if (auth.error) return auth.error;
  const db = env?.KURO_ADMIN_DB;
  if (!db) return json({ error: "Cloudflare D1に接続できません。" }, 503, origin);
  try {
    const admin = await db.prepare("SELECT user_id, role FROM admin_users WHERE user_id = ? LIMIT 1").bind(auth.user.id).first();
    return json({ admin: admin || null, isAdmin: Boolean(admin), userId: auth.user.id, source: "cloudflare-d1" }, 200, origin);
  } catch (error) {
    console.error("KURO D1 admin check failed", error?.message || error);
    return json({ error: "管理者権限を確認できませんでした。" }, 503, origin);
  }
}


export async function handleKuroD1AdminActivity(request, env) {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: json({}, 204, origin).headers });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);

  const auth = await authenticate(request);
  if (auth.error) return auth.error;
  const db = env?.KURO_ADMIN_DB;
  if (!db) return json({ error: "Cloudflare D1に接続できません。" }, 503, origin);

  try {
    const permission = await getToolRole(db, "admin", auth.user.id, env);
    if (!permission) return json({ error: "Administrator access required" }, 403, origin);

    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 32768) return json({ error: "Request too large" }, 413, origin);
    let body;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch (_) {
      return json({ error: "Invalid JSON body" }, 400, origin);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid JSON body" }, 400, origin);

    const action = typeof body.action === "string" ? body.action : "";
    if (action === "ip-ban-list") {
      const result = await db.prepare("SELECT id,network,scope,reason,starts_at,expires_at,created_at,created_by,revoked_at,revoked_by FROM kuro_ip_bans ORDER BY created_at DESC LIMIT ?")
        .bind(500).all();
      return json({ bans: result?.results || [], source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "ip-ban-logs") {
      const limit = Math.max(1, Math.min(200, Number(body.limit) || 100));
      const result = await db.prepare("SELECT id,ban_id,network,scope,reason,action,actor_user_id,created_at FROM kuro_ip_ban_logs ORDER BY created_at DESC LIMIT ?")
        .bind(limit).all();
      return json({ logs: result?.results || [], source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "ip-ban-create") {
      const network = typeof body.network === "string" ? body.network.trim() : "";
      const parsedNetwork = parseKuroIpNetwork(network);
      const scope = body.scope === "all" || body.scope === "write" ? body.scope : "";
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      const startsAtDate = body.starts_at ? new Date(String(body.starts_at)) : null;
      const expiresAtDate = body.expires_at ? new Date(String(body.expires_at)) : null;
      if (!parsedNetwork) return json({ error: "IPアドレスまたはCIDRが正しくありません。ネットワークアドレスを指定してください。" }, 400, origin);
      if (parsedNetwork.prefix < (parsedNetwork.family === 4 ? 8 : 32)) {
        return json({ error: "IP範囲が広すぎます。IPv4は/8以上、IPv6は/32以上にしてください。" }, 400, origin);
      }
      if (!scope) return json({ error: "制限範囲が正しくありません。" }, 400, origin);
      if (!reason || reason.length > 500) return json({ error: "理由は1〜500文字で入力してください。" }, 400, origin);
      if (!startsAtDate || !Number.isFinite(startsAtDate.getTime()) ||
          (body.expires_at && (!expiresAtDate || !Number.isFinite(expiresAtDate.getTime()))) ||
          (expiresAtDate && expiresAtDate <= startsAtDate)) {
        return json({ error: "開始日時と解除予定日時を確認してください。" }, 400, origin);
      }
      const id = crypto.randomUUID();
      const startsAt = startsAtDate.toISOString();
      const expiresAt = expiresAtDate ? expiresAtDate.toISOString() : null;
      const createdAt = new Date().toISOString();
      const auditId = crypto.randomUUID();
      const row = {
        id, network, scope, reason, starts_at: startsAt, expires_at: expiresAt,
        created_at: createdAt, created_by: auth.user.id, revoked_at: null, revoked_by: null
      };
      const metadata = JSON.stringify({ ban_id: id, network, scope, reason, starts_at: startsAt, expires_at: expiresAt });
      await db.batch([
        db.prepare("INSERT INTO kuro_ip_bans (id,network,scope,reason,starts_at,expires_at,created_by,created_at,revoked_at,revoked_by) VALUES (?,?,?,?,?,?,?,?,NULL,NULL)")
          .bind(id, network, scope, reason, startsAt, expiresAt, auth.user.id, createdAt),
        db.prepare("INSERT INTO kuro_ip_ban_logs (ban_id,network,scope,reason,action,actor_user_id,created_at) VALUES (?,?,?,?,?,?,?)")
          .bind(id, network, scope, reason, "created", auth.user.id, createdAt),
        db.prepare("INSERT INTO admin_audit_logs (id,actor_user_id,action,target_user_id,metadata,created_at) VALUES (?,?,?,?,?,?)")
          .bind(auditId, auth.user.id, "moderation.ip_ban.create", null, metadata, createdAt)
      ]);
      return json({ ok: true, ban: row, source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "ip-ban-revoke") {
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!UUID_RE.test(id)) return json({ error: "IP BAN IDが正しくありません。" }, 400, origin);
      const existing = await db.prepare("SELECT id,network,scope,reason,starts_at,expires_at,created_at,created_by,revoked_at,revoked_by FROM kuro_ip_bans WHERE id = ? LIMIT 1")
        .bind(id).first();
      if (!existing) return json({ error: "IP BANが見つかりません。" }, 404, origin);
      if (existing.revoked_at) return json({ ok: true, revoked: false, alreadyRevoked: true, source: "cloudflare-d1" }, 200, origin);
      const revokedAt = new Date().toISOString();
      const auditId = crypto.randomUUID();
      const metadata = JSON.stringify({ ban_id: id, network: existing.network, scope: existing.scope });
      await db.batch([
        db.prepare("UPDATE kuro_ip_bans SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL")
          .bind(revokedAt, auth.user.id, id),
        db.prepare("INSERT INTO kuro_ip_ban_logs (ban_id,network,scope,reason,action,actor_user_id,created_at) VALUES (?,?,?,?,?,?,?)")
          .bind(id, existing.network, existing.scope, existing.reason, "revoked", auth.user.id, revokedAt),
        db.prepare("INSERT INTO admin_audit_logs (id,actor_user_id,action,target_user_id,metadata,created_at) VALUES (?,?,?,?,?,?)")
          .bind(auditId, auth.user.id, "moderation.ip_ban.revoke", null, metadata, revokedAt)
      ]);
      return json({ ok: true, revoked: true, id, source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "audit") {
      const auditAction = typeof body.auditAction === "string" ? body.auditAction.trim().slice(0, 120) : "";
      const targetUserId = body.targetUserId == null || body.targetUserId === ""
        ? null : (typeof body.targetUserId === "string" ? body.targetUserId.trim() : "");
      if (!auditAction) return json({ error: "監査アクションが指定されていません。" }, 400, origin);
      if (targetUserId !== null && !UUID_RE.test(targetUserId)) {
        return json({ error: "対象ユーザーIDが正しくありません。" }, 400, origin);
      }
      const metadata = body.metadata == null ? {} : body.metadata;
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
        return json({ error: "監査メタデータが正しくありません。" }, 400, origin);
      }
      const encodedMetadata = JSON.stringify(metadata);
      if (new TextEncoder().encode(encodedMetadata).byteLength > 12000) {
        return json({ error: "監査メタデータが大きすぎます。" }, 413, origin);
      }
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      await db.prepare("INSERT INTO admin_audit_logs (id,actor_user_id,action,target_user_id,metadata,created_at) VALUES (?,?,?,?,?,?)")
        .bind(id, auth.user.id, auditAction, targetUserId, encodedMetadata, createdAt).run();
      return json({ ok: true, id, source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "audit-list") {
      const limit = Math.max(1, Math.min(300, Number(body.limit) || 100));
      const result = await db.prepare("SELECT id,actor_user_id,action,target_user_id,metadata,created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?")
        .bind(limit).all();
      const logs = (result?.results || []).map(row => ({
        ...row,
        metadata: (() => {
          try { return JSON.parse(row.metadata || "{}"); }
          catch (_) { return {}; }
        })()
      }));
      return json({ logs, source: "cloudflare-d1" }, 200, origin);
    }
    if (action === "usage-events") {
      const since = typeof body.since === "string" && Number.isFinite(Date.parse(body.since))
        ? new Date(body.since).toISOString() : new Date(Date.now() - 30 * 86400000).toISOString();
      const limit = Math.max(1, Math.min(100000, Number(body.limit) || 1000));
      const offset = Math.max(0, Math.min(100000, Number(body.offset) || 0));
      const result = await db.prepare("SELECT user_id,visitor_id,session_id,event_name,created_at,widget_key,service_key,status_code,error_code,page_key FROM usage_events WHERE created_at >= ? ORDER BY created_at DESC LIMIT ? OFFSET ?")
        .bind(since, limit + 1, offset).all();
      const fetched = result?.results || [];
      const hasMore = fetched.length > limit;
      return json({ events: hasMore ? fetched.slice(0, limit) : fetched, hasMore, source: "cloudflare-d1", limit, offset }, 200, origin);
    }

    if (action === "usage-first-page") {
      const result = await db.prepare("SELECT created_at FROM usage_events WHERE event_name = 'page_view' ORDER BY created_at ASC LIMIT 1").first();
      return json({ firstEvent: result || null, source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "feature-flags-list") {
      const result = await db.prepare("SELECT key,label,description,enabled,rollout_percentage,allowed_user_ids,created_at,updated_at,updated_by FROM feature_flags ORDER BY key ASC LIMIT 500").bind().all();
      const flags = (result?.results || []).map(row => ({
        ...row,
        enabled: Number(row.enabled) === 1,
        allowed_user_ids: (() => { try { return JSON.parse(row.allowed_user_ids || "[]"); } catch (_) { return []; } })()
      }));
      return json({ flags, source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "feature-flag-save") {
      const key = typeof body.key === "string" ? body.key.trim().toLowerCase() : "";
      const label = typeof body.label === "string" ? body.label.trim() : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const percentage = Number(body.rollout_percentage ?? 100);
      if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(key)) return json({ error: "Invalid flag key" }, 400, origin);
      if (!label || label.length > 80) return json({ error: "Label must be 1-80 characters" }, 400, origin);
      if (description.length > 500) return json({ error: "Description is too long" }, 400, origin);
      if (!Number.isInteger(percentage) || percentage < 0 || percentage > 100) return json({ error: "Rollout must be 0-100" }, 400, origin);
      const now = new Date().toISOString();
      const existing = await db.prepare("SELECT created_at,allowed_user_ids FROM feature_flags WHERE key = ? LIMIT 1").bind(key).first();
      const allowedUserIds = Array.isArray(body.allowed_user_ids)
        ? JSON.stringify(body.allowed_user_ids.filter(id => UUID_RE.test(String(id))).slice(0, 500))
        : (existing?.allowed_user_ids || "[]");
      await db.prepare("INSERT INTO feature_flags (key,label,description,enabled,rollout_percentage,allowed_user_ids,created_at,updated_at,updated_by) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET label=excluded.label,description=excluded.description,enabled=excluded.enabled,rollout_percentage=excluded.rollout_percentage,allowed_user_ids=excluded.allowed_user_ids,updated_at=excluded.updated_at,updated_by=excluded.updated_by")
        .bind(key,label,description,body.enabled === true ? 1 : 0,percentage,allowedUserIds,existing?.created_at || now,now,auth.user.id).run();
      const saved = await db.prepare("SELECT key,label,description,enabled,rollout_percentage,allowed_user_ids,created_at,updated_at,updated_by FROM feature_flags WHERE key = ? LIMIT 1").bind(key).first();
      return json({ flag: saved ? { ...saved, enabled: Number(saved.enabled) === 1, allowed_user_ids: (() => { try { return JSON.parse(saved.allowed_user_ids || "[]"); } catch (_) { return []; } })() } : null, source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "feature-flag-delete") {
      const key = typeof body.key === "string" ? body.key.trim().toLowerCase() : "";
      if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(key)) return json({ error: "Invalid flag key" }, 400, origin);
      const existing = await db.prepare("SELECT key,label FROM feature_flags WHERE key = ? LIMIT 1").bind(key).first();
      if (!existing) return json({ error: "Feature flag not found" }, 404, origin);
      await db.prepare("DELETE FROM feature_flags WHERE key = ?").bind(key).run();
      return json({ flag: existing, source: "cloudflare-d1" }, 200, origin);
    }
    if (action === "admin-list-reports") {
      const status = typeof body.status === "string" ? body.status : "open";
      const limit = Math.max(1, Math.min(300, Number(body.limit) || 250));
      const statusFilter = status === "all" ? "" : " WHERE status = ?";
      const reportQuery = db.prepare("SELECT id,reporter_id,target_user_id,target_username,reason,details,status,admin_note,reviewed_by,reviewed_at,created_at FROM sns_user_reports" + statusFilter + " ORDER BY created_at DESC LIMIT ?");
      const reportResult = status === "all" ? await reportQuery.bind(limit).all() : await reportQuery.bind(status, limit).all();
      const reports = reportResult?.results || [];
      const profileIds = [...new Set(reports.flatMap(row => [row.reporter_id,row.target_user_id]).filter(Boolean))];
      const profiles = new Map();
      if (profileIds.length) {
        const placeholders = profileIds.map(() => "?").join(",");
        const profileResult = await db.prepare("SELECT id,username,display_name FROM profiles WHERE id IN (" + placeholders + ")").bind(...profileIds).all();
        for (const row of profileResult?.results || []) profiles.set(row.id,row);
      }
      return json({ reports: reports.map(row => ({ ...row, reporter: row.reporter_id ? profiles.get(row.reporter_id) || null : null, target: row.target_user_id ? profiles.get(row.target_user_id) || null : null })), source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "admin-list-messages") {
      const limit = Math.max(1, Math.min(300, Number(body.limit) || 100));
      const scope = typeof body.serviceScope === "string" ? body.serviceScope : "";
      let sql = "SELECT id,title,body,href,audience,recipient_id,published,created_at,service_scope,portal_announcement_id FROM admin_messages";
      let values = [];
      if (scope === "sns") { sql += " WHERE service_scope IN (?,?)"; values = ["sns","both"]; }
      else if (scope === "lab") { sql += " WHERE service_scope IN (?,?)"; values = ["lab","both"]; }
      else if (scope === "both") { sql += " WHERE service_scope = ?"; values = ["both"]; }
      sql += " ORDER BY created_at DESC LIMIT ?";
      values.push(limit);
      const messageResult = await db.prepare(sql).bind(...values).all();
      const messages = messageResult?.results || [];
      const messageIds = messages.map(row => row.id);
      const recipientIds = [...new Set(messages.map(row => row.recipient_id).filter(Boolean))];
      const readCounts = new Map();
      if (messageIds.length) {
        const placeholders = messageIds.map(() => "?").join(",");
        const readResult = await db.prepare("SELECT message_id,COUNT(*) AS read_count FROM admin_message_reads WHERE message_id IN (" + placeholders + ") GROUP BY message_id").bind(...messageIds).all();
        for (const row of readResult?.results || []) readCounts.set(row.message_id,Number(row.read_count) || 0);
      }
      const profiles = new Map();
      if (recipientIds.length) {
        const placeholders = recipientIds.map(() => "?").join(",");
        const profileResult = await db.prepare("SELECT id,username,display_name FROM profiles WHERE id IN (" + placeholders + ")").bind(...recipientIds).all();
        for (const row of profileResult?.results || []) profiles.set(row.id,row);
      }
      return json({ messages: messages.map(row => ({ ...row, published: Number(row.published) === 1, read_count: readCounts.get(row.id) || 0, recipient: row.recipient_id ? profiles.get(row.recipient_id) || null : null })), source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "admin-list-appeals") {
      const result = await db.prepare("SELECT id,user_id,suspension_id,subject,status,created_at,updated_at FROM account_suspension_appeals ORDER BY updated_at DESC LIMIT ?").bind(250).all();
      const appeals = result?.results || [];
      if (!appeals.length) return json({ appeals: [], source: "cloudflare-d1" }, 200, origin);
      const appealIds = appeals.map(row => row.id);
      const userIds = [...new Set(appeals.map(row => row.user_id).filter(Boolean))];
      const suspensionIds = [...new Set(appeals.map(row => row.suspension_id).filter(Boolean))];
      const [profileResult,suspensionResult,messageResult] = await Promise.all([
        userIds.length ? db.prepare("SELECT id,username,display_name FROM profiles WHERE id IN (" + userIds.map(() => "?").join(",") + ")").bind(...userIds).all() : Promise.resolve({results:[]}),
        suspensionIds.length ? db.prepare("SELECT id,starts_at,ends_at,reason,revoked_at FROM account_suspensions WHERE id IN (" + suspensionIds.map(() => "?").join(",") + ")").bind(...suspensionIds).all() : Promise.resolve({results:[]}),
        db.prepare("SELECT id,appeal_id,sender_id,sender_role,message,created_at FROM account_suspension_appeal_messages WHERE appeal_id IN (" + appealIds.map(() => "?").join(",") + ") ORDER BY created_at ASC").bind(...appealIds).all()
      ]);
      const profiles = new Map((profileResult?.results || []).map(row => [row.id,row]));
      const suspensions = new Map((suspensionResult?.results || []).map(row => [row.id,row]));
      const messages = new Map();
      for (const row of messageResult?.results || []) { if (!messages.has(row.appeal_id)) messages.set(row.appeal_id,[]); messages.get(row.appeal_id).push(row); }
      return json({ appeals: appeals.map(row => ({ ...row, profile: profiles.get(row.user_id) || null, suspension: suspensions.get(row.suspension_id) || null, messages: messages.get(row.id) || [] })), source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "user-suspensions") {
      if (!Array.isArray(body.userIds) || body.userIds.length > 500) return json({ error: "ユーザー一覧の指定が正しくありません。" }, 400, origin);
      const userIds = [...new Set(body.userIds.map(value => typeof value === "string" ? value.trim() : ""))];
      if (userIds.some(id => !UUID_RE.test(id))) return json({ error: "ユーザーIDが正しくありません。" }, 400, origin);
      if (!userIds.length) return json({ suspensions: [], source: "cloudflare-d1" }, 200, origin);
      const result = await db.prepare("SELECT id,user_id,starts_at,ends_at,reason FROM account_suspensions WHERE user_id IN (" + userIds.map(() => "?").join(",") + ") AND revoked_at IS NULL AND ends_at > ? ORDER BY starts_at DESC").bind(...userIds,new Date().toISOString()).all();
      return json({ suspensions: result?.results || [], source: "cloudflare-d1" }, 200, origin);
    }
    if (action === "users") {
      if (!Array.isArray(body.userIds) || body.userIds.length > 500) {
        return json({ error: "ユーザー一覧の指定が正しくありません。" }, 400, origin);
      }
      const userIds = [...new Set(body.userIds.map(value => typeof value === "string" ? value.trim() : ""))];
      if (userIds.some(id => !UUID_RE.test(id))) return json({ error: "ユーザーIDが正しくありません。" }, 400, origin);
      if (!userIds.length) return json({ activities: [], source: "cloudflare-d1" }, 200, origin);
      const placeholders = userIds.map(() => "?").join(",");
      const result = await db.prepare(`
        SELECT user_id,last_activity_at,last_page_key,activity_source
        FROM user_last_activity
        WHERE user_id IN (${placeholders})
      `).bind(...userIds).all();
      return json({ activities: result?.results || [], source: "cloudflare-d1" }, 200, origin);
    }

    if (action === "user-errors") {
      const userId = typeof body.userId === "string" ? body.userId.trim() : "";
      if (!UUID_RE.test(userId)) return json({ error: "Invalid user ID" }, 400, origin);
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const result = await db.prepare(`
        SELECT created_at,event_name,page_key,widget_key,service_key,status_code,error_code
        FROM usage_events
        WHERE user_id = ?
          AND event_name IN ('api_error','client_error')
          AND created_at >= ?
        ORDER BY created_at DESC
        LIMIT 100
      `).bind(userId, since).all();
      return json({ logs: result?.results || [], source: "cloudflare-d1" }, 200, origin);
    }

    return json({ error: "Unsupported activity action" }, 400, origin);
  } catch (error) {
    console.error("KURO D1 admin activity failed", error?.message || error);
    return json({ error: "ユーザー活動データを取得できませんでした。" }, 503, origin);
  }
}

async function hmacDigest(secret, value) {
  if (!value) return null;
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signed = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  const hex = Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, "0")).join("");
  // v2 marks the digest key family so legacy Supabase-keyed hashes are not
  // falsely interpreted as a changed device during the one-time cutover.
  return "v2:" + hex;
}

async function recordEvent(db, values) {
  await db.prepare(`
    INSERT INTO kuro_security_events(
      id,user_id,tool,decision,risk_score,reasons,ip_digest,device_digest,created_at,session_digest,session_id
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?)
  `).bind(
    crypto.randomUUID(), values.userId, values.tool, values.decision, values.riskScore,
    JSON.stringify(values.reasons), values.ipDigest, values.deviceDigest,
    new Date().toISOString(), values.sessionDigest, values.sessionId
  ).run();
}

async function recentEvents(db, userId, tool) {
  const result = await db.prepare(`
    SELECT decision,risk_score,ip_digest,device_digest,session_digest,created_at
    FROM kuro_security_events
    WHERE user_id = ? AND tool = ?
      AND decision IN ('allow','review','reauth')
      AND created_at >= ?
    ORDER BY created_at DESC
    LIMIT 40
  `).bind(userId, tool, new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()).all();
  return (result?.results || []).filter(row =>
    String(row.ip_digest || "").startsWith("v2:") ||
    String(row.device_digest || "").startsWith("v2:") ||
    String(row.session_digest || "").startsWith("v2:")
  );
}

async function decideAccess(db, env, request, user, claims, tool) {
  const origin = request.headers.get("Origin");
  if (claims.is_anonymous === true || user.is_anonymous === true) {
    await recordEvent(db, {
      userId:user.id,tool,decision:"deny",riskScore:100,
      reasons:["匿名セッションは管理ツールにアクセスできません。"],
      ipDigest:null,deviceDigest:null,sessionDigest:null,sessionId:null
    });
    return json({allowed:false,decision:"deny",risk_score:100,message:"KUROアカウントでログインしてください。"},200,origin);
  }

  const permission = await getToolRole(db, tool, user.id, env);
  if (!permission) {
    await recordEvent(db, {
      userId:user.id,tool,decision:"deny",riskScore:100,
      reasons:["必要な管理権限または専用メンバー権限がありません。"],
      ipDigest:null,deviceDigest:null,sessionDigest:null,sessionId:null
    });
    return json({
      allowed:false,decision:"deny",risk_score:100,
      message:tool==="shop-studio"?"Shop Studioの利用権限がありません。":"このアカウントには管理者権限がありません。"
    },200,origin);
  }

  const secret = String(env?.IP_BAN_EDGE_KEY || "");
  if (secret.length < 32) {
    return json({allowed:false,decision:"error",message:"セキュリティ検証の鍵を確認できません。"},503,origin);
  }
  const rawIp = request.headers.get("cf-connecting-ip") || request.headers.get("x-real-ip") || "";
  const userAgent = (request.headers.get("user-agent") || "").slice(0,500);
  const deviceMaterial = [
    userAgent,
    request.headers.get("sec-ch-ua-platform") || "",
    request.headers.get("accept-language") || ""
  ].join("|");
  const ipDigest = await hmacDigest(secret,rawIp);
  const deviceDigest = await hmacDigest(secret,deviceMaterial);
  const sessionId = typeof claims.session_id === "string" ? claims.session_id : "";
  const sessionDigest = await hmacDigest(secret,sessionId);
  const previous = await recentEvents(db,user.id,tool);
  const sameSession = sessionDigest ? previous.find(row => row.session_digest === sessionDigest) : null;

  if (sameSession && sameSession.ip_digest === ipDigest && sameSession.device_digest === deviceDigest) {
    const age = Date.now() - new Date(String(sameSession.created_at)).getTime();
    if (age >= 0 && age < 10 * 60 * 1000 && ["allow","review"].includes(String(sameSession.decision))) {
      const review = sameSession.decision === "review";
      return json({
        allowed:true,decision:review?"review":"allow",risk_score:Number(sameSession.risk_score||0),
        message:review?"接続環境に変化があります。アクセスは許可されています。":"セキュリティ検証済みです。"
      },200,origin);
    }
  }

  const reasons = [];
  let riskScore = 0;
  const changedIp = previous.length > 0 && Boolean(ipDigest) && !previous.some(row => row.ip_digest === ipDigest);
  const changedDevice = previous.length > 0 && Boolean(deviceDigest) && !previous.some(row => row.device_digest === deviceDigest);
  if (changedIp) { riskScore += 25; reasons.push("以前と異なる接続元を検知しました。"); }
  if (changedDevice) { riskScore += 20; reasons.push("以前と異なる端末環境を検知しました。"); }
  if (!userAgent) { riskScore += 10; reasons.push("ブラウザー情報を取得できませんでした。"); }

  const automatedClient = /(curl\/|python-requests|wget\/|httpie\/|postmanruntime)/i.test(userAgent);
  if (automatedClient) { riskScore += 55; reasons.push("一般的なブラウザーではない接続形式を検知しました。"); }
  const authTime = Number(claims.auth_time || claims.iat || 0);
  const authAgeSeconds = authTime > 0 ? Math.max(0,Math.floor(Date.now()/1000)-authTime) : 0;
  if (authAgeSeconds > 12*60*60) { riskScore += 35; reasons.push("最後の本人認証から12時間以上経過しています。"); }
  riskScore = Math.min(100,riskScore);

  let decision="allow",allowed=true,message="セキュリティ検証に合格しました。";
  if (automatedClient && riskScore >= 55) {
    decision="block";allowed=false;message="安全性を確認できない接続形式のため、管理ツールへのアクセスを停止しました。";
  } else if (changedIp || changedDevice || authAgeSeconds > 12*60*60) {
    decision="reauth";allowed=false;message="セキュリティ確認のため、いったんログアウトして再ログインしてください。";
  } else if (riskScore >= 20) {
    decision="review";message="接続環境の変化を検知しました。追加記録を行ったうえでアクセスを許可しました。";
  }
  if (!reasons.length) reasons.push("認証情報・管理権限・通常の接続状態を確認しました。");
  await recordEvent(db,{
    userId:user.id,tool,decision,riskScore,reasons,ipDigest,deviceDigest,sessionDigest,
    sessionId:sessionId && UUID_RE.test(sessionId) ? sessionId : null
  });
  return json({allowed,decision,risk_score:riskScore,message},200,origin);
}

export async function handleKuroD1SecurityGate(request, env) {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") return new Response(null,{status:204,headers:json({},204,origin).headers});
  if (request.method !== "POST") return json({error:"Method not allowed"},405,origin);
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return json({error:"Origin not allowed"},403,origin);
  const auth = await authenticate(request);
  if (auth.error) return auth.error;
  const db = env?.KURO_ADMIN_DB;
  if (!db) return json({allowed:false,decision:"error",message:"Cloudflare D1に接続できません。"},503,origin);

  let body;
  try {
    const raw=await request.text();
    if (new TextEncoder().encode(raw).byteLength>4096) return json({error:"Request too large"},413,origin);
    body=raw?JSON.parse(raw):{};
  } catch (_) {
    return json({error:"Invalid JSON body"},400,origin);
  }
  if (!body || typeof body!=="object" || Array.isArray(body)) return json({error:"Invalid JSON body"},400,origin);
  const action=typeof body.action==="string"?body.action:"check";
  const tool=typeof body.tool==="string"?body.tool:"";
  if (!TOOL_NAMES.has(tool)) return json({error:"保護対象の指定が正しくありません。"},400,origin);

  try {
    if (action==="events") {
      if (tool!=="security-monitor") return json({error:"この操作は許可されていません。"},403,origin);
      const permission=await getToolRole(db,tool,auth.user.id,env);
      if (!permission) return json({error:"このアカウントには管理者権限がありません。"},403,origin);
      const result=await db.prepare("SELECT id,user_id,tool,decision,risk_score,reasons,created_at FROM kuro_security_events ORDER BY created_at DESC LIMIT 100").all();
      const events=(result?.results||[]).map(row=>({...row,reasons:(()=>{try{return JSON.parse(row.reasons||"[]")}catch(_){return []}})()}));
      return json({allowed:true,events,source:"cloudflare-d1"},200,origin);
    }
    if (action!=="check") return json({error:"操作が正しくありません。"},400,origin);
    return await decideAccess(db,env,request,auth.user,auth.claims,tool);
  } catch (error) {
    console.error("KURO D1 Security Gate failed",error?.message||error);
    return json({allowed:false,decision:"error",message:"セキュリティ検証を完了できませんでした。安全のためアクセスを停止しました。"},503,origin);
  }
}
