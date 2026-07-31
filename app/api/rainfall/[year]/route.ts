import { readFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ year: string }> }) {
  const { year: rawYear } = await params;
  const year = Number(rawYear);

  const maximumYear = new Date().getUTCFullYear();

  if (!Number.isInteger(year) || year < 1996 || year > maximumYear) {
    return NextResponse.json(
      { message: `Ano fora da série disponível (1996–${maximumYear}).` },
      { status: 400 },
    );
  }

  try {
    const isCurrentYear = year === maximumYear;
    const filePath = path.join(process.cwd(), "public", "data", "rainfall", `${year}.json`);
    const data = await readFile(filePath, "utf8");

    return new NextResponse(data, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": isCurrentYear
          ? "public, max-age=300, s-maxage=300, stale-while-revalidate=3600"
          : "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json(
      {
        message: `Os dados de ${year} ainda não foram pré-processados. Execute pnpm data:rainfall.`,
      },
      { status: 404 },
    );
  }
}
