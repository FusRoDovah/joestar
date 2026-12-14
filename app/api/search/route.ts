import { NextRequest, NextResponse } from "next/server";
import { searchAll } from "@/lib/search";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const keywords = (p.get("q") ?? "").trim().slice(0, 200);
  const location = (p.get("where") ?? "").trim().slice(0, 100);
  if (!keywords) {
    return NextResponse.json({ error: "Please enter a search term." }, { status: 400 });
  }
  const radius = Math.min(Math.max(Number(p.get("radius")) || 0, 0), 200) || undefined;
  const page = Math.min(Math.max(Number(p.get("page")) || 1, 1), 10);
  const sort = p.get("sort") === "date" ? "date" : "relevance";
  const remote = p.get("remote") === "1";

  const userIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "127.0.0.1";
  const userAgent = req.headers.get("user-agent") || "joestar";

  const result = await searchAll({ keywords, location, radius, page, remote }, { userIp, userAgent }, sort);
  return NextResponse.json(result);
}
