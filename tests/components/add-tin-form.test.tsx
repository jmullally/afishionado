// @vitest-environment jsdom
// SPEC components §3 — AddTinForm.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const actions = vi.hoisted(() => ({ addTin: vi.fn() }));
vi.mock("@/app/actions", () => actions);

import { AddTinForm } from "@/components/AddTinForm";
import { PACKINGS, SPECIES, SUBSPECIES } from "@/lib/types";

const blank = { name: "", brand: "", sizeG: "", barcode: "" };

beforeEach(() => {
  actions.addTin.mockReset();
  actions.addTin.mockResolvedValue({});
});

const fish = () => screen.getByLabelText("Fish") as HTMLSelectElement;
const kind = () => screen.getByLabelText(/Kind/) as HTMLSelectElement;
const optionValues = (s: HTMLSelectElement) => Array.from(s.options).map((o) => o.value);

describe("AddTinForm", () => {
  it("UI-3.1 has brand (with suggestions), tin name, fish, kind, packed-in and size fields", () => {
    render(<AddTinForm brands={["Ortiz", "Matiz"]} defaults={{ name: "Bonito", brand: "Ortiz", sizeG: "112", barcode: "" }} />);
    const brand = screen.getByLabelText("Brand");
    expect(brand).toBeRequired();
    expect(brand).toHaveValue("Ortiz");
    expect(brand).toHaveAttribute("list", "brand-list");
    const list = document.getElementById("brand-list")!;
    expect(Array.from(list.querySelectorAll("option")).map((o) => o.value)).toEqual(["Ortiz", "Matiz"]);
    expect(screen.getByLabelText("Tin name")).toBeRequired();
    expect(screen.getByLabelText("Tin name")).toHaveValue("Bonito");
    expect(fish()).toBeRequired();
    expect(optionValues(fish())).toEqual(["", ...SPECIES]);
    expect(fish().options[0]).toBeDisabled();
    expect(fish().options[0].textContent).toBe("Choose…");
    expect(fish()).toHaveValue("");
    const size = screen.getByLabelText(/Size/);
    expect(size).toHaveAttribute("type", "number");
    expect(size).toHaveAttribute("min", "1");
    expect(size).toHaveValue(112);
    const packed = screen.getByRole("group", { name: /Packed in/ });
    expect(within(packed).getAllByRole("checkbox").map((c) => (c as HTMLInputElement).value)).toEqual([...PACKINGS]);
    expect(screen.getByRole("button", { name: "Add tin and check in" })).toBeEnabled();
  });

  it("UI-3.2 the kind list is disabled until a fish with kinds is chosen", async () => {
    const user = userEvent.setup();
    render(<AddTinForm brands={[]} defaults={blank} />);
    expect(kind()).toBeDisabled();
    expect(kind().options[0].textContent).toBe("—");

    await user.selectOptions(fish(), "tuna");
    expect(kind()).toBeEnabled();
    expect(optionValues(kind())).toEqual(["", ...SUBSPECIES.tuna]);
    expect(kind().options[0].textContent).toBe("Not sure");

    await user.selectOptions(fish(), "cockles");
    expect(kind()).toBeDisabled();
    expect(optionValues(kind())).toEqual([""]);
  });

  it("UI-3.2 changing the fish resets the chosen kind", async () => {
    const user = userEvent.setup();
    render(<AddTinForm brands={[]} defaults={blank} />);
    await user.selectOptions(fish(), "tuna");
    await user.selectOptions(kind(), "albacore");
    expect(kind()).toHaveValue("albacore");
    await user.selectOptions(fish(), "salmon");
    expect(kind()).toHaveValue("");
    expect(optionValues(kind())).toEqual(["", ...SUBSPECIES.salmon]);
  });

  it("UI-3.3 packed-in options toggle independently (multi-select)", async () => {
    const user = userEvent.setup();
    render(<AddTinForm brands={[]} defaults={blank} />);
    const oil = screen.getByRole("checkbox", { name: "olive oil" });
    const spicy = screen.getByRole("checkbox", { name: "spicy" });
    await user.click(oil);
    await user.click(spicy);
    expect(oil).toBeChecked();
    expect(spicy).toBeChecked();
    expect(oil.closest("label")).toHaveAttribute("data-active", "true");
    await user.click(oil);
    expect(oil).not.toBeChecked();
    expect(oil.closest("label")).toHaveAttribute("data-active", "false");
    expect(spicy).toBeChecked();
  });

  it("UI-3.4 a scanned barcode is shown and sent along as a hidden field", () => {
    const { container } = render(<AddTinForm brands={[]} defaults={{ ...blank, barcode: "5601234567890" }} />);
    expect(screen.getByText(/will be saved with this tin\./)).toHaveTextContent(
      "Barcode 5601234567890 will be saved with this tin.",
    );
    expect(container.querySelector('input[type=hidden][name=barcode]')).toHaveValue("5601234567890");
  });

  it("UI-3.4 without a barcode there is no barcode field or message", () => {
    const { container } = render(<AddTinForm brands={[]} defaults={blank} />);
    expect(container.querySelector("input[name=barcode]")).toBeNull();
    expect(screen.queryByText(/will be saved with this tin/)).not.toBeInTheDocument();
  });

  it("UI-3.5 submitting sends every field (several packings) to addTin and shows its error", async () => {
    const user = userEvent.setup();
    let finish!: (v: { error?: string }) => void;
    actions.addTin.mockReturnValue(new Promise((r) => (finish = r)));
    render(<AddTinForm brands={[]} defaults={{ ...blank, barcode: "12345678" }} />);
    await user.type(screen.getByLabelText("Brand"), "Ortiz");
    await user.type(screen.getByLabelText("Tin name"), "Bonito del Norte");
    await user.selectOptions(fish(), "tuna");
    await user.selectOptions(kind(), "albacore");
    await user.click(screen.getByRole("checkbox", { name: "olive oil" }));
    await user.click(screen.getByRole("checkbox", { name: "lemon" }));
    await user.type(screen.getByLabelText(/Size/), "112");
    await user.click(screen.getByRole("button", { name: "Add tin and check in" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled());
    expect(actions.addTin).toHaveBeenCalledTimes(1);
    const form = actions.addTin.mock.calls[0][1] as FormData;
    expect(form.get("brand")).toBe("Ortiz");
    expect(form.get("name")).toBe("Bonito del Norte");
    expect(form.get("species")).toBe("tuna");
    expect(form.get("subspecies")).toBe("albacore");
    expect(form.getAll("packings")).toEqual(["olive oil", "lemon"]);
    expect(form.get("size_g")).toBe("112");
    expect(form.get("barcode")).toBe("12345678");

    finish({ error: "That tin is already in the catalog." });
    expect(await screen.findByText("That tin is already in the catalog.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add tin and check in" })).toBeEnabled();
  });

  it("UI-3.5 the browser blocks submitting without the required brand, name and fish", async () => {
    const user = userEvent.setup();
    render(<AddTinForm brands={[]} defaults={blank} />);
    await user.click(screen.getByRole("button", { name: "Add tin and check in" }));
    expect(actions.addTin).not.toHaveBeenCalled();
  });
});
