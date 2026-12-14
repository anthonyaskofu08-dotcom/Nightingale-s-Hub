import { preflight, readJson, respond, serviceClient, userClient } from "../_shared/core.ts";

const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJson(value: unknown): string {
  return base64Url(encoder.encode(JSON.stringify(value)));
}

async function signToken(payload: Record<string, unknown>, secret: string): Promise<string> {
  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const body = encodeJson(payload);
  const unsigned = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(unsigned)),
  );
  return `${unsigned}.${base64Url(signature)}`;
}

Deno.serve(async (request) => {
  const option = preflight(request);
  if (option) return option;
  if (request.method !== "POST") return respond({ error: "Use POST." }, 405);

  try {
    const caller = userClient(request);
    const { data: auth, error: authError } = await caller.auth.getUser();
    if (authError || !auth.user) return respond({ error: "Authentication required." }, 401);

    const body = await readJson(request, 8_000);
    const sessionId = typeof body.session_id === "string" ? body.session_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
      return respond({ error: "A valid class session is required." }, 400);
    }

    const admin = serviceClient();
    const { data: session, error: sessionError } = await admin
      .from("institution_class_sessions")
      .select("id,institution_id,unit_offering_id,title,starts_at,ends_at,status")
      .eq("id", sessionId)
      .maybeSingle();
    if (sessionError) return respond({ error: "Class session could not be checked." }, 503);
    if (!session || session.status !== "scheduled") return respond({ error: "This class is not available to join." }, 404);

    const now = Date.now();
    const start = new Date(session.starts_at).getTime();
    const end = new Date(session.ends_at).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || now < start - 30 * 60_000 || now > end + 3 * 60 * 60_000) {
      return respond({ error: "The live classroom is available from 30 minutes before the scheduled start until three hours after its scheduled end." }, 403);
    }

    const userId = auth.user.id;
    const [{ data: globalAdmin, error: globalError }, { data: institutionAdmin, error: adminError }, { data: teaching, error: teachingError }, { data: enrolled, error: enrolmentError }, { data: profile, error: profileError }, { data: activeRoles, error: rolesError }] = await Promise.all([
      admin.from("role_assignments").select("id").eq("user_id", userId).eq("role", "global_admin").eq("status", "active").is("institution_id", null).limit(1),
      admin.from("role_assignments").select("id").eq("user_id", userId).eq("role", "institution_admin").eq("institution_id", session.institution_id).eq("status", "active").limit(1),
      admin.from("lecturer_unit_allocations").select("id").eq("lecturer_id", userId).eq("unit_offering_id", session.unit_offering_id).eq("status", "active").limit(1),
      admin.from("student_unit_enrolments").select("id").eq("student_id", userId).eq("unit_offering_id", session.unit_offering_id).eq("status", "enrolled").limit(1),
      admin.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
      admin.from("role_assignments").select("role").eq("user_id", userId).eq("institution_id", session.institution_id).eq("status", "active"),
    ]);
    if (globalError || adminError || teachingError || enrolmentError || profileError || rolesError) {
      return respond({ error: "Your class access could not be verified." }, 503);
    }

    const isGlobalAdmin = Boolean(globalAdmin?.length);
    const isInstitutionAdmin = Boolean(institutionAdmin?.length);
    const activeRoleNames = new Set((activeRoles ?? []).map((row) => row.role));
    const isTeacher = Boolean(teaching?.length) && (activeRoleNames.has("lecturer") || activeRoleNames.has("tutor"));
    const isStudent = Boolean(enrolled?.length) && activeRoleNames.has("institutional_student");
    const { data: activeMembership } = await admin
      .from("institution_memberships")
      .select("id")
      .eq("institution_id", session.institution_id)
      .eq("user_id", userId)
      .eq("status", "active")
      .limit(1);

    if (!isGlobalAdmin && !isInstitutionAdmin && (!activeMembership?.length || (!isTeacher && !isStudent))) {
      return respond({ error: "You are not enrolled or authorised to teach this class." }, 403);
    }

    const role = isGlobalAdmin || isInstitutionAdmin ? "moderator" : isTeacher ? "lecturer" : "student";
    const apiKey = Deno.env.get("LIVEKIT_API_KEY");
    const apiSecret = Deno.env.get("LIVEKIT_API_SECRET");
    const serverUrl = Deno.env.get("LIVEKIT_URL");
    if (!apiKey || !apiSecret || !serverUrl) {
      return respond({ error: "The live classroom provider has not been configured yet." }, 503);
    }
    if (!/^wss:\/\//i.test(serverUrl)) return respond({ error: "Live classroom server URL must use secure WebSocket (wss)." }, 503);

    const room = `nightingale-${session.id}`;
    const displayName = String(profile?.display_name || auth.user.user_metadata?.display_name || auth.user.email || "Nightingale participant").slice(0, 100);
    const issuedAt = Math.floor(Date.now() / 1000);
    const token = await signToken({
      iss: apiKey,
      sub: userId,
      name: displayName,
      nbf: issuedAt - 5,
      exp: issuedAt + 4 * 60 * 60,
      video: {
        roomJoin: true,
        room,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
        roomAdmin: role !== "student",
      },
    }, apiSecret);

    return respond({
      token,
      server_url: serverUrl,
      room,
      role,
      participant_name: displayName,
      session: { id: session.id, title: session.title, starts_at: session.starts_at, ends_at: session.ends_at },
    });
  } catch (error) {
    console.error("create-live-classroom-token failed", error);
    return respond({ error: "The live classroom could not be opened." }, 500);
  }
});
