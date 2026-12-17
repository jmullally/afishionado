// @vitest-environment jsdom
// SPEC components §2 — CheckinForm (new and edit, online and offline).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeCheckin, stubLocation } from "./fixtures";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const sb = vi.hoisted(() => {
  const bucket = { upload: vi.fn(), remove: vi.fn() };
  const update = { payload: null as unknown, eqArgs: null as unknown, result: { error: null as unknown } };
  const client = {
    auth: { getUser: vi.fn() },
    storage: { from: vi.fn(() => bucket) },
    from: vi.fn(() => ({
      update: (payload: unknown) => {
        update.payload = payload;
        return {
          eq: (...args: unknown[]) => {
            update.eqArgs = args;
            return Promise.resolve(update.result);
          },
        };
      },
    })),
  };
  return { bucket, update, client };
});
vi.mock("@/lib/supabase/client", () => ({ createClient: () => sb.client }));

vi.mock("@/lib/resize-image", () => ({
  resizeImage: vi.fn(async (_f: File, max = 1600, q = 0.82) => new Blob([`${max}@${q}`], { type: "image/jpeg" })),
}));

const db = vi.hoisted(() => ({ queueCheckin: vi.fn(), announceChange: vi.fn() }));
vi.mock("@/lib/offline/db", () => db);

const sync = vi.hoisted(() => ({ saveNewCheckin: vi.fn(), sessionUserId: vi.fn() }));
vi.mock("@/lib/offline/sync", async (orig) => ({
  ...(await orig<typeof import("@/lib/offline/sync")>()),
  ...sync,
}));

import { CheckinForm } from "@/components/CheckinForm";
import { resizeImage } from "@/lib/resize-image";

const USER = { id: "user-1" };
const UUIDS = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
let online = true;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0));
  online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  let n = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => UUIDS[n++ % 2] as `${string}-${string}-${string}-${string}-${string}`);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:local-1"), revokeObjectURL: vi.fn() }));
  sb.client.auth.getUser.mockResolvedValue({ data: { user: USER }, error: null });
  sb.bucket.upload.mockResolvedValue({ error: null });
  sb.bucket.remove.mockResolvedValue({ error: null });
  sb.update.result = { error: null };
  sb.update.payload = null;
  sync.saveNewCheckin.mockResolvedValue(undefined);
  sync.sessionUserId.mockResolvedValue("user-1");
  db.queueCheckin.mockResolvedValue(undefined);
  router.push.mockReset();
  router.refresh.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const jpeg = () => new File(["img"], "tin.jpg", { type: "image/jpeg" });
const save = () => screen.getByRole("button", { name: /Save check-in|Save changes/ });

async function rateAndSave(user: ReturnType<typeof userEvent.setup>, stars = "4 stars") {
  await user.click(screen.getByRole("button", { name: stars }));
  await user.click(save());
}

describe("form fields", () => {
  it("UI-2.1 a new check-in starts unrated, empty, dated today, visible to friends", () => {
    render(<CheckinForm productId="prod-1" />);
    expect(screen.getByText("–")).toBeInTheDocument();
    expect(screen.getByLabelText("Tasting notes")).toHaveValue("");
    expect(screen.getByLabelText("Where")).toHaveValue("");
    const when = screen.getByLabelText("When");
    expect(when).toHaveValue("2026-12-16");
    expect(when).toHaveAttribute("max", "2026-12-16");
    expect(when).toBeRequired();
    expect(screen.getByRole("button", { name: "👥 Friends" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "🔒 Only me" })).toHaveAttribute("aria-pressed", "false");
    expect(save()).toHaveTextContent("Save check-in");
  });

  it("UI-2.1 defaultVisibility sets the starting audience", () => {
    render(<CheckinForm productId="prod-1" defaultVisibility="private" />);
    expect(screen.getByRole("button", { name: "🔒 Only me" })).toHaveAttribute("aria-pressed", "true");
  });

  it("UI-2.2 editing pre-fills every field and the saved photo", () => {
    const existing = makeCheckin({
      rating: 3.5, note: "Briny", location: "Porto", tried_on: "2026-11-02", visibility: "private",
      photo_path: "user-1/old.jpg", thumb_path: "user-1/old_thumb.jpg", photo_url: "https://signed/old.jpg",
    });
    render(<CheckinForm productId="prod-1" existing={existing} />);
    expect(screen.getByText("3.5")).toBeInTheDocument();
    expect(screen.getByLabelText("Tasting notes")).toHaveValue("Briny");
    expect(screen.getByLabelText("Where")).toHaveValue("Porto");
    expect(screen.getByLabelText("When")).toHaveValue("2026-11-02");
    expect(screen.getByRole("button", { name: "🔒 Only me" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByAltText("Selected photo")).toHaveAttribute("src", "https://signed/old.jpg");
    expect(save()).toHaveTextContent("Save changes");
  });

  it("UI-2.3 saving without a rating shows a prompt and saves nothing", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" />);
    await user.click(save());
    expect(screen.getByText("Tap the stars to give it a rating.")).toBeInTheDocument();
    expect(sync.saveNewCheckin).not.toHaveBeenCalled();
    expect(sb.client.auth.getUser).not.toHaveBeenCalled();
  });

  it("UI-2.4 the audience toggle switches between Friends and Only me", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" />);
    await user.click(screen.getByRole("button", { name: "🔒 Only me" }));
    expect(screen.getByRole("button", { name: "🔒 Only me" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "👥 Friends" })).toHaveAttribute("aria-pressed", "false");
  });

  it("UI-2.5 offers camera and library pickers; a picked photo is previewed and can be removed", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" />);
    const camera = screen.getByLabelText(/Take a photo/);
    const library = screen.getByLabelText(/Choose from library/);
    expect(camera).toHaveAttribute("type", "file");
    expect(camera).toHaveAttribute("accept", "image/*");
    expect(camera).toHaveAttribute("capture", "environment");
    expect(library).toHaveAttribute("accept", "image/*");
    expect(library).not.toHaveAttribute("capture");

    await user.upload(library, jpeg());
    expect(screen.getByAltText("Selected photo")).toHaveAttribute("src", "blob:local-1");
    expect(screen.queryByLabelText(/Take a photo/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:local-1");
    expect(screen.queryByAltText("Selected photo")).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Take a photo/)).toBeInTheDocument();
  });
});

describe("saving a new check-in", () => {
  it("UI-2.6 shows 'Saving…' and disables the button while saving", async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    sync.saveNewCheckin.mockReturnValue(new Promise<void>((r) => (finish = r)));
    render(<CheckinForm productId="prod-1" />);
    await rateAndSave(user);
    const btn = screen.getByRole("button", { name: "Saving…" });
    expect(btn).toBeDisabled();
    finish();
    await waitFor(() => expect(router.push).toHaveBeenCalled());
  });

  it("UI-2.7 saves trimmed fields with a fresh id, then opens the new check-in", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" />);
    await user.click(screen.getByRole("button", { name: "4.5 stars" }));
    await user.type(screen.getByLabelText("Tasting notes"), "  Lovely  ");
    await user.type(screen.getByLabelText("Where"), "   ");
    await user.click(screen.getByRole("button", { name: "🔒 Only me" }));
    await user.click(save());
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/checkins/${UUIDS[0]}`));
    expect(router.refresh).toHaveBeenCalled();
    expect(sync.saveNewCheckin).toHaveBeenCalledWith(sb.client, "user-1", {
      id: UUIDS[0], productId: "prod-1", rating: 4.5, note: "Lovely", location: null,
      triedOn: "2026-12-16", visibility: "private", photo: null, thumb: null,
    });
  });

  it("UI-2.7 a photo is resized twice: a full copy and an 800px thumbnail", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" />);
    await user.upload(screen.getByLabelText(/Take a photo/), jpeg());
    await rateAndSave(user);
    await waitFor(() => expect(sync.saveNewCheckin).toHaveBeenCalled());
    expect(resizeImage).toHaveBeenCalledWith(expect.any(File));
    expect(resizeImage).toHaveBeenCalledWith(expect.any(File), 800, 0.75);
    const entry = sync.saveNewCheckin.mock.calls[0][2];
    expect(entry.photo).toBeInstanceOf(Blob);
    expect(entry.thumb).toBeInstanceOf(Blob);
  });

  it("UI-2.8 a signed-out user is told to sign in again", async () => {
    const user = userEvent.setup();
    sb.client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    render(<CheckinForm productId="prod-1" />);
    await rateAndSave(user);
    expect(await screen.findByText("You've been signed out. Sign in again.")).toBeInTheDocument();
    expect(sync.saveNewCheckin).not.toHaveBeenCalled();
  });

  it("UI-2.9 a server error is shown, uploaded photos are cleaned up, and the button comes back", async () => {
    const user = userEvent.setup();
    sync.saveNewCheckin.mockRejectedValue({ message: "duplicate key" });
    render(<CheckinForm productId="prod-1" />);
    await user.upload(screen.getByLabelText(/Take a photo/), jpeg());
    await rateAndSave(user);
    expect(await screen.findByText("duplicate key")).toBeInTheDocument();
    expect(sb.client.storage.from).toHaveBeenCalledWith("checkin-photos");
    expect(sb.bucket.remove).toHaveBeenCalledWith([`user-1/${UUIDS[0]}.jpg`, `user-1/${UUIDS[0]}_thumb.jpg`]);
    expect(save()).toBeEnabled();
    expect(db.queueCheckin).not.toHaveBeenCalled();
  });

  it("UI-2.9 an error without a message falls back to a generic one; no photo means no clean-up", async () => {
    const user = userEvent.setup();
    sync.saveNewCheckin.mockRejectedValue({});
    render(<CheckinForm productId="prod-1" />);
    await rateAndSave(user);
    expect(await screen.findByText("Something went wrong saving your check-in.")).toBeInTheDocument();
    expect(sb.bucket.remove).not.toHaveBeenCalled();
  });
});

describe("saving a new check-in offline", () => {
  it("UI-2.10 with no connection the check-in is queued on the phone and onQueued runs", async () => {
    const user = userEvent.setup();
    online = false;
    const onQueued = vi.fn();
    render(<CheckinForm productId="prod-1" tinLabel="Ortiz Sardines" onQueued={onQueued} />);
    await rateAndSave(user, "3 stars");
    await waitFor(() => expect(onQueued).toHaveBeenCalled());
    expect(sb.client.auth.getUser).not.toHaveBeenCalled();
    expect(db.queueCheckin).toHaveBeenCalledWith({
      id: UUIDS[0], productId: "prod-1", rating: 3, note: null, location: null, triedOn: "2026-12-16",
      visibility: "friends", photo: null, thumb: null, userId: "user-1", tinLabel: "Ortiz Sardines",
      savedAt: new Date(2026, 11, 16, 10, 0, 0).toISOString(),
    });
    expect(db.announceChange).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("UI-2.10 without onQueued it loads /offline?queued=1", async () => {
    const user = userEvent.setup();
    const loc = stubLocation(vi.stubGlobal);
    online = false;
    render(<CheckinForm productId="prod-1" />);
    await rateAndSave(user);
    await waitFor(() => expect(loc.href).toBe("/offline?queued=1"));
  });

  it("UI-2.10 a network failure while online (e.g. fetch TypeError) also queues the check-in", async () => {
    const user = userEvent.setup();
    sync.saveNewCheckin.mockRejectedValue(new TypeError("Failed to fetch"));
    const onQueued = vi.fn();
    render(<CheckinForm productId="prod-1" onQueued={onQueued} />);
    await user.upload(screen.getByLabelText(/Take a photo/), jpeg());
    await rateAndSave(user);
    await waitFor(() => expect(onQueued).toHaveBeenCalled());
    expect(db.queueCheckin).toHaveBeenCalled();
    // Nothing reached storage for certain, so nothing is removed.
    expect(sb.bucket.remove).not.toHaveBeenCalled();
  });

  it("UI-2.11 a network failure with no remembered user asks to sign in once online", async () => {
    const user = userEvent.setup();
    sync.saveNewCheckin.mockRejectedValue(new TypeError("Failed to fetch"));
    sync.sessionUserId.mockResolvedValue(null);
    render(<CheckinForm productId="prod-1" onQueued={vi.fn()} />);
    await rateAndSave(user);
    expect(
      await screen.findByText("You're offline. Sign in once while you're online so check-ins can be saved for later."),
    ).toBeInTheDocument();
    expect(db.queueCheckin).not.toHaveBeenCalled();
  });

  it("UI-2.12 a network failure where the browser can't store the check-in says so", async () => {
    const user = userEvent.setup();
    sync.saveNewCheckin.mockRejectedValue(new TypeError("Failed to fetch"));
    db.queueCheckin.mockRejectedValue(new Error("no indexedDB"));
    render(<CheckinForm productId="prod-1" onQueued={vi.fn()} />);
    await rateAndSave(user);
    expect(
      await screen.findByText("You're offline, and this browser can't save check-ins for later. Try again when you're back online."),
    ).toBeInTheDocument();
  });

  it("UI-2.11 when the phone reports offline with nobody known, the 'sign in once' message shows", async () => {
    const user = userEvent.setup();
    online = false;
    sync.sessionUserId.mockResolvedValue(null);
    render(<CheckinForm productId="prod-1" onQueued={vi.fn()} />);
    await rateAndSave(user);
    expect(
      await screen.findByText("You're offline. Sign in once while you're online so check-ins can be saved for later."),
    ).toBeInTheDocument();
  });

  it("UI-2.12 when the phone reports offline and storage fails, the 'browser can't save' message shows", async () => {
    const user = userEvent.setup();
    online = false;
    db.queueCheckin.mockRejectedValue(new Error("no indexedDB"));
    render(<CheckinForm productId="prod-1" onQueued={vi.fn()} />);
    await rateAndSave(user);
    expect(
      await screen.findByText("You're offline, and this browser can't save check-ins for later. Try again when you're back online."),
    ).toBeInTheDocument();
  });
});

describe("editing a check-in", () => {
  const withPhoto = () =>
    makeCheckin({
      id: "chk-9", rating: 3, note: "Old", location: "Home", tried_on: "2026-11-02",
      photo_path: "user-1/old.jpg", thumb_path: "user-1/old_thumb.jpg", photo_url: "https://signed/old.jpg",
    });

  it("UI-2.13 saving without touching the photo keeps it and updates the other fields", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" existing={withPhoto()} />);
    await user.clear(screen.getByLabelText("Tasting notes"));
    await user.type(screen.getByLabelText("Tasting notes"), " New note ");
    await rateAndSave(user, "5 stars");
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/checkins/chk-9"));
    expect(router.refresh).toHaveBeenCalled();
    expect(sb.client.from).toHaveBeenCalledWith("checkins");
    expect(sb.update.payload).toEqual({
      rating: 5, note: "New note", location: "Home", tried_on: "2026-11-02", visibility: "friends",
      photo_path: "user-1/old.jpg", thumb_path: "user-1/old_thumb.jpg",
    });
    expect(sb.update.eqArgs).toEqual(["id", "chk-9"]);
    expect(sb.bucket.upload).not.toHaveBeenCalled();
    expect(sb.bucket.remove).not.toHaveBeenCalled();
    expect(sync.saveNewCheckin).not.toHaveBeenCalled();
  });

  it("UI-2.13 a saved photo whose preview link failed to load is kept, not deleted", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" existing={{ ...withPhoto(), photo_url: null }} />);
    await rateAndSave(user, "4 stars");
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/checkins/chk-9"));
    expect(sb.update.payload).toMatchObject({ photo_path: "user-1/old.jpg", thumb_path: "user-1/old_thumb.jpg" });
    expect(sb.bucket.remove).not.toHaveBeenCalled();
  });

  it("UI-2.13 removing the photo clears both paths and deletes the stored files after saving", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" existing={withPhoto()} />);
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(save());
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(sb.update.payload).toMatchObject({ photo_path: null, thumb_path: null });
    expect(sb.bucket.remove).toHaveBeenCalledWith(["user-1/old.jpg", "user-1/old_thumb.jpg"]);
  });

  it("UI-2.13 replacing the photo uploads a new pair as JPEG, saves the new paths and deletes the old files", async () => {
    const user = userEvent.setup();
    render(<CheckinForm productId="prod-1" existing={withPhoto()} />);
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.upload(screen.getByLabelText(/Choose from library/), jpeg());
    await user.click(save());
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    const base = `user-1/${UUIDS[0]}`;
    expect(sb.bucket.upload).toHaveBeenCalledWith(`${base}.jpg`, expect.any(Blob), { contentType: "image/jpeg" });
    expect(sb.bucket.upload).toHaveBeenCalledWith(`${base}_thumb.jpg`, expect.any(Blob), { contentType: "image/jpeg" });
    expect(sb.update.payload).toMatchObject({ photo_path: `${base}.jpg`, thumb_path: `${base}_thumb.jpg` });
    expect(sb.bucket.remove).toHaveBeenCalledWith(["user-1/old.jpg", "user-1/old_thumb.jpg"]);
  });

  it("UI-2.14 a failed upload removes whatever was uploaded and shows the error", async () => {
    const user = userEvent.setup();
    sb.bucket.upload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: "Payload too large" } });
    render(<CheckinForm productId="prod-1" existing={makeCheckin()} />);
    await user.upload(screen.getByLabelText(/Take a photo/), jpeg());
    await user.click(save());
    expect(await screen.findByText("Payload too large")).toBeInTheDocument();
    const base = `user-1/${UUIDS[0]}`;
    expect(sb.bucket.remove).toHaveBeenCalledWith([`${base}.jpg`, `${base}_thumb.jpg`]);
    expect(sb.update.payload).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("UI-2.15 a failed update removes the newly uploaded photo and keeps the old one", async () => {
    const user = userEvent.setup();
    sb.update.result = { error: { message: "permission denied" } };
    render(<CheckinForm productId="prod-1" existing={withPhoto()} />);
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.upload(screen.getByLabelText(/Take a photo/), jpeg());
    await user.click(save());
    expect(await screen.findByText("permission denied")).toBeInTheDocument();
    const base = `user-1/${UUIDS[0]}`;
    expect(sb.bucket.remove).toHaveBeenCalledTimes(1);
    expect(sb.bucket.remove).toHaveBeenCalledWith([`${base}.jpg`, `${base}_thumb.jpg`]);
  });

  it("UI-2.16 edits need a connection: a network error shows the offline message and nothing is queued", async () => {
    const user = userEvent.setup();
    sb.client.auth.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthRetryableFetchError", message: "x" } });
    render(<CheckinForm productId="prod-1" existing={makeCheckin()} />);
    await user.click(save());
    expect(
      await screen.findByText("You're offline. Changes to a check-in need a connection, so try again when you're back online."),
    ).toBeInTheDocument();
    expect(db.queueCheckin).not.toHaveBeenCalled();
  });

  it("UI-2.8 editing while signed out asks to sign in again", async () => {
    const user = userEvent.setup();
    sb.client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    render(<CheckinForm productId="prod-1" existing={makeCheckin()} />);
    await user.click(save());
    expect(await screen.findByText("You've been signed out. Sign in again.")).toBeInTheDocument();
  });
});
