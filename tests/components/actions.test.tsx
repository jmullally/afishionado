// @vitest-environment jsdom
// SPEC components §6 (wishlist, toasts, reports, friends, invite link) and §7 (destructive actions).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { stubLocation } from "./fixtures";

const actions = vi.hoisted(() => ({
  toggleWishlist: vi.fn(),
  deleteCheckin: vi.fn(),
  deleteAccount: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/app/actions", () => actions);

const social = vi.hoisted(() => ({
  toggleToast: vi.fn(),
  reportCheckin: vi.fn(),
  addFriendByEmail: vi.fn(),
  addFriend: vi.fn(),
  removeFriend: vi.fn(),
  blockUser: vi.fn(),
  unblockUser: vi.fn(),
}));
vi.mock("@/app/social-actions", () => social);

const db = vi.hoisted(() => ({ clearEverything: vi.fn(), clearCatalog: vi.fn(), getPending: vi.fn() }));
vi.mock("@/lib/offline/db", () => db);

const native = vi.hoisted(() => ({ isNativeApp: vi.fn(() => false), nativeShareLink: vi.fn() }));
vi.mock("@/lib/native", () => native);

import { WishlistButton } from "@/components/WishlistButton";
import { ToastButton } from "@/components/ToastButton";
import { ReportButton } from "@/components/ReportButton";
import { AddFriendForm } from "@/components/AddFriendForm";
import { FriendActions } from "@/components/FriendActions";
import { InviteLink } from "@/components/InviteLink";
import { DeleteCheckinButton } from "@/components/DeleteCheckinButton";
import { DeleteAccountButton } from "@/components/DeleteAccountButton";
import { SignOutButton } from "@/components/SignOutButton";

/** Puts share/clipboard on the navigator for one test; removed again in afterEach. */
function setNavigator(props: Record<string, unknown>) {
  for (const [k, value] of Object.entries(props)) Object.defineProperty(navigator, k, { value, configurable: true, writable: true });
}

// Actions that stay pending for the length of one test. React entangles async transitions, so they are
// all settled after each test; otherwise a pending one would hold later tests' transitions open.
const held: (() => void)[] = [];
const never = () => new Promise<undefined>((r) => held.push(() => r(undefined)));

beforeEach(() => {
  for (const f of [...Object.values(actions), ...Object.values(social), ...Object.values(db)]) f.mockReset();
  native.isNativeApp.mockReset().mockReturnValue(false);
  native.nativeShareLink.mockReset();
});

afterEach(async () => {
  await act(async () => held.splice(0).forEach((r) => r()));
  for (const k of ["share", "clipboard"]) delete (navigator as unknown as Record<string, unknown>)[k];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("WishlistButton", () => {
  it("UI-6.1 shows the saved state with a filled or empty star", () => {
    const { rerender } = render(<WishlistButton productId="p1" saved={false} />);
    expect(screen.getByRole("button")).toHaveTextContent("☆ Want to try");
    rerender(<WishlistButton productId="p1" saved />);
    expect(screen.getByRole("button")).toHaveTextContent("★ Want to try");
  });

  it("UI-6.1 a tap flips the star at once and sends the state it had before the tap", async () => {
    const user = userEvent.setup();
    actions.toggleWishlist.mockReturnValue(never());
    render(<WishlistButton productId="p1" saved={false} />);
    await user.click(screen.getByRole("button"));
    expect(screen.getByRole("button")).toHaveTextContent("★ Want to try");
    expect(actions.toggleWishlist).toHaveBeenCalledWith("p1", false);
  });
});

describe("ToastButton", () => {
  it("UI-6.2 shows Toast/Toasted with aria-pressed and a count above zero", () => {
    const { rerender } = render(<ToastButton checkinId="c1" toasted={false} count={0} />);
    expect(screen.getByRole("button")).toHaveTextContent(/^🥂 Toast$/);
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "false");
    rerender(<ToastButton checkinId="c1" toasted count={4} />);
    expect(screen.getByRole("button")).toHaveTextContent("🥂 Toasted· 4");
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true");
  });

  it("UI-6.2 a tap toggles the toast and count at once and sends the previous state", async () => {
    const user = userEvent.setup();
    social.toggleToast.mockReturnValue(never());
    render(<ToastButton checkinId="c1" toasted={false} count={2} />);
    await user.click(screen.getByRole("button"));
    expect(screen.getByRole("button")).toHaveTextContent("🥂 Toasted· 3");
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true");
    expect(social.toggleToast).toHaveBeenCalledWith("c1", false);
  });

  it("UI-6.2 un-toasting lowers the count", async () => {
    const user = userEvent.setup();
    social.toggleToast.mockReturnValue(never());
    render(<ToastButton checkinId="c1" toasted count={1} />);
    await user.click(screen.getByRole("button"));
    expect(screen.getByRole("button")).toHaveTextContent(/^🥂 Toast$/);
    expect(social.toggleToast).toHaveBeenCalledWith("c1", true);
  });
});

describe("ReportButton", () => {
  it("UI-6.3 asks for an optional reason, reports, and thanks the user", async () => {
    const user = userEvent.setup();
    const prompt = vi.fn(() => "spam");
    vi.stubGlobal("prompt", prompt);
    social.reportCheckin.mockResolvedValue(undefined);
    render(<ReportButton checkinId="c1" userId="u2" />);
    await user.click(screen.getByRole("button", { name: "Report this check-in" }));
    expect(prompt).toHaveBeenCalledWith("What's wrong with this check-in? (optional)");
    expect(social.reportCheckin).toHaveBeenCalledWith("c1", "u2", "spam");
    expect(await screen.findByText("Thanks, we'll take a look.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("UI-6.3 an empty reason still reports; cancelling the prompt does nothing", async () => {
    const user = userEvent.setup();
    const prompt = vi.fn<() => string | null>(() => null);
    vi.stubGlobal("prompt", prompt);
    render(<ReportButton checkinId="c1" userId="u2" />);
    await user.click(screen.getByRole("button"));
    expect(social.reportCheckin).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Report this check-in" })).toBeInTheDocument();
    prompt.mockReturnValue("");
    await user.click(screen.getByRole("button"));
    expect(social.reportCheckin).toHaveBeenCalledWith("c1", "u2", "");
  });
});

describe("AddFriendForm", () => {
  it("UI-6.4 sends the email to addFriendByEmail and shows the result", async () => {
    const user = userEvent.setup();
    let finish!: (v: unknown) => void;
    social.addFriendByEmail.mockReturnValueOnce(new Promise((r) => (finish = r)));
    render(<AddFriendForm />);
    const input = screen.getByPlaceholderText("Friend's email");
    expect(input).toHaveAttribute("type", "email");
    expect(input).toBeRequired();
    await user.type(input, "bo@x.co");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "…" })).toBeDisabled());
    expect((social.addFriendByEmail.mock.calls[0][1] as FormData).get("email")).toBe("bo@x.co");
    await act(async () => finish({ sent: "Bo" }));
    expect(await screen.findByText("Friend request sent to Bo.")).toBeInTheDocument();
  });

  it("UI-6.4 shows the error from the action", async () => {
    const user = userEvent.setup();
    social.addFriendByEmail.mockResolvedValue({ error: "No one with that email uses afishionado yet." });
    render(<AddFriendForm />);
    await user.type(screen.getByPlaceholderText("Friend's email"), "x@y.co");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("No one with that email uses afishionado yet.")).toBeInTheDocument();
  });
});

describe("FriendActions", () => {
  const labels = () => screen.queryAllByRole("button").map((b) => b.textContent);

  it("UI-6.5 shows nothing on your own profile", () => {
    const { container } = render(<FriendActions userId="u2" relationship="self" />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ["blocked", ["Unblock"]],
    ["none", ["Add friend", "Block"]],
    ["received", ["Accept", "Decline", "Block"]],
    ["sent", ["Request sent · Cancel", "Block"]],
    ["friends", ["Friends ✓ · Unfriend", "Block"]],
  ] as const)("UI-6.5 relationship %s shows %j", (relationship, expected) => {
    render(<FriendActions userId="u2" relationship={relationship} />);
    expect(labels()).toEqual(expected);
  });

  it.each([
    ["none", "Add friend", "addFriend"],
    ["received", "Accept", "addFriend"],
    ["received", "Decline", "removeFriend"],
    ["sent", "Request sent · Cancel", "removeFriend"],
    ["friends", "Friends ✓ · Unfriend", "removeFriend"],
    ["friends", "Block", "blockUser"],
    ["blocked", "Unblock", "unblockUser"],
  ] as const)("UI-6.5 (%s) %s calls %s for that user", async (relationship, button, action) => {
    const user = userEvent.setup();
    social[action].mockResolvedValue(undefined);
    render(<FriendActions userId="u2" relationship={relationship} />);
    await user.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(social[action]).toHaveBeenCalled());
    expect(social[action].mock.calls[0][0]).toBe("u2");
  });
});

describe("InviteLink", () => {
  const URL_ = "https://afishionado.app/invite/abc";
  const data = { title: "Add me on afishionado", text: "I'm logging tinned fish on afishionado. Add me as a friend:", url: URL_ };

  it("UI-6.6 shows the link and shares it with the system share sheet", async () => {
    const user = userEvent.setup();
    const share = vi.fn().mockResolvedValue(undefined);
    setNavigator({ share, clipboard: { writeText: vi.fn() } });
    render(<InviteLink url={URL_} />);
    expect(screen.getByText(URL_)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Share my invite link" }));
    expect(share).toHaveBeenCalledWith(data);
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  });

  it("UI-6.6 in the native app it uses the native share sheet", async () => {
    const user = userEvent.setup();
    native.isNativeApp.mockReturnValue(true);
    native.nativeShareLink.mockResolvedValue(undefined);
    render(<InviteLink url={URL_} />);
    await user.click(screen.getByRole("button"));
    expect(native.nativeShareLink).toHaveBeenCalledWith(data);
  });

  it("UI-6.6 dismissing the share sheet does nothing more", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn();
    const share = vi.fn().mockRejectedValue(new DOMException("cancelled", "AbortError"));
    setNavigator({ share, clipboard: { writeText } });
    render(<InviteLink url={URL_} />);
    await user.click(screen.getByRole("button"));
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByRole("button")).toHaveTextContent("Share my invite link");
  });

  it("UI-6.6 without sharing (or when it fails) the link is copied and 'Link copied' shows for 2 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const writeText = vi.fn().mockResolvedValue(undefined);
    native.isNativeApp.mockReturnValue(true);
    native.nativeShareLink.mockRejectedValue(new Error("plugin missing"));
    const share = vi.fn().mockRejectedValue(new Error("NotAllowedError"));
    setNavigator({ share, clipboard: { writeText } });
    render(<InviteLink url={URL_} />);
    await act(async () => screen.getByRole("button").click());
    expect(writeText).toHaveBeenCalledWith(URL_);
    expect(screen.getByRole("button")).toHaveTextContent("Link copied");
    act(() => vi.advanceTimersByTime(1999));
    expect(screen.getByRole("button")).toHaveTextContent("Link copied");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("button")).toHaveTextContent("Share my invite link");
  });

  it("UI-6.6 with no share API at all it copies the link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ share: undefined, clipboard: { writeText } });
    render(<InviteLink url={URL_} />);
    await act(async () => screen.getByRole("button").click());
    expect(writeText).toHaveBeenCalledWith(URL_);
  });
});

describe("DeleteCheckinButton", () => {
  it("UI-7.1 asks for confirmation; cancelling deletes nothing", async () => {
    const user = userEvent.setup();
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    render(<DeleteCheckinButton id="c1" />);
    await user.click(screen.getByRole("button", { name: "Delete check-in" }));
    expect(confirm).toHaveBeenCalledWith("Delete this check-in and its photo? This can't be undone.");
    expect(actions.deleteCheckin).not.toHaveBeenCalled();
  });

  it("UI-7.1 confirming deletes the check-in and shows 'Deleting…'", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("confirm", () => true);
    actions.deleteCheckin.mockReturnValue(never());
    render(<DeleteCheckinButton id="c1" />);
    await user.click(screen.getByRole("button", { name: "Delete check-in" }));
    expect(actions.deleteCheckin).toHaveBeenCalledWith("c1");
    expect(await screen.findByRole("button", { name: "Deleting…" })).toBeDisabled();
  });
});

describe("DeleteAccountButton", () => {
  async function open(user: ReturnType<typeof userEvent.setup>) {
    render(<DeleteAccountButton />);
    await user.click(screen.getByRole("button", { name: "Delete my account" }));
  }
  const confirmBox = () => screen.getByLabelText(/Type DELETE to confirm/);
  const forever = () => screen.getByRole("button", { name: /Delete forever|Deleting…/ });

  it("UI-7.2 opens a warning panel; Cancel closes it", async () => {
    const user = userEvent.setup();
    await open(user);
    expect(screen.getByRole("heading", { name: "Delete your account?" })).toBeInTheDocument();
    expect(screen.getByText(/This permanently deletes your check-ins, photos, want-to-try list and friends\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Delete my account" })).toBeInTheDocument();
    expect(actions.deleteAccount).not.toHaveBeenCalled();
  });

  it("UI-7.2 'Delete forever' is enabled only once DELETE is typed (any case, spaces ignored)", async () => {
    const user = userEvent.setup();
    await open(user);
    expect(forever()).toBeDisabled();
    await user.type(confirmBox(), "DELET");
    expect(forever()).toBeDisabled();
    await user.clear(confirmBox());
    await user.type(confirmBox(), "  delete ");
    expect(forever()).toBeEnabled();
  });

  it("UI-7.2 an error from the server is shown and nothing is cleared", async () => {
    const user = userEvent.setup();
    actions.deleteAccount.mockResolvedValue({ error: "Couldn't delete your account. Try again." });
    await open(user);
    await user.type(confirmBox(), "DELETE");
    await user.click(forever());
    expect(await screen.findByText("Couldn't delete your account. Try again.")).toBeInTheDocument();
    expect(db.clearEverything).not.toHaveBeenCalled();
    expect(forever()).toBeEnabled();
  });

  it("UI-7.2 on success clears offline data (even if that fails) and loads /login?deleted=1", async () => {
    const user = userEvent.setup();
    const loc = stubLocation(vi.stubGlobal);
    let finish!: (v: unknown) => void;
    actions.deleteAccount.mockReturnValue(new Promise((r) => (finish = r)));
    db.clearEverything.mockRejectedValue(new Error("no indexedDB"));
    await open(user);
    await user.type(confirmBox(), "DELETE");
    await user.click(forever());
    expect(forever()).toHaveTextContent("Deleting…");
    expect(forever()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await act(async () => finish({}));
    await waitFor(() => expect(loc.href).toBe("/login?deleted=1"));
    expect(db.clearEverything).toHaveBeenCalled();
  });
});

describe("SignOutButton", () => {
  const signOutBtn = () => screen.getByRole("button", { name: "Sign out" });

  it("UI-7.3 with nothing waiting, clears the offline catalog and signs out without asking", async () => {
    const user = userEvent.setup();
    const confirm = vi.fn();
    vi.stubGlobal("confirm", confirm);
    db.getPending.mockResolvedValue([]);
    render(<SignOutButton />);
    await user.click(signOutBtn());
    await waitFor(() => expect(actions.signOut).toHaveBeenCalled());
    expect(confirm).not.toHaveBeenCalled();
    expect(db.clearCatalog).toHaveBeenCalled();
  });

  it.each([
    [1, "1 check-in hasn't uploaded yet. It stays on this phone and uploads next time you sign in here. Sign out anyway?"],
    [3, "3 check-ins haven't uploaded yet. It stays on this phone and uploads next time you sign in here. Sign out anyway?"],
  ])("UI-7.3 with %i check-in(s) waiting it asks first; declining keeps you signed in", async (n, text) => {
    const user = userEvent.setup();
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    db.getPending.mockResolvedValue(Array.from({ length: n }, (_, i) => ({ id: String(i) })));
    render(<SignOutButton />);
    await user.click(signOutBtn());
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(text));
    expect(actions.signOut).not.toHaveBeenCalled();
    expect(db.clearCatalog).not.toHaveBeenCalled();
  });

  it("UI-7.3 accepting signs out after clearing the catalog", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("confirm", () => true);
    db.getPending.mockResolvedValue([{ id: "1" }]);
    render(<SignOutButton />);
    await user.click(signOutBtn());
    await waitFor(() => expect(actions.signOut).toHaveBeenCalled());
    expect(db.clearCatalog).toHaveBeenCalled();
  });

  it("UI-7.3 a browser without offline storage still signs out", async () => {
    const user = userEvent.setup();
    db.getPending.mockRejectedValue(new Error("no indexedDB"));
    render(<SignOutButton />);
    await user.click(signOutBtn());
    await waitFor(() => expect(actions.signOut).toHaveBeenCalled());
  });
});
