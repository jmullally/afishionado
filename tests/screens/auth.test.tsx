// @vitest-environment jsdom
// SPEC screens §1.2 (signed-in screens require a user)
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import DiaryPage from "@/app/(app)/page";
import NewCheckinPage from "@/app/(app)/checkin/new/page";
import CheckinPage from "@/app/(app)/checkins/[id]/page";
import EditCheckinPage from "@/app/(app)/checkins/[id]/edit/page";
import FriendsPage from "@/app/(app)/friends/page";
import MePage from "@/app/(app)/me/page";
import PhotosPage from "@/app/(app)/photos/page";
import ScanPage from "@/app/(app)/scan/[code]/page";
import LinkBarcodePage from "@/app/(app)/scan/[code]/link/page";
import TinPage from "@/app/(app)/tins/[id]/page";
import NewTinPage from "@/app/(app)/tins/new/page";
import ProfilePage from "@/app/(app)/u/[id]/page";
import WishlistPage from "@/app/(app)/wishlist/page";
import { props, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
vi.mock("@/app/actions", async () => (await import("./helpers/stubs")).actionsModule("linkBarcode"));
vi.mock("@/app/social-actions", async () =>
  (await import("./helpers/stubs")).actionsModule("setDefaultVisibility", "shareAllCheckins", "updateDisplayName", "addFriend", "removeFriend", "blockUser", "unblockUser"),
);
vi.mock("@/lib/barcode", async (orig) => ({ ...(await orig<typeof import("@/lib/barcode")>()), lookupOpenFoodFacts: async () => null }));

const pages: [string, ReactNode][] = [
  ["/", <DiaryPage key="a" {...props()} />],
  ["/?view=friends", <DiaryPage key="b" {...props({}, { view: "friends" })} />],
  ["/tins/[id]", <TinPage key="c" {...props({ id: "p1" })} />],
  ["/tins/new", <NewTinPage key="d" {...props()} />],
  ["/checkin/new?product=", <NewCheckinPage key="e" {...props({}, { product: "p1" })} />],
  ["/checkins/[id]", <CheckinPage key="f" {...props({ id: "c1" })} />],
  ["/checkins/[id]/edit", <EditCheckinPage key="g" {...props({ id: "c1" })} />],
  ["/scan/[code]", <ScanPage key="h" {...props({ code: "12345678" })} />],
  ["/scan/[code]/link", <LinkBarcodePage key="i" {...props({ code: "12345678" }, { product: "p1" })} />],
  ["/photos", <PhotosPage key="j" />],
  ["/wishlist", <WishlistPage key="k" />],
  ["/me", <MePage key="l" />],
  ["/friends", <FriendsPage key="m" />],
  ["/u/[id]", <ProfilePage key="n" {...props({ id: "ann" })} />],
];

describe("SCR-1.2 signed-in screens", () => {
  it.each(pages)("SCR-1.2 %s redirects a signed-out visitor to /login", async (_path, page) => {
    setClient({ user: null });
    await expect(renderServer(page)).rejects.toMatchObject({ digest: "NEXT_REDIRECT:/login" });
  });
});
