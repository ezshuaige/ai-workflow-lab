const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const MAX_NAME_LEN = 60;
const MAX_EMAIL_LEN = 120;
const MIN_BODY_LEN = 2;
const MAX_BODY_LEN = 2000;
const MAX_COMMENTS_PER_POST = 200;
const RATE_LIMIT_WINDOW_MINUTES = 10;
const RATE_LIMIT_MAX_POSTS = 5;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function cleanSingleLine(value, maxLen) {
  if (typeof value !== "string") return "";
  return value
    .replace(CONTROL_CHARS_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function cleanBody(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARS_RE, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function hashIp(ip, salt) {
  const input = `${ip || "unknown"}|${salt || "aiworkflownotes"}`;
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hex.slice(0, 32);
}

async function verifyTurnstile(secretKey, token, remoteIp) {
  const form = new URLSearchParams();
  form.set("secret", secretKey);
  form.set("response", token);
  if (remoteIp) {
    form.set("remoteip", remoteIp);
  }

  const res = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }
  );
  if (!res.ok) {
    return { success: false, codes: [`http-${res.status}`] };
  }
  const outcome = await res.json();
  return {
    success: Boolean(outcome && outcome.success),
    codes: Array.isArray(outcome && outcome["error-codes"])
      ? outcome["error-codes"]
      : [],
  };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env || !env.DB) {
    return jsonResponse(
      { error: "Comments database is not configured yet." },
      503
    );
  }

  const url = new URL(request.url);
  const slug = (url.searchParams.get("slug") || "").trim().toLowerCase();
  if (!SLUG_RE.test(slug)) {
    return jsonResponse({ error: "Invalid article slug." }, 400);
  }

  try {
    const { results } = await env.DB.prepare(
      `SELECT id, slug, parent_id, author_name, body, is_author, created_at
       FROM comments
       WHERE slug = ? AND status = 'approved'
       ORDER BY created_at ASC, id ASC
       LIMIT ?`
    )
      .bind(slug, MAX_COMMENTS_PER_POST)
      .all();

    const comments = Array.isArray(results) ? results : [];
    return jsonResponse({
      slug,
      count: comments.length,
      comments,
    });
  } catch (err) {
    console.error("Failed to fetch comments:", err);
    return jsonResponse({ error: "Failed to load comments." }, 500);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env || !env.DB) {
    return jsonResponse(
      { error: "Comments database is not configured yet." },
      503
    );
  }
  if (!env.TURNSTILE_SECRET_KEY) {
    return jsonResponse(
      { error: "Human verification is not configured on the server yet." },
      503
    );
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "Expected JSON request body." }, 415);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload." }, 400);
  }

  if (!payload || typeof payload !== "object") {
    return jsonResponse({ error: "Invalid request payload." }, 400);
  }

  // Honeypot field — legitimate visitors never fill this hidden input.
  if (typeof payload.website === "string" && payload.website.trim().length > 0) {
    return jsonResponse({ error: "Invalid submission." }, 400);
  }

  const slug =
    typeof payload.slug === "string" ? payload.slug.trim().toLowerCase() : "";
  if (!SLUG_RE.test(slug)) {
    return jsonResponse({ error: "Invalid article slug." }, 400);
  }

  const authorName = cleanSingleLine(payload.author_name, MAX_NAME_LEN);
  if (!authorName) {
    return jsonResponse({ error: "Please enter your name." }, 400);
  }

  const authorEmail = cleanSingleLine(payload.author_email, MAX_EMAIL_LEN);
  if (authorEmail && !EMAIL_RE.test(authorEmail)) {
    return jsonResponse(
      { error: "Please enter a valid email address or leave it blank." },
      400
    );
  }

  const body = cleanBody(payload.body);
  if (body.length < MIN_BODY_LEN) {
    return jsonResponse(
      { error: "Comment is too short. Please write at least a couple characters." },
      400
    );
  }
  if (body.length > MAX_BODY_LEN) {
    return jsonResponse(
      { error: `Comment exceeds the ${MAX_BODY_LEN}-character limit.` },
      400
    );
  }

  const turnstileToken =
    typeof payload.turnstile_token === "string"
      ? payload.turnstile_token.trim()
      : "";
  if (!turnstileToken || turnstileToken.length > 2048) {
    return jsonResponse(
      { error: "Please complete the human verification check before posting." },
      400
    );
  }

  const clientIp =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For") ||
    "";

  let verifyResult;
  try {
    verifyResult = await verifyTurnstile(
      env.TURNSTILE_SECRET_KEY,
      turnstileToken,
      clientIp
    );
  } catch (err) {
    console.error("Turnstile verification request failed:", err);
    return jsonResponse(
      { error: "Verification service timed out. Please try again." },
      502
    );
  }

  if (!verifyResult.success) {
    return jsonResponse(
      { error: "Human verification failed or expired. Please try again." },
      403
    );
  }

  // Optional parent_id for single-level threaded replies
  let parentId = null;
  if (payload.parent_id !== null && payload.parent_id !== undefined && payload.parent_id !== "") {
    const parsedParent = Number(payload.parent_id);
    if (!Number.isInteger(parsedParent) || parsedParent <= 0) {
      return jsonResponse({ error: "Invalid reply target." }, 400);
    }
    const parentRow = await env.DB.prepare(
      `SELECT id, parent_id FROM comments WHERE id = ? AND slug = ? AND status = 'approved'`
    )
      .bind(parsedParent, slug)
      .first();
    if (!parentRow) {
      return jsonResponse(
        { error: "The comment you are replying to could not be found." },
        404
      );
    }
    // Flatten nested replies to 1 level under the root comment
    parentId = parentRow.parent_id ? Number(parentRow.parent_id) : Number(parentRow.id);
  }

  const ipHash = await hashIp(clientIp, env.TURNSTILE_SECRET_KEY);
  const windowModifier = `-${RATE_LIMIT_WINDOW_MINUTES} minutes`;

  try {
    const recentStats = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt
       FROM comments
       WHERE ip_hash = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)`
    )
      .bind(ipHash, windowModifier)
      .first();

    if (recentStats && Number(recentStats.cnt) >= RATE_LIMIT_MAX_POSTS) {
      return jsonResponse(
        {
          error:
            "You're posting a bit quickly. Please wait a few minutes before commenting again.",
        },
        429
      );
    }

    const dupRow = await env.DB.prepare(
      `SELECT id
       FROM comments
       WHERE slug = ? AND ip_hash = ? AND body = ?
         AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)
       LIMIT 1`
    )
      .bind(slug, ipHash, body, windowModifier)
      .first();

    if (dupRow) {
      return jsonResponse(
        { error: "This exact comment was just submitted." },
        409
      );
    }

    const status =
      env.COMMENT_MODERATION &&
      env.COMMENT_MODERATION.toLowerCase() === "pending"
        ? "pending"
        : "approved";

    const insertResult = await env.DB.prepare(
      `INSERT INTO comments (slug, parent_id, author_name, author_email, body, is_author, status, ip_hash)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
    )
      .bind(slug, parentId, authorName, authorEmail, body, status, ipHash)
      .run();

    const newId = insertResult?.meta?.last_row_id;

    if (status === "pending") {
      return jsonResponse(
        {
          ok: true,
          status: "pending",
          message: "Thanks! Your comment has been submitted and is awaiting review.",
        },
        201
      );
    }

    const created = await env.DB.prepare(
      `SELECT id, slug, parent_id, author_name, body, is_author, created_at
       FROM comments
       WHERE id = ?`
    )
      .bind(newId)
      .first();

    return jsonResponse(
      {
        ok: true,
        status: "approved",
        comment: created || {
          id: newId,
          slug,
          parent_id: parentId,
          author_name: authorName,
          body,
          is_author: 0,
          created_at: new Date().toISOString(),
        },
      },
      201
    );
  } catch (err) {
    console.error("Failed to insert comment:", err);
    return jsonResponse(
      { error: "Could not save your comment right now. Please try again." },
      500
    );
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: "GET, POST, OPTIONS",
    },
  });
}
