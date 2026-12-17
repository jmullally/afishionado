// @vitest-environment jsdom
// SPEC components §5 (CheckinCard, BadgeGrid) and §11 (BottomNav, PageHeader, Logo, NativeShell).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { makeCheckin, makeProduct } from "./fixtures";

const nav = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const native = vi.hoisted(() => ({ isNativeApp: vi.fn(() => false), handleBackButton: vi.fn(() => Promise.resolve()) }));
vi.mock("@/lib/native", () => native);

import { CheckinCard } from "@/components/CheckinCard";
import { BadgeGrid } from "@/components/BadgeGrid";
import { BottomNav } from "@/components/BottomNav";
import { PageHeader } from "@/components/PageHeader";
import { TinMark, Wordmark } from "@/components/Logo";
import { NativeShell } from "@/components/NativeShell";
import { ALL_BADGES } from "@/lib/badges";

describe("CheckinCard", () => {
  it("UI-5.1 links to the check-in and shows brand, tin, date and stars", () => {
    render(<CheckinCard checkin={makeCheckin({ rating: 3.5, tried_on: "2026-12-01" })} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/checkins/chk-1");
    expect(within(link).getByText("Ortiz")).toBeInTheDocument();
    expect(within(link).getByText("Sardines in Olive Oil")).toBeInTheDocument();
    expect(within(link).getByText("Dec 1, 2026")).toBeInTheDocument();
    expect(within(link).getByLabelText("3.5 out of 5")).toBeInTheDocument();
  });

  it("UI-5.2 shows the owner's initial and name only for friends' check-ins", () => {
    const { rerender } = render(<CheckinCard checkin={makeCheckin()} owner="maria" />);
    expect(screen.getByText("M")).toBeInTheDocument();
    expect(screen.getByText("maria")).toBeInTheDocument();
    rerender(<CheckinCard checkin={makeCheckin()} />);
    expect(screen.queryByText("maria")).not.toBeInTheDocument();
  });

  it("UI-5.3 shows the thumbnail, note and location when present", () => {
    const { container, rerender } = render(
      <CheckinCard checkin={makeCheckin({ thumb_url: "https://x/t.jpg", note: "Smoky", location: "Lisbon" })} />,
    );
    expect(container.querySelector("img")).toHaveAttribute("src", "https://x/t.jpg");
    expect(screen.getByText("Smoky")).toBeInTheDocument();
    expect(screen.getByText("📍 Lisbon")).toBeInTheDocument();
    rerender(<CheckinCard checkin={makeCheckin()} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByText(/📍/)).not.toBeInTheDocument();
  });

  it("UI-5.4 shows a toast count above zero, and a lock on the viewer's own private check-ins", () => {
    const { rerender } = render(<CheckinCard checkin={makeCheckin({ visibility: "private" })} toasts={3} />);
    expect(screen.getByText(/🥂 3/)).toBeInTheDocument();
    expect(screen.getByText(/🔒/)).toBeInTheDocument();
    rerender(<CheckinCard checkin={makeCheckin({ visibility: "private" })} owner="maria" toasts={0} />);
    expect(screen.queryByText(/🔒/)).not.toBeInTheDocument();
    expect(screen.queryByText(/🥂/)).not.toBeInTheDocument();
    rerender(<CheckinCard checkin={makeCheckin({ visibility: "friends" })} />);
    expect(screen.queryByText(/🔒/)).not.toBeInTheDocument();
  });
});

describe("BadgeGrid", () => {
  const [first, second] = ALL_BADGES;

  it("UI-5.5 shows only earned badges by default, and 'No badges yet.' when there are none", () => {
    const { rerender } = render(<BadgeGrid earned={[first]} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent(first.name);
    expect(items[0]).toHaveTextContent(first.description);
    expect(items[0]).toHaveAttribute("title", first.description);
    rerender(<BadgeGrid earned={[]} />);
    expect(screen.getByText("No badges yet.")).toBeInTheDocument();
  });

  it("UI-5.6 with showLocked lists every badge, greying out the ones not earned", () => {
    render(<BadgeGrid earned={[first]} showLocked />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(ALL_BADGES.length);
    expect(items[0].className).not.toContain("grayscale");
    expect(items[1]).toHaveTextContent(second.name);
    expect(items[1].className).toContain("grayscale");
    expect(items[1].className).toContain("opacity-50");
  });
});

describe("BottomNav", () => {
  beforeEach(() => {
    nav.pathname = "/";
  });

  it("UI-11.1 has Diary, Tins, the check-in button, Photos and Me, in that order", () => {
    render(<BottomNav />);
    const links = within(screen.getByRole("navigation")).getAllByRole("link");
    expect(links.map((l) => [l.getAttribute("href"), l.getAttribute("aria-label") ?? l.textContent])).toEqual([
      ["/", "Diary"],
      ["/tins", "Tins"],
      ["/checkin/new", "Check in a tin"],
      ["/photos", "Photos"],
      ["/me", "Me"],
    ]);
  });

  it.each([
    ["/", "Diary"],
    ["/tins", "Tins"],
    ["/tins/abc", "Tins"],
    ["/photos", "Photos"],
    ["/me", "Me"],
  ])("UI-11.2 at %s only the %s tab is active", (path, active) => {
    nav.pathname = path;
    render(<BottomNav />);
    for (const label of ["Diary", "Tins", "Photos", "Me"]) {
      const link = screen.getByRole("link", { name: label });
      expect(link.className.includes("text-sea"), label).toBe(label === active);
    }
  });

  it("UI-11.2 Diary is active only on exactly '/'", () => {
    nav.pathname = "/friends";
    render(<BottomNav />);
    for (const label of ["Diary", "Tins", "Photos", "Me"]) {
      expect(screen.getByRole("link", { name: label }).className).not.toContain("text-sea");
    }
  });
});

describe("PageHeader", () => {
  it("UI-11.3 shows the title as a heading, an optional Back link and an optional action", () => {
    const { rerender } = render(<PageHeader title="Tins" />);
    expect(screen.getByRole("heading", { level: 1, name: "Tins" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Back" })).not.toBeInTheDocument();
    rerender(<PageHeader title="Tin" back="/tins" action={<button>Edit</button>} />);
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/tins");
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });
});

describe("Logo", () => {
  it("UI-11.4 TinMark is a decorative svg; Wordmark reads 'afishionado'", () => {
    const { container } = render(
      <>
        <TinMark className="h-4 w-4" />
        <Wordmark />
      </>,
    );
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(2);
    svgs.forEach((s) => expect(s).toHaveAttribute("aria-hidden", "true"));
    expect(svgs[0]).toHaveAttribute("class", "h-4 w-4");
    expect(screen.getByText(/ionado/).textContent).toBe("afishionado");
  });
});

describe("NativeShell", () => {
  it("UI-11.5 renders nothing and hooks the back button only inside the native app", () => {
    const { container, unmount } = render(<NativeShell />);
    expect(container).toBeEmptyDOMElement();
    expect(native.handleBackButton).not.toHaveBeenCalled();
    unmount();
    native.isNativeApp.mockReturnValue(true);
    native.handleBackButton.mockReturnValue(Promise.reject(new Error("no plugin")));
    render(<NativeShell />);
    expect(native.handleBackButton).toHaveBeenCalledTimes(1);
  });
});

describe("TinRow (shared with §4)", () => {
  it("UI-4.9 shows brand, name and fish summary, linking to the tin by default", async () => {
    const { TinRow } = await import("@/components/TinRow");
    const p = makeProduct({ species: "tuna", subspecies: "albacore", packings: ["olive oil", "spicy"] });
    const { rerender } = render(<TinRow product={p} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/tins/prod-1");
    expect(link).toHaveTextContent("Ortiz");
    expect(link).toHaveTextContent("tuna (albacore) · olive oil, spicy");
    expect(link).not.toHaveTextContent("added by you");
    rerender(<TinRow product={{ ...p, status: "pending" }} href="/x" />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/x");
    expect(screen.getByRole("link")).toHaveTextContent("· added by you");
  });
});
