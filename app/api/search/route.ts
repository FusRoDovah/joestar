import { NextRequest, NextResponse } from "next/server";
import { searchAll } from "@/lib/search";
import { excludeTerms } from "@/lib/filters";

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
  // Minimum gross pay per year in euros.
  const minSalary = Math.min(Math.max(Number(p.get("salary")) || 0, 0), 500_000) || undefined;
  // Posted within the last 1 to 100 days.
  const maxAgeDays = Math.min(Math.max(Math.round(Number(p.get("posted")) || 0), 0), 100) || undefined;
  const hoursParam = p.get("hours");
  const hours = hoursParam === "full" || hoursParam === "part" ? hoursParam : undefined;
  const exclude = excludeTerms(p.get("exclude")?.slice(0, 300));
  const strict = p.get("strict") === "1";

  const userIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "127.0.0.1";
  const userAgent = req.headers.get("user-agent") || "joestar";

  const result = await searchAll(
    { keywords, location, radius, page, remote, minSalary, maxAgeDays, hours, exclude: exclude.length ? exclude : undefined, strict },
    { userIp, userAgent }, sort);
  return NextResponse.json(result);
}
