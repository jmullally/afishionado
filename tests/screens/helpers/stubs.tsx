/**
 * Stand-ins for client components that need a browser, a router or server actions.
 * A stub renders `<div data-testid="stub-Name" data-props="{json}">` so a test can check
 * what the screen passed to it (functions are dropped from the JSON).
 */
import { screen } from "@testing-library/react";

export function stub(name: string) {
  function Stub(props: Record<string, unknown>) {
    return <div data-testid={`stub-${name}`} data-props={JSON.stringify(props)} />;
  }
  Stub.displayName = name;
  return Stub;
}

/** A module whose named exports (and default) are stubs. */
export function stubModule(...names: string[]) {
  return Object.fromEntries([...names.map((n) => [n, stub(n)]), ["default", stub(names[0])]]);
}

type FakeAction = ((...args: unknown[]) => Promise<void>) & { $$FORM_ACTION: () => { action: string } };

/**
 * A stand-in server action. React's server renderer asks a function form action for its
 * `$$FORM_ACTION` fields (that is how real server references render); ours renders the form as
 * `action="action:name(arg1,arg2)"`, including any arguments bound with `.bind(null, ...)`,
 * so a test can see which action (and for whom) each form submits to.
 */
function fakeAction(name: string, bound: unknown[] = []): FakeAction {
  const fn = (async () => {}) as unknown as FakeAction;
  fn.$$FORM_ACTION = () => ({ action: `action:${name}(${bound.map(String).join(",")})` });
  fn.bind = ((_this: unknown, ...args: unknown[]) => fakeAction(name, [...bound, ...args])) as typeof fn.bind;
  return fn;
}

export function actionsModule(...names: string[]) {
  return Object.fromEntries(names.map((n) => [n, fakeAction(n)]));
}

/** The `action` attribute of the form that contains the button with this text. */
export function formActionOf(buttonText: string): string | null {
  const button = screen.getByRole("button", { name: buttonText });
  return button.closest("form")?.getAttribute("action") ?? null;
}

/** Props passed to the single rendered stub with this name. */
export function propsOf(name: string): Record<string, unknown> {
  return JSON.parse(screen.getByTestId(`stub-${name}`).getAttribute("data-props") ?? "{}");
}

export function allPropsOf(name: string): Record<string, unknown>[] {
  return screen.queryAllByTestId(`stub-${name}`).map((el) => JSON.parse(el.getAttribute("data-props") ?? "{}"));
}
