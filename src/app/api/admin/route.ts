import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";

/** Compare without leaking how much of the password matched through timing. */
function samePassword(given: string, expected: string) {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Am I signed in? A quick check with no database work. The castings page uses it
 * when the server couldn't see the cookie (it isn't sent when you arrive from a
 * link in an email or Slack), to decide between the list and the sign-in.
 */
export async function GET(request: NextRequest) {
  const expected = process.env.ADMIN_PASSWORD;
  const signedIn = !!expected && request.cookies.get("admin_auth")?.value === expected;
  // Always 200: being signed out is an answer, not an error (and keeps the console clean).
  return NextResponse.json({ signedIn }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const expected = process.env.ADMIN_PASSWORD;
  // Fail closed: without a password set, nobody can sign in.
  if (!expected) {
    console.error("[admin sign-in] ADMIN_PASSWORD is not set");
    return NextResponse.json({ error: "Sign-in isn't available right now." }, { status: 500 });
  }

  let password: unknown;
  try {
    ({ password } = await request.json());
  } catch {
    return NextResponse.json({ error: "Enter the password." }, { status: 400 });
  }
  if (typeof password !== "string" || !password) {
    return NextResponse.json({ error: "Enter the password." }, { status: 400 });
  }

  if (!samePassword(password, expected)) {
    return NextResponse.json({ error: "Wrong password." }, { status: 401 });
  }

  const response = NextResponse.json({ success: true });
  response.cookies.set("admin_auth", expected, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 60 * 60 * 24 * 30, // 30 days
    path: "/",
  });

  return response;
}
