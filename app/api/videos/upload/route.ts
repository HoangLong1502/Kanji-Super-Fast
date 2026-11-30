import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Old single-request upload hangs on large files; clients must use chunked /api/videos/uploads. */
export async function POST() {
  return NextResponse.json(
    { error: "Hãy tải lại trang rồi upload lại. Video lớn cần được gửi theo từng phần." },
    { status: 410 }
  );
}
