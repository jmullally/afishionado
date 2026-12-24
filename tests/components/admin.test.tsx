// @vitest-environment jsdom
// SPEC components §12 (admin forms and buttons).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeProduct } from "./fixtures";

const actions = vi.hoisted(() => ({
  updateTin: vi.fn(),
  setTinHidden: vi.fn(),
  deleteTin: vi.fn(),
  mergeTins: vi.fn(),
  updateBrand: vi.fn(),
  deleteBrand: vi.fn(),
  mergeBrands: vi.fn(),
  removeCheckinPhoto: vi.fn(),
  removeCheckinNote: vi.fn(),
  deleteReportedCheckin: vi.fn(),
  clearDisplayName: vi.fn(),
  dismissReport: vi.fn(),
}));
vi.mock("@/app/admin-actions", () => actions);

import { TinEditForm } from "@/components/admin/TinEditForm";
import { BrandEditForm } from "@/components/admin/BrandEditForm";
import {
  DeleteBrandButton,
  DeleteTinButton,
  HideTinButton,
  MergeBrandForm,
  MergeTinButton,
  ReportActions,
} from "@/components/admin/AdminButtons";
import { PACKINGS, SPECIES } from "@/lib/types";

const confirmSpy = vi.fn<(message?: string) => boolean>(() => true);

beforeEach(() => {
  for (const f of Object.values(actions)) f.mockReset().mockResolvedValue(undefined);
  actions.updateTin.mockResolvedValue({});
  actions.updateBrand.mockResolvedValue({});
  confirmSpy.mockReset().mockReturnValue(true);
  vi.stubGlobal("confirm", confirmSpy);
});

const brands = [
  { id: "brand-1", name: "Ortiz" },
  { id: "brand-2", name: "Matiz" },
];
const tuna = makeProduct({
  id: "tin-1",
  name: "Bonito",
  species: "tuna",
  subspecies: "albacore",
  packings: ["olive oil", "spicy"],
  size_g: 112,
  barcode: "8410",
  status: "rejected",
});

describe("TinEditForm", () => {
  it("UI-12.1 is prefilled with every field of the tin", () => {
    render(<TinEditForm tin={tuna} brands={brands} />);
    expect(screen.getByLabelText("Brand")).toHaveValue("brand-1");
    expect(Array.from((screen.getByLabelText("Brand") as HTMLSelectElement).options).map((o) => o.text)).toEqual([
      "Ortiz",
      "Matiz",
    ]);
    expect(screen.getByLabelText("Tin name")).toHaveValue("Bonito");
    expect(screen.getByLabelText("Tin name")).toBeRequired();
    expect(screen.getByLabelText("Fish")).toHaveValue("tuna");
    expect(Array.from((screen.getByLabelText("Fish") as HTMLSelectElement).options).map((o) => o.value)).toEqual([
      ...SPECIES,
    ]);
    expect(screen.getByLabelText(/Kind/)).toHaveValue("albacore");
    const packed = screen.getByRole("group", { name: "Packed in" });
    const boxes = within(packed).getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.map((b) => b.value)).toEqual([...PACKINGS]);
    expect(boxes.filter((b) => b.checked).map((b) => b.value)).toEqual(["olive oil", "spicy"]);
    expect(screen.getByLabelText(/Size/)).toHaveValue(112);
    expect(screen.getByLabelText(/Size/)).toHaveAttribute("min", "1");
    expect(screen.getByLabelText("Barcode")).toHaveValue("8410");
    expect(screen.getByLabelText("Shown to")).toHaveValue("rejected");
  });

  it("UI-12.1 a pending tin keeps its status (offered only for pending tins); missing size/barcode are blank", () => {
    render(<TinEditForm tin={makeProduct({ status: "pending", size_g: null, barcode: null })} brands={brands} />);
    expect(screen.getByLabelText("Shown to")).toHaveValue("pending");
    expect(screen.getByLabelText(/Size/)).toHaveValue(null);
    expect(screen.getByLabelText("Barcode")).toHaveValue("");
    expect(screen.getByLabelText(/Kind/)).toHaveValue("");
  });

  it("UI-12.2 changing the fish clears the kind and offers that fish's kinds", async () => {
    const user = userEvent.setup();
    render(<TinEditForm tin={tuna} brands={brands} />);
    await user.selectOptions(screen.getByLabelText("Fish"), "cockles");
    expect(screen.getByLabelText(/Kind/)).toHaveValue("");
    expect(screen.getByLabelText(/Kind/)).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Fish"), "sardines");
    expect(screen.getByLabelText(/Kind/)).toBeEnabled();
  });

  it("UI-12.3 saving calls updateTin with the tin id and every field", async () => {
    const user = userEvent.setup();
    render(<TinEditForm tin={tuna} brands={brands} />);
    await user.selectOptions(screen.getByLabelText("Brand"), "brand-2");
    await user.clear(screen.getByLabelText("Tin name"));
    await user.type(screen.getByLabelText("Tin name"), "Ventresca");
    await user.click(screen.getByRole("checkbox", { name: "spicy" }));
    await user.click(screen.getByRole("checkbox", { name: "lemon" }));
    await user.selectOptions(screen.getByLabelText("Shown to"), "approved");
    await user.click(screen.getByRole("button", { name: "Save tin" }));
    await waitFor(() => expect(actions.updateTin).toHaveBeenCalledTimes(1));
    const [id, prev, form] = actions.updateTin.mock.calls[0] as [string, unknown, FormData];
    expect(id).toBe("tin-1");
    expect(prev).toEqual({});
    expect(form.get("brand_id")).toBe("brand-2");
    expect(form.get("name")).toBe("Ventresca");
    expect(form.get("species")).toBe("tuna");
    expect(form.get("subspecies")).toBe("albacore");
    expect(form.getAll("packings")).toEqual(["olive oil", "lemon"]);
    expect(form.get("size_g")).toBe("112");
    expect(form.get("barcode")).toBe("8410");
    expect(form.get("status")).toBe("approved");
  });

  it("UI-12.3 shows the action's error, or Saved.", async () => {
    const user = userEvent.setup();
    actions.updateTin.mockResolvedValueOnce({ error: "Another tin already has that barcode." });
    render(<TinEditForm tin={tuna} brands={brands} />);
    await user.click(screen.getByRole("button", { name: "Save tin" }));
    expect(await screen.findByText("Another tin already has that barcode.")).toBeInTheDocument();
    actions.updateTin.mockResolvedValueOnce({ saved: true });
    await user.click(screen.getByRole("button", { name: "Save tin" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(screen.queryByText("Another tin already has that barcode.")).toBeNull();
  });
});

describe("BrandEditForm", () => {
  it("UI-12.4 prefilled name (required) and country; saving calls updateBrand with the brand id", async () => {
    const user = userEvent.setup();
    render(<BrandEditForm brand={{ id: "brand-1", name: "Ortiz", country: null }} />);
    expect(screen.getByLabelText("Brand name")).toHaveValue("Ortiz");
    expect(screen.getByLabelText("Brand name")).toBeRequired();
    expect(screen.getByLabelText(/Country/)).toHaveValue("");
    await user.type(screen.getByLabelText(/Country/), "Spain");
    await user.click(screen.getByRole("button", { name: "Save brand" }));
    await waitFor(() => expect(actions.updateBrand).toHaveBeenCalledTimes(1));
    const [id, , form] = actions.updateBrand.mock.calls[0] as [string, unknown, FormData];
    expect(id).toBe("brand-1");
    expect(form.get("name")).toBe("Ortiz");
    expect(form.get("country")).toBe("Spain");
  });

  it("UI-12.4 shows the action's error", async () => {
    const user = userEvent.setup();
    actions.updateBrand.mockResolvedValueOnce({ error: "There is already a brand called Matiz." });
    render(<BrandEditForm brand={{ id: "brand-1", name: "Ortiz", country: "Spain" }} />);
    await user.click(screen.getByRole("button", { name: "Save brand" }));
    expect(await screen.findByText("There is already a brand called Matiz.")).toBeInTheDocument();
  });
});

describe("tin buttons", () => {
  it("UI-12.5 Hide tin / Show tin to everyone flip the hidden state without asking", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<HideTinButton id="tin-1" hidden={false} />);
    await user.click(screen.getByRole("button", { name: "Hide tin" }));
    await waitFor(() => expect(actions.setTinHidden).toHaveBeenCalledWith("tin-1", true));
    rerender(<HideTinButton id="tin-1" hidden />);
    await user.click(screen.getByRole("button", { name: "Show tin to everyone" }));
    await waitFor(() => expect(actions.setTinHidden).toHaveBeenLastCalledWith("tin-1", false));
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("UI-12.6 delete is disabled and explained when the tin has check-ins", () => {
    render(<DeleteTinButton id="tin-1" checkinCount={3} />);
    expect(screen.getByRole("button", { name: "Delete tin" })).toBeDisabled();
    expect(
      screen.getByText(
        /This tin has 3 check-ins, so it can.t be deleted\. Merge it into another tin or hide it instead\./,
      ),
    ).toBeInTheDocument();
  });

  it("UI-12.6 with one check-in the explanation is singular", () => {
    render(<DeleteTinButton id="tin-1" checkinCount={1} />);
    expect(screen.getByText(/This tin has 1 check-in, so/)).toBeInTheDocument();
  });

  it("UI-12.6 with no check-ins, delete asks first and then calls deleteTin; cancelling does nothing", async () => {
    const user = userEvent.setup();
    render(<DeleteTinButton id="tin-1" checkinCount={0} />);
    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByRole("button", { name: "Delete tin" }));
    expect(confirmSpy).toHaveBeenCalledWith("Delete this tin for everyone? Anyone who wants to try it loses it from their list. This can't be undone.");
    expect(actions.deleteTin).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete tin" }));
    await waitFor(() => expect(actions.deleteTin).toHaveBeenCalledWith("tin-1"));
  });

  it("UI-12.6 an error from the action is shown", async () => {
    const user = userEvent.setup();
    actions.deleteTin.mockResolvedValueOnce({ error: "This tin has check-ins now." });
    render(<DeleteTinButton id="tin-1" checkinCount={0} />);
    await user.click(screen.getByRole("button", { name: "Delete tin" }));
    expect(await screen.findByText("This tin has check-ins now.")).toBeInTheDocument();
  });

  it("UI-12.7 Merge into this asks, naming the kept tin, then calls mergeTins(from, into)", async () => {
    const user = userEvent.setup();
    render(<MergeTinButton fromId="tin-1" intoId="tin-2" intoLabel="Ortiz Bonito del Norte" />);
    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByRole("button", { name: "Merge into this" }));
    expect(confirmSpy.mock.calls[0][0]).toContain('Merge this tin into "Ortiz Bonito del Norte"?');
    expect(actions.mergeTins).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Merge into this" }));
    await waitFor(() => expect(actions.mergeTins).toHaveBeenCalledWith("tin-1", "tin-2"));
  });

  it("UI-12.7 shows a merge error", async () => {
    const user = userEvent.setup();
    actions.mergeTins.mockResolvedValueOnce({ error: "Tin not found" });
    render(<MergeTinButton fromId="tin-1" intoId="tin-2" intoLabel="X" />);
    await user.click(screen.getByRole("button", { name: "Merge into this" }));
    expect(await screen.findByText("Tin not found")).toBeInTheDocument();
  });
});

describe("brand buttons", () => {
  it("UI-12.8 delete is disabled and explained when the brand has tins", () => {
    render(<DeleteBrandButton id="brand-1" tinCount={2} />);
    expect(screen.getByRole("button", { name: "Delete brand" })).toBeDisabled();
    expect(
      screen.getByText(/This brand has 2 tins, so it can.t be deleted\. Merge it into another brand instead\./),
    ).toBeInTheDocument();
  });

  it("UI-12.8 with no tins, delete asks then calls deleteBrand", async () => {
    const user = userEvent.setup();
    render(<DeleteBrandButton id="brand-1" tinCount={0} />);
    await user.click(screen.getByRole("button", { name: "Delete brand" }));
    expect(confirmSpy).toHaveBeenCalledWith("Delete this brand? This can't be undone.");
    await waitFor(() => expect(actions.deleteBrand).toHaveBeenCalledWith("brand-1"));
  });

  it("UI-12.9 merge picks another brand (not itself), asks, then calls mergeBrands(from, into)", async () => {
    const user = userEvent.setup();
    render(<MergeBrandForm fromId="brand-1" brands={[...brands, { id: "brand-3", name: "Nuri" }]} />);
    const select = screen.getByLabelText("Merge into") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text)).toEqual(["Choose a brand…", "Matiz", "Nuri"]);
    expect(screen.getByRole("button", { name: "Merge brand" })).toBeDisabled();
    await user.selectOptions(select, "brand-3");
    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByRole("button", { name: "Merge brand" }));
    expect(confirmSpy.mock.calls[0][0]).toContain('Merge this brand into "Nuri"?');
    expect(actions.mergeBrands).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Merge brand" }));
    await waitFor(() => expect(actions.mergeBrands).toHaveBeenCalledWith("brand-1", "brand-3"));
  });
});

describe("ReportActions", () => {
  const full = { reportId: "r1", checkinId: "c1", userId: "u1", hasPhoto: true, hasNote: true, hasName: true };

  it("UI-12.10 offers every action for a check-in with a photo, a note and a named person", () => {
    render(<ReportActions {...full} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Remove photo",
      "Remove note",
      "Clear name",
      "Delete check-in",
      "Dismiss report",
    ]);
  });

  it("UI-12.10 leaves out what is already gone; a deleted check-in leaves only Dismiss", () => {
    const { rerender } = render(<ReportActions {...full} hasPhoto={false} hasNote={false} hasName={false} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Delete check-in", "Dismiss report"]);
    rerender(<ReportActions {...full} checkinId={null} userId={null} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Dismiss report"]);
  });

  it.each([
    ["Remove photo", "removeCheckinPhoto", "c1"],
    ["Remove note", "removeCheckinNote", "c1"],
    ["Clear name", "clearDisplayName", "u1"],
    ["Delete check-in", "deleteReportedCheckin", "c1"],
  ] as const)("UI-12.11 %s asks first, then calls %s(%s)", async (label, action, arg) => {
    const user = userEvent.setup();
    render(<ReportActions {...full} />);
    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByRole("button", { name: label }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(actions[action]).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(actions[action]).toHaveBeenCalledWith(arg));
  });

  it("UI-12.11 Dismiss report calls dismissReport without asking", async () => {
    const user = userEvent.setup();
    render(<ReportActions {...full} />);
    await user.click(screen.getByRole("button", { name: "Dismiss report" }));
    await waitFor(() => expect(actions.dismissReport).toHaveBeenCalledWith("r1"));
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});
