// SPEC domain §7 (check-in photos)
import { describe, expect, it } from "vitest";
import { photoPaths, withPhotoUrls } from "@/lib/photos";
import { PHOTO_BUCKET } from "@/lib/supabase/config";
import { makeCheckin } from "./fixtures";
import { fakeSupabase } from "./fake-supabase";

describe("§7 check-in photos", () => {
  it("DOM-7.1 withPhotoUrls signs every photo and thumbnail path in one request, valid for one hour", async () => {
    const fake = fakeSupabase(() => null);
    fake.createSignedUrls.mockResolvedValue({ data: [
      { path: "u/1.jpg", signedUrl: "S1" },
      { path: "u/1-thumb.jpg", signedUrl: "T1" },
    ] });
    const a = makeCheckin({ photo_path: "u/1.jpg", thumb_path: "u/1-thumb.jpg" });
    const b = makeCheckin();
    const [ra, rb] = await withPhotoUrls(fake.client, [a, b]);
    expect(fake.storage.from).toHaveBeenCalledWith(PHOTO_BUCKET);
    expect(fake.createSignedUrls).toHaveBeenCalledTimes(1);
    expect(fake.createSignedUrls).toHaveBeenCalledWith(["u/1.jpg", "u/1-thumb.jpg"], 3600);
    expect(ra).toMatchObject({ id: a.id, photo_url: "S1", thumb_url: "T1" });
    expect(rb).toMatchObject({ id: b.id, photo_url: null, thumb_url: null });
  });

  it("DOM-7.2 withPhotoUrls falls back to the photo URL for the thumbnail when there is no thumbnail", async () => {
    const fake = fakeSupabase(() => null);
    fake.createSignedUrls.mockResolvedValue({ data: [{ path: "u/2.jpg", signedUrl: "S2" }] });
    const [r] = await withPhotoUrls(fake.client, [makeCheckin({ photo_path: "u/2.jpg" })]);
    expect(r).toMatchObject({ photo_url: "S2", thumb_url: "S2" });
  });

  it("DOM-7.3 withPhotoUrls leaves URLs null when signing fails", async () => {
    const fake = fakeSupabase(() => null);
    fake.createSignedUrls.mockResolvedValue({ data: null, error: new Error("nope") });
    const [r] = await withPhotoUrls(fake.client, [makeCheckin({ photo_path: "u/3.jpg", thumb_path: "u/3t.jpg" })]);
    expect(r).toMatchObject({ photo_url: null, thumb_url: null });
  });

  it("DOM-7.4 withPhotoUrls returns the same list untouched, without a storage call, when no check-in has a photo", async () => {
    const fake = fakeSupabase(() => null);
    const list = [makeCheckin(), makeCheckin()];
    expect(await withPhotoUrls(fake.client, list)).toBe(list);
    expect(fake.storage.from).not.toHaveBeenCalled();
  });

  it("DOM-7.5 photoPaths lists the photo and thumbnail paths that are set", () => {
    expect(photoPaths({ photo_path: "a.jpg", thumb_path: "a-t.jpg" })).toEqual(["a.jpg", "a-t.jpg"]);
    expect(photoPaths({ photo_path: "a.jpg", thumb_path: null })).toEqual(["a.jpg"]);
    expect(photoPaths({ photo_path: null, thumb_path: null })).toEqual([]);
  });
});
