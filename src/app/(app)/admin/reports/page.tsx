import { Suspense } from "react";
import Link from "next/link";
import { ReportActions } from "@/components/admin/AdminButtons";
import { PageHeader } from "@/components/PageHeader";
import { Stars } from "@/components/Stars";
import { requireAdmin } from "@/lib/admin";
import { formatDate } from "@/lib/format";
import { withPhotoUrls } from "@/lib/photos";
import { CHECKIN_SELECT, type Checkin, type Report } from "@/lib/types";
import Loading from "../../loading";

async function AdminReportsContent() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.from("reports").select("*").order("created_at", { ascending: false });
  const reports = (data ?? []) as Report[];

  const checkinIds = [...new Set(reports.map((r) => r.checkin_id).filter((id): id is string => Boolean(id)))];
  // Admins can read a check-in only while it has a report; one that was deleted simply isn't found.
  const { data: rows } = checkinIds.length
    ? await supabase.from("checkins").select(CHECKIN_SELECT).in("id", checkinIds)
    : { data: [] };
  const checkins = new Map((await withPhotoUrls(supabase, (rows ?? []) as Checkin[])).map((c) => [c.id, c]));

  const people = [
    ...new Set(
      reports.flatMap((r) => [r.reporter, r.reported_user ?? (r.checkin_id && checkins.get(r.checkin_id)?.user_id)]),
    ),
  ].filter((id): id is string => Boolean(id));
  const { data: profiles } = people.length
    ? await supabase.from("profiles").select("id, display_name").in("id", people)
    : { data: [] };
  const names = new Map(
    ((profiles ?? []) as { id: string; display_name: string | null }[]).map((p) => [p.id, p.display_name]),
  );

  return (
    <>
      <PageHeader title="Reports" back="/admin" />
      {reports.length === 0 ? (
        <p className="card p-4 text-center text-muted">No open reports.</p>
      ) : (
        <div className="space-y-4">
          {reports.map((r) => {
            const c = r.checkin_id ? checkins.get(r.checkin_id) : undefined;
            const reported = r.reported_user ?? c?.user_id ?? null;
            const reportedName = reported ? names.get(reported) : null;
            return (
              <article key={r.id} className="card space-y-3 p-4" data-report={r.id}>
                <div className="text-sm">
                  <p className="text-muted">
                    {formatDate(r.created_at)} · reported by <strong>{names.get(r.reporter) ?? "Someone"}</strong>
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{r.reason?.trim() ? r.reason : "No reason given."}</p>
                </div>
                {reported && (
                  <p className="text-sm">
                    Reported person:{" "}
                    <Link href={`/u/${reported}`} className="font-semibold text-sea">
                      {reportedName ?? "Someone (no name)"}
                    </Link>
                  </p>
                )}
                {c ? (
                  <div className="overflow-hidden rounded-xl border border-line">
                    {c.thumb_url && (
                      // eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL
                      <img
                        src={c.photo_url ?? c.thumb_url}
                        alt="Reported photo"
                        className="max-h-80 w-full object-cover"
                      />
                    )}
                    <div className="space-y-1 p-3">
                      <Link href={`/admin/tins/${c.product_id}`} className="block">
                        <span className="block text-xs font-semibold uppercase tracking-wide text-sea">
                          {c.product.brand.name}
                        </span>
                        <span className="block font-semibold">{c.product.name}</span>
                      </Link>
                      <Stars rating={Number(c.rating)} size="text-sm" />
                      {c.note && <p className="whitespace-pre-wrap text-sm">{c.note}</p>}
                    </div>
                  </div>
                ) : (
                  <p className="rounded-xl bg-cream p-3 text-sm text-muted">
                    {r.checkin_id ? "The check-in can't be found." : "The check-in has been deleted."}
                  </p>
                )}
                <ReportActions
                  reportId={r.id}
                  checkinId={c?.id ?? null}
                  userId={reported}
                  hasPhoto={Boolean(c?.photo_path || c?.thumb_path)}
                  hasNote={Boolean(c?.note)}
                  hasName={Boolean(reportedName)}
                />
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

export default function AdminReportsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <AdminReportsContent />
    </Suspense>
  );
}
