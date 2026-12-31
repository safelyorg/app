import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { fakeChrome } from "./setup-chrome";
import { runScript } from "./tab-helpers";

// The round Safely button (core/fab.ts), the same on every site: it
// starts at the bottom right, can be dragged anywhere, remembers its
// place for each website, and opens the panel where it is.

let saved: Record<string, any> = {};

function fakeStorage(): void {
  (fakeChrome.storage.local as any).get = vi.fn((key: string, cb?: (r: any) => void) => {
    const r = { [key]: saved[key] };
    if (cb) cb(r);
    return Promise.resolve(r);
  });
  (fakeChrome.storage.local as any).set = vi.fn((obj: Record<string, any>) => {
    Object.assign(saved, JSON.parse(JSON.stringify(obj)));
  });
}

// A button 28px wide whose box follows the root's right / bottom (the
// page is 1024 × 768 in the tests).
function mount() {
  document.body.innerHTML =
    '<div id="safely-root"><div id="safely-toolbar"></div><div id="safely-panel"></div></div>';
  const root = document.getElementById("safely-root") as HTMLElement;
  const toolbar = document.getElementById("safely-toolbar") as HTMLElement;
  const panel = document.getElementById("safely-panel") as HTMLElement;
  toolbar.getBoundingClientRect = () => {
    const right = window.innerWidth - parseFloat(root.style.right || "0");
    const bottom = window.innerHeight - parseFloat(root.style.bottom || "0");
    return { left: right - 28, right, top: bottom - 28, bottom, width: 28, height: 28, x: right - 28, y: bottom - 28, toJSON: () => ({}) } as DOMRect;
  };
  const onClick = vi.fn();
  const onDragStart = vi.fn();
  const fab = (window as any).__safelyFab.init({ root, toolbar, panel, onClick, onDragStart });
  return { root, toolbar, panel, onClick, onDragStart, fab };
}

const pointer = (type: string, x: number, y: number, target: EventTarget = window) =>
  target.dispatchEvent(new MouseEvent(type, { button: 0, clientX: x, clientY: y, bubbles: true }));

beforeAll(async () => {
  fakeStorage();
  await runScript("../ts/core/fab");
});

beforeEach(() => {
  saved = {};
  fakeStorage();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the round button", () => {
  it("starts at the bottom right", () => {
    const { root } = mount();
    expect(root.style.right).toBe("19px");
    expect(root.style.bottom).toBe("56px");
    expect(root.classList.contains("safely-fab-left")).toBe(false);
  });

  it("comes back where it was left on this website", () => {
    saved.safely_fab_position = { [location.hostname || "page"]: { side: "left", x: 40, bottom: 120 } };
    const { root } = mount();
    expect(root.style.left).toBe("40px");
    expect(root.style.bottom).toBe("120px");
    expect(root.classList.contains("safely-fab-left")).toBe(true);
  });

  it("a press that hardly moves is a click and opens the panel", () => {
    const { toolbar, onClick, onDragStart } = mount();
    pointer("pointerdown", 990, 700, toolbar);
    pointer("pointermove", 992, 701);
    pointer("pointerup", 992, 701);
    toolbar.click();
    expect(onDragStart).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("a drag moves it, closes the panel, saves the place, and is not a click", () => {
    const { root, toolbar, onClick, onDragStart } = mount();
    pointer("pointerdown", 990, 700, toolbar);
    pointer("pointermove", 200, 300);
    expect(onDragStart).toHaveBeenCalledTimes(1);
    expect(root.classList.contains("safely-fab-dragging")).toBe(true);
    pointer("pointerup", 200, 300);
    // The left half of the page: measured from the left side now.
    expect(root.classList.contains("safely-fab-left")).toBe(true);
    expect(root.classList.contains("safely-fab-dragging")).toBe(false);
    const place = saved.safely_fab_position[location.hostname || "page"];
    expect(place.side).toBe("left");
    // The click that ends a drag does not open the panel.
    toolbar.click();
    expect(onClick).not.toHaveBeenCalled();
    toolbar.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("opens where it is when there is room for the panel", async () => {
    const { root, fab } = mount();
    // At the bottom right the 520px panel fits above the button.
    await fab.place();
    expect(root.classList.contains("safely-panel-below")).toBe(false);
    expect(root.style.right).toBe("19px");
  });

  it("glides home first when the panel has no room, and stays there", async () => {
    vi.useFakeTimers();
    saved.safely_fab_position = { [location.hostname || "page"]: { side: "left", x: 10, bottom: 300 } };
    const { root, fab } = mount();
    // 300px from the bottom of a 768px page, near the left edge... but
    // the panel (380 × 520) fits neither above nor below.
    let done = false;
    fab.place().then(() => (done = true));
    expect(root.classList.contains("safely-fab-gliding")).toBe(true);
    expect(root.style.right).toBe("19px");
    expect(root.style.bottom).toBe("56px");
    await vi.advanceTimersByTimeAsync(400);
    expect(done).toBe(true);
    expect(root.classList.contains("safely-fab-gliding")).toBe(false);
    expect(saved.safely_fab_position[location.hostname || "page"]).toEqual({ side: "right", x: 19, bottom: 56 });
  });
});
