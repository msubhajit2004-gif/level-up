import { NextResponse, type NextRequest } from "next/server";
import { evaluateStreakPenalties, type StreakEngineInput } from "@levelup/shared";

export const dynamic = "force-dynamic";

const EXTERNAL_ENGINE_URL = process.env.STREAK_SERVICE_URL?.replace(/\/$/, "");

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as StreakEngineInput;

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    // If an external microservice is configured (e.g. Rust streak-engine), attempt to call it first
    if (EXTERNAL_ENGINE_URL) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 2000);
      try {
        const res = await fetch(`${EXTERNAL_ENGINE_URL}/v1/evaluate`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: ctl.signal,
        });
        if (res.ok) {
          const data = await res.json();
          return NextResponse.json(data);
        }
      } catch {
        // Fall through to native evaluation if external engine is unreachable or timed out
      } finally {
        clearTimeout(timer);
      }
    }

    // Native serverless evaluation using the pure deterministic engine
    const result = evaluateStreakPenalties(body);
    return NextResponse.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal evaluation error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
