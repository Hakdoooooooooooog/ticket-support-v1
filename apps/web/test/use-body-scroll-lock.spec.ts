import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { lockBodyScroll } from "../src/hooks/use-body-scroll-lock";

describe("useBodyScrollLock & lockBodyScroll Invariants", () => {
  const originalWindow = global.window;
  const originalDocument = global.document;

  let mockBody: { style: { overflow: string; paddingRight: string } };
  let mockDocElement: { clientWidth: number };

  beforeEach(() => {
    mockBody = { style: { overflow: "", paddingRight: "" } };
    mockDocElement = { clientWidth: 1000 };

    global.document = {
      body: mockBody,
      documentElement: mockDocElement,
    } as unknown as Document;

    global.window = {
      innerWidth: 1000,
    } as unknown as Window & typeof globalThis;
  });

  afterEach(() => {
    global.window = originalWindow;
    global.document = originalDocument;
    vi.restoreAllMocks();
  });

  it("locks body overflow to hidden and restores original style when released", () => {
    mockBody.style.overflow = "visible";
    const release = lockBodyScroll();

    expect(mockBody.style.overflow).toBe("hidden");

    release();
    expect(mockBody.style.overflow).toBe("visible");
  });

  it("compensates for scrollbar width using paddingRight when scrollbar is present", () => {
    // 1024 - 1008 = 16px scrollbar
    (global.window as unknown as { innerWidth: number }).innerWidth = 1024;
    mockDocElement.clientWidth = 1008;

    const release = lockBodyScroll();

    expect(mockBody.style.overflow).toBe("hidden");
    expect(mockBody.style.paddingRight).toBe("16px");

    release();
    expect(mockBody.style.overflow).toBe("");
    expect(mockBody.style.paddingRight).toBe("");
  });

  it("handles nested locks gracefully with reference counting", () => {
    (global.window as unknown as { innerWidth: number }).innerWidth = 1024;
    mockDocElement.clientWidth = 1014; // 10px scrollbar

    const release1 = lockBodyScroll();
    expect(mockBody.style.overflow).toBe("hidden");
    expect(mockBody.style.paddingRight).toBe("10px");

    const release2 = lockBodyScroll();
    expect(mockBody.style.overflow).toBe("hidden");
    expect(mockBody.style.paddingRight).toBe("10px");

    // First release should keep lock active
    release1();
    expect(mockBody.style.overflow).toBe("hidden");
    expect(mockBody.style.paddingRight).toBe("10px");

    // Second release restores original
    release2();
    expect(mockBody.style.overflow).toBe("");
    expect(mockBody.style.paddingRight).toBe("");
  });

  it("is idempotent on double release calls", () => {
    const release = lockBodyScroll();
    expect(mockBody.style.overflow).toBe("hidden");

    release();
    expect(mockBody.style.overflow).toBe("");

    // Re-releasing should not cause negative counter issues
    release();
    expect(mockBody.style.overflow).toBe("");
  });
});
