// @vitest-environment jsdom
// SPEC screens §1 (layouts, loading), §2 (public pages: welcome, login, setup, privacy, terms)
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import RootLayout, { metadata as rootMetadata, viewport } from "@/app/layout";
import AppLayout from "@/app/(app)/layout";
import Loading from "@/app/(app)/loading";
import LegalLayout from "@/app/(legal)/layout";
import PrivacyPage, { metadata as privacyMetadata } from "@/app/(legal)/privacy/page";
import TermsPage, { metadata as termsMetadata } from "@/app/(legal)/terms/page";
import LoginPage, { metadata as loginMetadata } from "@/app/login/page";
import SetupPage from "@/app/setup/page";
import WelcomePage, { metadata as welcomeMetadata } from "@/app/welcome/page";
import { hrefOf, hrefs, renderServer, toHtml } from "./helpers/render";

vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
vi.mock("next/font/google", () => ({
  Fraunces: () => ({ variable: "font-display-var" }),
  Inter: () => ({ variable: "font-body-var" }),
}));
vi.mock("@vercel/analytics/next", async () => (await import("./helpers/stubs")).stubModule("Analytics"));
vi.mock("@/components/NativeShell", async () => (await import("./helpers/stubs")).stubModule("NativeShell"));
vi.mock("@/components/BottomNav", async () => (await import("./helpers/stubs")).stubModule("BottomNav"));
vi.mock("@/components/OfflineSync", async () => (await import("./helpers/stubs")).stubModule("OfflineSync"));
vi.mock("@/components/LoginForm", async () => (await import("./helpers/stubs")).stubModule("LoginForm"));

// The layouts' props type also carries `params`; only children matter here.
type AnyLayout = (p: { children: React.ReactNode }) => React.ReactNode;

describe("SCR-1 layouts and loading", () => {
  it("SCR-1.1 root layout: English document with fonts, analytics and the native shell around the page", async () => {
    const html = await toHtml((RootLayout as unknown as AnyLayout)({ children: <p>page body</p> }));
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.documentElement.getAttribute("lang")).toBe("en");
    expect(doc.documentElement.className).toContain("font-display-var");
    expect(doc.documentElement.className).toContain("font-body-var");
    expect(doc.body.textContent).toContain("page body");
    expect(doc.querySelector('[data-testid="stub-Analytics"]')).not.toBeNull();
    expect(doc.querySelector('[data-testid="stub-NativeShell"]')).not.toBeNull();
  });

  it("SCR-1.1 root metadata: default title, description, home-screen app title, icons, theme colour", () => {
    expect(rootMetadata.title).toBe("afishionado");
    expect(rootMetadata.description).toBe("Log, rate and remember every tin of fish you try.");
    expect(rootMetadata.metadataBase?.toString()).toBe("https://afishionado.app/");
    expect(rootMetadata.appleWebApp).toMatchObject({ capable: true, title: "afishionado" });
    expect(JSON.stringify(rootMetadata.icons)).toContain("/icons/apple-touch-icon.png");
    expect(viewport).toMatchObject({ themeColor: "#f6f1e7", viewportFit: "cover" });
  });

  it("SCR-1.3 / OFF-5.9 signed-in screens sit in a main column with offline sync, plus the bottom tab bar", async () => {
    await renderServer((AppLayout as unknown as AnyLayout)({ children: <p>screen</p> }));
    const main = document.querySelector("main")!;
    expect(main.textContent).toContain("screen");
    expect(main.querySelector('[data-testid="stub-OfflineSync"]')).not.toBeNull();
    const nav = screen.getByTestId("stub-BottomNav");
    expect(main.contains(nav)).toBe(false);
  });

  it("SCR-1.4 loading skeleton is marked busy", async () => {
    await renderServer(<Loading />);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});

describe("SCR-2 public pages", () => {
  it("SCR-2.1 welcome: headline, sign-up and sign-in calls to action, policy links", async () => {
    await renderServer(<WelcomePage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("A tasting diary for tinned fish.");
    const links = hrefs();
    expect(links.filter((h) => h === "/login?mode=signup")).toHaveLength(2);
    expect(hrefOf("I have an account")).toBe("/login");
    expect(links.filter((h) => h === "/login").length).toBeGreaterThanOrEqual(3);
    expect(hrefOf("Privacy")).toBe("/privacy");
    expect(hrefOf("Terms")).toBe("/terms");
    for (const t of ["Rate in half-stars", "Photos worth sharing", "A want-to-try list", "Know your taste"])
      expect(screen.getByRole("heading", { level: 3, name: t })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 }).slice(4).map((h) => h.textContent)).toEqual([
      "Open a tin",
      "Find it or add it",
      "Log it",
    ]);
  });

  it("SCR-2.1 welcome metadata", () => {
    expect(welcomeMetadata.title).toBe("afishionado · A tasting diary for tinned fish");
    expect(welcomeMetadata.alternates).toEqual({ canonical: "/" });
    expect(welcomeMetadata.openGraph).toBeUndefined();
    expect(welcomeMetadata.twitter).toEqual({ card: "summary_large_image" });
  });

  it("SCR-2.2 login renders the login form; metadata", async () => {
    await renderServer(<LoginPage />);
    expect(screen.getByTestId("stub-LoginForm")).toBeInTheDocument();
    expect(loginMetadata.title).toBe("Sign in · afishionado");
    expect(loginMetadata.alternates).toEqual({ canonical: "/login" });
  });

  it("SCR-2.3 setup explains how to configure Supabase", async () => {
    await renderServer(<SetupPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Almost there");
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(document.body.textContent).toContain(".env.local");
  });

  it("SCR-2.4 legal layout: home and sign-in links in the header, policy links and contact email in the footer", async () => {
    await renderServer((LegalLayout as unknown as AnyLayout)({ children: <p>policy</p> }));
    expect(hrefOf("afishionado home")).toBe("/");
    expect(hrefOf("Sign in")).toBe("/login");
    expect(hrefOf("Privacy")).toBe("/privacy");
    expect(hrefOf("Terms")).toBe("/terms");
    expect(hrefOf("hello@afishionado.app")).toBe("mailto:hello@afishionado.app");
    expect(document.querySelector("main")?.textContent).toBe("policy");
  });

  it("SCR-2.5 privacy policy: heading, date, sections, cross-link and contact; metadata", async () => {
    await renderServer(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Privacy policy");
    expect(screen.getByText(/^Last updated /)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "What we store",
      "Who can see it",
      "Where it's kept",
      "Cookies and storage on your device",
      "Deleting your data",
      "Children",
      "Changes",
      "Contact",
    ]);
    expect(hrefOf("terms of use")).toBe("/terms");
    expect(hrefs()).toContain("mailto:hello@afishionado.app");
    expect(privacyMetadata).toMatchObject({ title: "Privacy policy · afishionado", alternates: { canonical: "/privacy" } });
  });

  it("SCR-2.6 terms of use: heading, date, sections, cross-link and contact; metadata", async () => {
    await renderServer(<TermsPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Terms of use");
    expect(screen.getByText(/^Last updated /)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Your account",
      "Your content",
      "Fair use",
      "No guarantees",
      "Changes and ending",
      "Contact",
    ]);
    expect(screen.getByText("You need to be at least 13 to use afishionado.")).toBeInTheDocument();
    expect(hrefOf("privacy policy")).toBe("/privacy");
    expect(hrefOf("hello@afishionado.app")).toBe("mailto:hello@afishionado.app");
    expect(termsMetadata).toMatchObject({ title: "Terms of use · afishionado", alternates: { canonical: "/terms" } });
  });
});
