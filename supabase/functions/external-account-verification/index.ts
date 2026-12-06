import { createClient } from "npm:@supabase/supabase-js@2";

const origins = new Set([
  "https://kurolab.cc.cd",
  "https://www.kurolab.cc.cd",
  "https://kurosns.cc.cd",
  "https://www.kurosns.cc.cd"
]);
const verificationTable = "account_external_account_verifications";
const externalAccountTable = "account_external_accounts";
const providerLabels: Record<string, string> = {
  discord: "Discord",
  github: "GitHub",
  google: "Google",
  apple: "Apple",
  x: "X"
};
const providerAliases: Record<string, string[]> = {
  discord: ["discord"],
  github: ["github", "githubcom"],
  google: ["google"],
  apple: ["apple", "appleid"],
  x: ["x", "twitter"]
};

function cors(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Vary": "Origin"
  };
  if (origin && origins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: cors(origin) });
}

function normalizeService(value: unknown) {
  return String(value || "").trim().toLowerCase().replace(/[\s._-]+/g, "");
}

function providerMatchesService(provider: string, serviceName: unknown) {
  const normalized = normalizeService(serviceName);
  return (providerAliases[provider] || []).some((alias) => normalizeService(alias) === normalized);
}

function identityId(identity: Record<string, unknown>) {
  return String(identity.identity_id || "").trim();
}

function providerAccountId(identity: Record<string, unknown>) {
  const data = identity.identity_data && typeof identity.identity_data === "object"
    ? identity.identity_data as Record<string, unknown>
    : {};
  return String(identity.id || data.sub || "").trim();
}

function cleanIdentityText(value: unknown) {
  return String(value || "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
}

function canonicalProviderIdentity(identity: Record<string, unknown>, provider: string) {
  const data = identity.identity_data && typeof identity.identity_data === "object"
    ? identity.identity_data as Record<string, unknown>
    : {};
  const providerId = providerAccountId(identity);
  if (!providerId || providerId.length > 255) {
    throw new Error("OAuthサービスからアカウントIDを取得できませんでした。");
  }

  if (provider === "discord") {
    const username = cleanIdentityText(
      data.username || data.user_name || data.preferred_username || data.global_name || data.name
    );
    const accountName = username || ("Discord ID: " + providerId).slice(0, 80);
    const profileUrl = /^\d{5,25}$/.test(providerId)
      ? "https://discord.com/users/" + providerId
      : "";
    return { providerId, accountName, profileUrl };
  }

  if (provider === "github") {
    const candidate = cleanIdentityText(
      data.user_name || data.username || data.login || data.preferred_username
    );
    const validLogin = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(candidate) &&
      !candidate.includes("--");
    const accountName = validLogin ? candidate : ("GitHub ID: " + providerId).slice(0, 80);
    const profileUrl = validLogin ? "https://github.com/" + candidate : "";
    return { providerId, accountName, profileUrl };
  }

  if (provider === "x") {
    const candidate = cleanIdentityText(
      data.username || data.user_name || data.preferred_username || data.screen_name
    );
    const validUsername = /^[A-Za-z0-9_]{1,15}$/.test(candidate);
    const accountName = validUsername ? candidate : ("X ID: " + providerId).slice(0, 80);
    const profileUrl = validUsername ? "https://x.com/" + candidate : "";
    return { providerId, accountName, profileUrl };
  }

  // Google/Apple do not provide a stable public profile URL for this OAuth flow.
  return {
    providerId,
    accountName: providerLabels[provider] + "アカウント",
    profileUrl: ""
  };
}

function matchingIdentity(identities: unknown[], provider: string) {
  return identities.find((item) => {
    if (!item || typeof item !== "object") return false;
    const identity = item as Record<string, unknown>;
    return String(identity.provider || "").toLowerCase() === provider && Boolean(identityId(identity));
  }) as Record<string, unknown> | undefined;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405, origin);
  if (origin && !origins.has(origin)) return reply({ error: "Origin not allowed" }, 403, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return reply({ error: "認証サーバーの設定が不足しています。" }, 503, origin);

  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : authorization.trim();
  if (!token) return reply({ error: "ログインしてください。" }, 401, origin);

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "status");
    const admin = createClient(url, service, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
    });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    const authUser = authData && authData.user;
    if (authError || !authUser || authUser.is_anonymous) {
      return reply({ error: "ログイン状態を確認できません。再ログインしてください。" }, 401, origin);
    }

    const { data: fullUserData, error: fullUserError } = await admin.auth.admin.getUserById(authUser.id);
    if (fullUserError || !fullUserData || !fullUserData.user) {
      return reply({ error: "OAuth連携情報を取得できませんでした。" }, 502, origin);
    }
    const identities = Array.isArray(fullUserData.user.identities) ? fullUserData.user.identities : [];

    if (action === "unverify") {
      const accountId = String(body.accountId || "");
      if (!/^[0-9a-f-]{36}$/i.test(accountId)) {
        return reply({ error: "外部アカウントIDが正しくありません。" }, 400, origin);
      }
      const { error } = await admin.from(verificationTable)
        .delete().eq("account_id", accountId).eq("user_id", authUser.id);
      if (error) return reply({ error: "本人確認の解除に失敗しました。" }, 500, origin);
    } else if (action === "verify") {
      const accountId = String(body.accountId || "");
      const provider = String(body.provider || "").toLowerCase();
      if (!/^[0-9a-f-]{36}$/i.test(accountId)) {
        return reply({ error: "外部アカウントIDが正しくありません。" }, 400, origin);
      }
      if (!Object.prototype.hasOwnProperty.call(providerLabels, provider)) {
        return reply({ error: "対応していないOAuthサービスです。" }, 400, origin);
      }
      const { data: account, error: accountError } = await admin.from(externalAccountTable)
        .select("id,user_id,service_name,account_name,profile_url")
        .eq("id", accountId)
        .eq("user_id", authUser.id)
        .maybeSingle();
      if (accountError || !account) {
        return reply({ error: "自分の外部アカウントが見つかりません。" }, 404, origin);
      }
      if (!providerMatchesService(provider, account.service_name)) {
        return reply({ error: "サービス名とOAuthサービスが一致しません。アカウント名を確認してください。" }, 400, origin);
      }
      const identity = matchingIdentity(identities, provider);
      if (!identity) {
        return reply({ error: providerLabels[provider] + "のOAuth認証が完了していません。先にOAuth連携を行ってください。" }, 409, origin);
      }
      const verifiedIdentity = canonicalProviderIdentity(identity, provider);
      const { error: accountUpdateError } = await admin.from(externalAccountTable).update({
        account_name: verifiedIdentity.accountName,
        profile_url: verifiedIdentity.profileUrl,
        updated_at: new Date().toISOString()
      }).eq("id", account.id).eq("user_id", authUser.id);
      if (accountUpdateError) {
        return reply({ error: "OAuth認証したアカウント情報を保存できませんでした。" }, 500, origin);
      }
      const { error: saveError } = await admin.from(verificationTable).upsert({
        account_id: account.id,
        user_id: authUser.id,
        provider,
        identity_id: identityId(identity),
        provider_account_id: verifiedIdentity.providerId,
        provider_username: verifiedIdentity.accountName,
        provider_profile_url: verifiedIdentity.profileUrl,
        verified_at: new Date().toISOString()
      }, { onConflict: "account_id" });
      if (saveError) {
        return reply({ error: "本人確認記録を保存できませんでした。別の外部アカウントに同じOAuth IDが登録されていないか確認してください。" }, 409, origin);
      }
    } else if (action !== "status") {
      return reply({ error: "操作が正しくありません。" }, 400, origin);
    }

    // Remove marks for identities that were unlinked or whose service row was edited.
    const { data: currentRecords, error: recordsError } = await admin.from(verificationTable)
      .select("account_id,provider,identity_id,provider_account_id,provider_username,provider_profile_url")
      .eq("user_id", authUser.id);
    if (recordsError) return reply({ error: "本人確認状態を読み込めませんでした。" }, 500, origin);

    const { data: accounts, error: accountsError } = await admin.from(externalAccountTable)
      .select("id,service_name,account_name,profile_url")
      .eq("user_id", authUser.id);
    if (accountsError) return reply({ error: "外部アカウントを読み込めませんでした。" }, 500, origin);

    const accountById = new Map((accounts || []).map((item: Record<string, unknown>) => [String(item.id), item]));
    const staleIds: string[] = [];
    for (const record of currentRecords || []) {
      const provider = String(record.provider || "");
      const linked = matchingIdentity(identities, provider);
      const account = accountById.get(String(record.account_id)) as Record<string, unknown> | undefined;
      let canonical: ReturnType<typeof canonicalProviderIdentity> | null = null;
      try {
        if (linked) canonical = canonicalProviderIdentity(linked, provider);
      } catch (_) {}
      if (!linked ||
          identityId(linked) !== String(record.identity_id) ||
          !canonical ||
          canonical.providerId !== String(record.provider_account_id || "") ||
          canonical.accountName !== String(record.provider_username || "") ||
          canonical.profileUrl !== String(record.provider_profile_url || "") ||
          !account ||
          !providerMatchesService(provider, account.service_name) ||
          String(account.account_name || "") !== canonical.accountName ||
          String(account.profile_url || "") !== canonical.profileUrl) {
        staleIds.push(String(record.account_id));
      }
    }
    if (staleIds.length) {
      const { error: cleanupError } = await admin.from(verificationTable)
        .delete().eq("user_id", authUser.id).in("account_id", staleIds);
      if (cleanupError) return reply({ error: "古い本人確認記録を整理できませんでした。" }, 500, origin);
    }

    const { data: verifiedAccounts, error: resultError } = await admin.from(verificationTable)
      .select("account_id,provider,provider_username,verified_at")
      .eq("user_id", authUser.id)
      .order("verified_at", { ascending: false });
    if (resultError) return reply({ error: "本人確認状態を返せませんでした。" }, 500, origin);
    return reply({ ok: true, verifiedAccounts: verifiedAccounts || [] }, 200, origin);
  } catch (error) {
    console.error("external-account-verification failed:", error);
    return reply({ error: "本人確認処理に失敗しました。時間をおいて再度お試しください。" }, 500, origin);
  }
});
