import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, waitFor, act } from "@testing-library/react"
import { InstallSectionLazy } from "./install-section-lazy"
import { resetInstallPromptForTests } from "./use-install-prompt"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}))

let ioCallback: IntersectionObserverCallback | null = null
const ioObserve = vi.fn()
const ioDisconnect = vi.fn()

class MockIntersectionObserver {
  constructor(cb: IntersectionObserverCallback) {
    ioCallback = cb
  }
  observe = ioObserve
  disconnect = ioDisconnect
  unobserve = vi.fn()
  takeRecords = () => []
  root = null
  rootMargin = ""
  thresholds = []
}

function setLocation(hash: string) {
  Object.defineProperty(window, "location", {
    writable: true,
    configurable: true,
    value: { ...window.location, hash, origin: "https://piiyaak.test", href: `https://piiyaak.test/${hash}` },
  })
}

// jsdom no implementa scrollIntoView; el componente lo llama en setTimeout.
if (typeof HTMLElement !== "undefined" && !HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = vi.fn()
}

function mockMatchMedia(standalone = false) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((q: string) => ({
      matches: standalone && q === "(display-mode: standalone)",
    })),
  })
}

describe("InstallSectionLazy", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetInstallPromptForTests()
    mockMatchMedia(false)
    ioCallback = null
    ioObserve.mockClear()
    ioDisconnect.mockClear()
    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      configurable: true,
      value: MockIntersectionObserver,
    })
    setLocation("")
  })

  afterEach(async () => {
    await new Promise((r) => setTimeout(r, 150))
    setLocation("")
  })

  it("renders sentinel (not visible) when no hash and IO present", () => {
    const { container } = render(<InstallSectionLazy />)
    expect(container.firstChild).toHaveClass("min-h-[1px]")
    expect(screen.queryByText("Android / Chrome")).toBeNull()
    expect(ioObserve).toHaveBeenCalled()
  })

  it("loads InstallSection when hash is #instalar initially", async () => {
    setLocation("#instalar")
    const { container } = render(<InstallSectionLazy />)
    await waitFor(() => {
      expect(screen.getByText("Android / Chrome")).toBeDefined()
    })
    // after mount, loaded true -> id removed from container, section has id
    await waitFor(() => {
      expect(container.firstChild).not.toHaveClass("min-h-[420px]")
    })
  })

  it("becomes visible via IntersectionObserver", async () => {
    render(<InstallSectionLazy />)
    expect(screen.queryByText("Android / Chrome")).toBeNull()
    act(() => {
      ioCallback?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    })
    await waitFor(() => {
      expect(screen.getByText("Android / Chrome")).toBeDefined()
    })
  })

  it("becomes visible via hashchange event", async () => {
    render(<InstallSectionLazy />)
    expect(screen.queryByText("Android / Chrome")).toBeNull()
    act(() => {
      setLocation("#instalar")
      window.dispatchEvent(new HashChangeEvent("hashchange"))
    })
    await waitFor(() => {
      expect(screen.getByText("Android / Chrome")).toBeDefined()
    })
  })

  it("visible initially when IntersectionObserver is undefined", async () => {
    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      configurable: true,
      value: undefined,
    })
    render(<InstallSectionLazy />)
    await waitFor(() => {
      expect(screen.getByText("Android / Chrome")).toBeDefined()
    })
  })

  it("IO callback ignores non-intersecting entries", () => {
    render(<InstallSectionLazy />)
    act(() => {
      ioCallback?.([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver)
    })
    expect(screen.queryByText("Android / Chrome")).toBeNull()
  })

  it("hashchange with a different hash does nothing", () => {
    render(<InstallSectionLazy />)
    act(() => {
      setLocation("#otro")
      window.dispatchEvent(new HashChangeEvent("hashchange"))
    })
    expect(screen.queryByText("Android / Chrome")).toBeNull()
  })

  it("disconnects observer on unmount", () => {
    const { unmount } = render(<InstallSectionLazy />)
    unmount()
    expect(ioDisconnect).toHaveBeenCalled()
  })
})
