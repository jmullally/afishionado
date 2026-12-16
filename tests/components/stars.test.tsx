// @vitest-environment jsdom
// SPEC components §1 — StarInput and Stars.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { StarInput } from "@/components/StarInput";
import { Stars } from "@/components/Stars";

function Controlled({ initial = 0, spy }: { initial?: number; spy?: (v: number) => void }) {
  const [v, setV] = useState(initial);
  return (
    <StarInput
      value={v}
      onChange={(n) => {
        spy?.(n);
        setV(n);
      }}
    />
  );
}

const overlays = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>("[role=radiogroup] > span > span.absolute")).map((s) => s.style.width);

describe("StarInput", () => {
  it("UI-1.1 renders a radiogroup labelled Rating with ten half-star buttons", () => {
    render(<StarInput value={0} onChange={() => {}} />);
    const group = screen.getByRole("radiogroup", { name: "Rating" });
    const buttons = Array.from(group.querySelectorAll("button"));
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "0.5 stars", "1 stars", "1.5 stars", "2 stars", "2.5 stars", "3 stars", "3.5 stars", "4 stars", "4.5 stars", "5 stars",
    ]);
    buttons.forEach((b) => expect(b).toHaveAttribute("type", "button"));
  });

  it("UI-1.2 clicking the left half of star n gives n-0.5, the right half gives n", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<StarInput value={0} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "3.5 stars" }));
    await user.click(screen.getByRole("button", { name: "4 stars" }));
    await user.click(screen.getByRole("button", { name: "0.5 stars" }));
    await user.click(screen.getByRole("button", { name: "5 stars" }));
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([3.5, 4, 0.5, 5]);
  });

  it("UI-1.3 the half-star buttons can be reached with Tab and chosen with Enter or Space", async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    render(<Controlled spy={spy} />);
    await user.tab();
    expect(screen.getByRole("button", { name: "0.5 stars" })).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(screen.getByRole("button", { name: "1.5 stars" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(spy).toHaveBeenLastCalledWith(1.5);
    await user.tab();
    await user.keyboard(" ");
    expect(spy).toHaveBeenLastCalledWith(2);
    expect(screen.getByText("2.0")).toBeInTheDocument();
  });

  it("UI-1.4 shows the value with one decimal, or a dash when there is no rating", () => {
    const { rerender } = render(<StarInput value={0} onChange={() => {}} />);
    expect(screen.getByText("–")).toBeInTheDocument();
    rerender(<StarInput value={3.5} onChange={() => {}} />);
    expect(screen.getByText("3.5")).toBeInTheDocument();
    rerender(<StarInput value={5} onChange={() => {}} />);
    expect(screen.getByText("5.0")).toBeInTheDocument();
  });

  it("UI-1.5 fills whole stars, a half star, and leaves the rest empty", () => {
    const { container, rerender } = render(<StarInput value={2.5} onChange={() => {}} />);
    expect(overlays(container)).toEqual(["100%", "100%", "50%", "0%", "0%"]);
    rerender(<StarInput value={0} onChange={() => {}} />);
    expect(overlays(container)).toEqual(["0%", "0%", "0%", "0%", "0%"]);
    rerender(<StarInput value={5} onChange={() => {}} />);
    expect(overlays(container)).toEqual(["100%", "100%", "100%", "100%", "100%"]);
  });
});

describe("Stars", () => {
  it("UI-1.6 is labelled '<rating> out of 5' with a proportional, clamped, hidden overlay", () => {
    const { container, rerender } = render(<Stars rating={3.5} />);
    const wrap = screen.getByLabelText("3.5 out of 5");
    const overlay = container.querySelector<HTMLElement>("[aria-hidden=true]")!;
    expect(wrap).toContainElement(overlay);
    expect(overlay.style.width).toBe("70%");
    expect(wrap.className).toContain("text-base");
    rerender(<Stars rating={7} size="text-xs" />);
    expect(container.querySelector<HTMLElement>("[aria-hidden=true]")!.style.width).toBe("100%");
    expect(screen.getByLabelText("7 out of 5").className).toContain("text-xs");
    rerender(<Stars rating={-1} />);
    expect(container.querySelector<HTMLElement>("[aria-hidden=true]")!.style.width).toBe("0%");
  });
});
