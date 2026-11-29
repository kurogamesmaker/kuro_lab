import test from "node:test";
import assert from "node:assert/strict";
import { handleKuroD1AdminActivity, handleKuroD1AdminCheck, handleKuroD1SecurityGate } from "../kuro-security-d1.js";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SESSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ORIGIN = "https://kurolab.cc.cd";

function tokenFor(userId = USER_ID) {
  const encode = value => btoa(JSON.stringify(value)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return encode({ alg: "HS256", typ: "JWT" }) + "." + encode({
    sub: userId,
    session_id: SESSION_ID,
    iat: Math.floor(Date.now() / 1000),
    auth_time: Math.floor(Date.now() / 1000)
  }) + ".test-signature";
}

function fakeDb({ admin = true, activityRows = [], errorRows = [], auditRows = [], first = null, queryAll = null, writes = [] } = {}) {
  return {
    prepare(sql) {
      const makeStatement = values => ({
        first: async () => {
          const custom = first ? await first(sql, values) : null;
          if (custom !== null && custom !== undefined) return custom;
          return /FROM admin_users/i.test(sql)
            ? (admin ? { user_id: USER_ID, role: "admin" } : null)
            : null;
        },
        all: async () => {
          if (typeof queryAll === "function") {
            const result = await queryAll(sql, values);
            if (result && Array.isArray(result.results)) return result;
            return { results: Array.isArray(result) ? result : [] };
          }
          if (/FROM user_last_activity/i.test(sql)) return { results: activityRows };
          if (/FROM usage_events/i.test(sql)) return { results: errorRows };
          if (/FROM admin_audit_logs/i.test(sql)) return { results: auditRows };
          if (/FROM kuro_security_events/i.test(sql)) return { results: [] };
          return { results: [] };
        },
        run: async () => {
          writes.push({ sql, values });
          return { meta: { changes: 1 } };
        }
      });
      return {
        ...makeStatement([]),
        bind(...values) {
          return makeStatement(values);
        }
      };
    }
  };
}

async function withAuthFetch(run) {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    if (String(input).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: USER_ID, is_anonymous: false }), { status: 200 });
    }
    throw new Error("Unexpected fetch target: " + String(input));
  };
  try {
    return await run(requests);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function request(path, action, body = {}) {
  return new Request("https://kurolab.cc.cd" + path, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + tokenFor(),
      "Origin": ORIGIN,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ action, ...body })
  });
}

test("D1 admin activity endpoint returns only requested user activity", async () => {
  await withAuthFetch(async () => {
    const activityRows = [{ user_id: USER_ID, last_activity_at: "2026-11-29T07:00:00.000Z", last_page_key: "games", activity_source: "games" }];
    let captured = null;
    const db = fakeDb({ activityRows });
    const originalPrepare = db.prepare.bind(db);
    db.prepare = sql => {
      const statement = originalPrepare(sql);
      return {
        bind(...values) {
          captured = { sql, values };
          return statement.bind(...values);
        }
      };
    };
    const response = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "users", {
      userIds: [USER_ID, OTHER_ID, USER_ID]
    }), { KURO_ADMIN_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.source, "cloudflare-d1");
    assert.deepEqual(result.activities, activityRows);
    assert.match(captured.sql, /FROM user_last_activity/);
    assert.deepEqual(captured.values, [USER_ID, OTHER_ID]);
  });
});

test("D1 admin activity endpoint rejects non-admin callers", async () => {
  await withAuthFetch(async () => {
    const response = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "users", {
      userIds: [USER_ID]
    }), { KURO_ADMIN_DB: fakeDb({ admin: false }) });
    assert.equal(response.status, 403);
  });
});

test("D1 admin activity endpoint validates user IDs and does not run arbitrary actions", async () => {
  await withAuthFetch(async () => {
    const invalid = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "users", {
      userIds: ["not-a-uuid"]
    }), { KURO_ADMIN_DB: fakeDb() });
    assert.equal(invalid.status, 400);

    const unsupported = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "delete-everything"), {
      KURO_ADMIN_DB: fakeDb()
    });
    assert.equal(unsupported.status, 400);
  });
});

test("D1 admin activity endpoint reads individual error logs from usage_events", async () => {
  await withAuthFetch(async () => {
    const errorRows = [{ created_at: "2026-11-29T07:00:00.000Z", event_name: "api_error", page_key: "games", widget_key: null, service_key: "portal", status_code: 502, error_code: "UPSTREAM" }];
    let captured = null;
    const db = fakeDb({ errorRows });
    const originalPrepare = db.prepare.bind(db);
    db.prepare = sql => {
      const statement = originalPrepare(sql);
      return {
        bind(...values) {
          captured = { sql, values };
          return statement.bind(...values);
        }
      };
    };
    const response = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "user-errors", {
      userId: USER_ID
    }), { KURO_ADMIN_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.source, "cloudflare-d1");
    assert.deepEqual(result.logs, errorRows);
    assert.match(captured.sql, /FROM usage_events/);
    assert.match(captured.sql, /event_name IN/);
    assert.equal(captured.values[0], USER_ID);
  });
});

test("D1 admin-check and security gate both authorize through mirrored admin_users", async () => {
  await withAuthFetch(async () => {
    const db = fakeDb();
    const check = await handleKuroD1AdminCheck(new Request("https://kurolab.cc.cd/api/kuro-d1/admin-check", {
      method: "GET",
      headers: { "Authorization": "Bearer " + tokenFor(), "Origin": ORIGIN }
    }), { KURO_ADMIN_DB: db });
    const checkData = await check.json();
    assert.equal(check.status, 200);
    assert.equal(checkData.isAdmin, true);

    const gate = await handleKuroD1SecurityGate(request("/api/kuro-d1/security-gate", "check", { tool: "admin" }), {
      KURO_ADMIN_DB: db,
      IP_BAN_EDGE_KEY: "test-secret-with-at-least-thirty-two-characters"
    });
    const gateData = await gate.json();
    assert.equal(gate.status, 200);
    assert.equal(gateData.allowed, true);
  });
});


test("D1 admin audit writer records the verified actor and bounded metadata", async () => {
  await withAuthFetch(async () => {
    const writes = [];
    const response = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "audit", {
      auditAction: "account.test_change",
      actorUserId: OTHER_ID,
      targetUserId: OTHER_ID,
      metadata: { source: "test", values: [1, 2, 3] }
    }), { KURO_ADMIN_DB: fakeDb({ writes }) });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.ok, true);
    assert.equal(result.source, "cloudflare-d1");
    assert.equal(writes.length, 1);
    assert.match(writes[0].sql, /INSERT INTO admin_audit_logs/);
    assert.equal(writes[0].values[1], USER_ID);
    assert.equal(writes[0].values[2], "account.test_change");
    assert.equal(writes[0].values[3], OTHER_ID);
    assert.deepEqual(JSON.parse(writes[0].values[4]), { source: "test", values: [1, 2, 3] });
  });
});

test("D1 admin audit writer rejects invalid targets and oversized metadata", async () => {
  await withAuthFetch(async () => {
    const invalidTarget = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "audit", {
      auditAction: "account.test_change",
      targetUserId: "not-a-uuid",
      metadata: {}
    }), { KURO_ADMIN_DB: fakeDb() });
    assert.equal(invalidTarget.status, 400);

    const oversized = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "audit", {
      auditAction: "account.test_change",
      metadata: { value: "x".repeat(13000) }
    }), { KURO_ADMIN_DB: fakeDb() });
    assert.equal(oversized.status, 413);
  });
});

test("D1 admin audit list parses JSON metadata and keeps newest-first query bounded", async () => {
  await withAuthFetch(async () => {
    const auditRows = [{
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      actor_user_id: USER_ID,
      action: "account.test_change",
      target_user_id: OTHER_ID,
      metadata: '{"source":"test"}',
      created_at: "2026-11-29T07:00:00.000Z"
    }];
    let captured = null;
    const db = fakeDb({ auditRows });
    const originalPrepare = db.prepare.bind(db);
    db.prepare = sql => {
      const statement = originalPrepare(sql);
      return {
        bind(...values) {
          captured = { sql, values };
          return statement.bind(...values);
        }
      };
    };
    const response = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "audit-list", {
      limit: 900
    }), { KURO_ADMIN_DB: db });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.source, "cloudflare-d1");
    assert.deepEqual(result.logs[0].metadata, { source: "test" });
    assert.match(captured.sql, /FROM admin_audit_logs/);
    assert.match(captured.sql, /ORDER BY created_at DESC/);
    assert.equal(captured.values[0], 300);
  });
});


test("D1 feature flag list, save, and delete are bounded and normalize booleans", async () => {
  await withAuthFetch(async () => {
    const writes = [];
    const db = fakeDb({
      writes,
      first: async sql => /SELECT key,label,description,enabled,rollout_percentage,allowed_user_ids/.test(sql)
        ? { key:"sample_flag", label:"Sample flag", description:"A test flag", enabled:1, rollout_percentage:25,
            allowed_user_ids:JSON.stringify([USER_ID]), created_at:"2026-11-29T00:00:00.000Z",
            updated_at:"2026-11-29T00:01:00.000Z", updated_by:USER_ID }
        : null
    });
    const saved = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "feature-flag-save", {
      key: "sample_flag",
      label: "Sample flag",
      description: "A test flag",
      enabled: true,
      rollout_percentage: 25,
      allowed_user_ids: [USER_ID, "not-a-uuid"]
    }), { KURO_ADMIN_DB: db });
    const savedData = await saved.json();
    assert.equal(saved.status, 200);
    assert.equal(savedData.flag.enabled, true);
    assert.equal(savedData.flag.rollout_percentage, 25);
    assert.deepEqual(savedData.flag.allowed_user_ids, [USER_ID]);
    assert.match(writes[0].sql, /INSERT INTO feature_flags/);
    assert.equal(writes[0].values[0], "sample_flag");
    assert.equal(writes[0].values[3], 1);
    assert.equal(writes[0].values[4], 25);

    const listedDb = fakeDb({queryAll: async sql => /FROM feature_flags/i.test(sql) ? [
      { key:"sample_flag", label:"Sample flag", description:"A test flag", enabled:1, rollout_percentage:25,
        allowed_user_ids:JSON.stringify([USER_ID]), created_at:"2026-11-29T00:00:00.000Z",
        updated_at:"2026-11-29T00:01:00.000Z", updated_by:USER_ID }
    ] : []});
    const listed = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "feature-flags-list"), {
      KURO_ADMIN_DB: listedDb
    });
    const listedData = await listed.json();
    assert.equal(listed.status, 200);
    assert.equal(listedData.flags[0].enabled, true);
    assert.deepEqual(listedData.flags[0].allowed_user_ids, [USER_ID]);

    const deleteDb = fakeDb({first: async sql => /FROM feature_flags/i.test(sql) ? {key:"sample_flag",label:"Sample flag"} : null});
    const deleted = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "feature-flag-delete", {
      key:"sample_flag"
    }), { KURO_ADMIN_DB: deleteDb });
    const deletedData = await deleted.json();
    assert.equal(deleted.status, 200);
    assert.equal(deletedData.flag.key, "sample_flag");
  });
});

test("D1 feature flag save rejects malformed keys and rollout percentages", async () => {
  await withAuthFetch(async () => {
    const invalid = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "feature-flag-save", {
      key: "bad key", label:"Invalid", description:"", enabled:true, rollout_percentage:200
    }), { KURO_ADMIN_DB: fakeDb() });
    assert.equal(invalid.status, 400);
  });
});


test("Admin moderation, notifications and suspension queues read from D1", async () => {
  await withAuthFetch(async () => {
    const reportId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const messageId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const appealId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const suspensionId = "99999999-9999-4999-8999-999999999999";
    const reportRow = {
      id: reportId, reporter_id: USER_ID, target_user_id: OTHER_ID, target_username: "target",
      reason: "spam", details: "test", status: "open", admin_note: null, reviewed_by: null,
      reviewed_at: null, created_at: "2026-11-29T00:00:00.000Z"
    };
    const messageRow = {
      id: messageId, title: "Notice", body: "Body", href: null, audience: "user",
      recipient_id: OTHER_ID, published: 1, created_at: "2026-11-29T00:00:00.000Z",
      service_scope: "sns", portal_announcement_id: null
    };
    const appealRow = {
      id: appealId, user_id: USER_ID, suspension_id: suspensionId, subject: "Review",
      status: "open", created_at: "2026-11-29T00:00:00.000Z", updated_at: "2026-11-29T00:01:00.000Z"
    };
    const activeSuspension = {
      id: suspensionId, user_id: USER_ID, starts_at: "2026-11-28T00:00:00.000Z",
      ends_at: "2026-12-01T00:00:00.000Z", reason: "test"
    };
    const db = fakeDb({
      queryAll: async (sql) => {
        if (/FROM sns_user_reports/i.test(sql)) return [reportRow];
        if (/FROM admin_messages/i.test(sql)) return [messageRow];
        if (/FROM admin_message_reads/i.test(sql)) return [{ message_id: messageId, read_count: 3 }];
        if (/FROM account_suspension_appeals/i.test(sql)) return [appealRow];
        if (/FROM account_suspension_appeal_messages/i.test(sql)) return [{
          id: "11111111-1111-4111-8111-111111111111", appeal_id: appealId, sender_id: USER_ID,
          sender_role: "admin", message: "We are reviewing.", created_at: "2026-11-29T00:02:00.000Z"
        }];
        if (/FROM account_suspensions/i.test(sql)) return [activeSuspension];
        if (/FROM profiles/i.test(sql)) return [
          { id: USER_ID, username: "reporter", display_name: "Reporter" },
          { id: OTHER_ID, username: "target", display_name: "Target" }
        ];
        return [];
      }
    });

    const reportsResponse = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "admin-list-reports", {
      status: "open", limit: 25
    }), { KURO_ADMIN_DB: db });
    const reports = await reportsResponse.json();
    assert.equal(reportsResponse.status, 200);
    assert.equal(reports.source, "cloudflare-d1");
    assert.equal(reports.reports[0].reporter.username, "reporter");
    assert.equal(reports.reports[0].target.username, "target");

    const messagesResponse = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "admin-list-messages", {
      serviceScope: "sns", limit: 25
    }), { KURO_ADMIN_DB: db });
    const messages = await messagesResponse.json();
    assert.equal(messagesResponse.status, 200);
    assert.equal(messages.messages[0].published, true);
    assert.equal(messages.messages[0].read_count, 3);
    assert.equal(messages.messages[0].recipient.username, "target");

    const appealsResponse = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "admin-list-appeals"), {
      KURO_ADMIN_DB: db
    });
    const appeals = await appealsResponse.json();
    assert.equal(appealsResponse.status, 200);
    assert.equal(appeals.appeals[0].profile.username, "reporter");
    assert.equal(appeals.appeals[0].suspension.id, suspensionId);
    assert.equal(appeals.appeals[0].messages.length, 1);

    const suspensionsResponse = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "user-suspensions", {
      userIds: [USER_ID, OTHER_ID]
    }), { KURO_ADMIN_DB: db });
    const suspensions = await suspensionsResponse.json();
    assert.equal(suspensionsResponse.status, 200);
    assert.equal(suspensions.suspensions[0].user_id, USER_ID);
  });
});

test("Admin D1 queue readers reject invalid and oversized user suspension requests", async () => {
  await withAuthFetch(async () => {
    const invalid = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "user-suspensions", {
      userIds: ["not-a-uuid"]
    }), { KURO_ADMIN_DB: fakeDb() });
    assert.equal(invalid.status, 400);
    const oversized = await handleKuroD1AdminActivity(request("/api/kuro-d1/admin-activity", "user-suspensions", {
      userIds: Array.from({length: 501}, () => USER_ID)
    }), { KURO_ADMIN_DB: fakeDb() });
    assert.equal(oversized.status, 400);
  });
});
