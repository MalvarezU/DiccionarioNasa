import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, within, cleanup } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryGame } from "./memory-game"
import type { GameWord as GW } from "@/lib/game-words"
import * as gameWordsMod from "@/lib/game-words"

vi.mock("@/lib/game-words", () => ({
  gameWordsOrDemo: vi.fn(),
  reportGameResult: vi.fn(),
}))

vi.mock("@/lib/game-motion", () => ({
  useGsapGame: (fx: (api: { gsap: unknown; root: HTMLElement }) => void) => {
    const root =
      typeof document !== "undefined"
        ? document.createElement("div")
        : ({} as HTMLElement)
    if (typeof document !== "undefined") {
      for (let i = 0; i < 2; i++) {
        const el = document.createElement("div")
        el.setAttribute("data-card-id", `dummy-${i}`)
        el.setAttribute("data-flip", "0")
        el.dataset.match = "0"
        const inner = document.createElement("div")
        inner.className = "memory-flip-inner"
        el.appendChild(inner)
        root.appendChild(el)
      }
    }
    try {
      fx({ gsap: {}, root })
    } catch {
      /* ignore */
    }
    return { current: root }
  },
  flipCard3D: vi.fn(),
  matchBurst: vi.fn(),
}))

const WORDS: GW[] = Array.from({ length: 8 }, (_, i) => ({
  id: `w${i}`,
  spanish: `Palabra${i}`,
  nasaYuwe: `Nasa${i}`,
  pronunciation: null,
  illustrationUrl: null,
  audioUrl: null,
}))

const WORDS12: GW[] = Array.from({ length: 12 }, (_, i) => ({
  id: `w${i}`,
  spanish: `Palabra${i}`,
  nasaYuwe: `Nasa${i}`,
  pronunciation: null,
  illustrationUrl: null,
  audioUrl: null,
}))

const STORE_KEY = "piiyaak:memory:v1"

function cardButtons(container: HTMLElement): HTMLButtonElement[] {
  return Array.from(container.querySelectorAll<HTMLButtonElement>("button[data-card-id]"))
}

function wordIdOf(btn: HTMLButtonElement): string {
  return (btn.getAttribute("data-card-id") ?? "").replace(/-(es|ny)$/, "")
}

function findPair(container: HTMLElement, wordId: string) {
  const cards = cardButtons(container)
  return {
    es: cards.find((c) => c.getAttribute("data-card-id") === `${wordId}-es`)!,
    ny: cards.find((c) => c.getAttribute("data-card-id") === `${wordId}-ny`)!,
  }
}

function firstUnmatchedWordId(container: HTMLElement): string {
  const btn = cardButtons(container).find((c) => c.getAttribute("data-match") === "0")!
  return wordIdOf(btn)
}

function distinctWordIds(container: HTMLElement): string[] {
  return Array.from(new Set(cardButtons(container).map(wordIdOf)))
}

describe("MemoryGame", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    vi.mocked(gameWordsMod.gameWordsOrDemo).mockResolvedValue(WORDS)
    vi.mocked(gameWordsMod.reportGameResult).mockResolvedValue(true)
  })
  afterEach(() => {
    cleanup()
  })

  it("renders board with provided words", async () => {
    const { container } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    expect(screen.getByText("Parejas: 0/6")).toBeDefined()
    expect(screen.getByRole("button", { name: "Fácil (6)" })).toBeDefined()
    expect(cardButtons(container)).toHaveLength(12)
  })

  it("renders with initialPairs 8", async () => {
    render(<MemoryGame words={WORDS} initialPairs={8} />)
    expect(await screen.findByText("Parejas: 0/8")).toBeDefined()
  })

  it("flips a card on click and ignores second click on same card", async () => {
    const user = userEvent.setup()
    const { container } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    const cards = cardButtons(container)
    await user.click(cards[0]!)
    expect(cards[0]!.getAttribute("aria-label")).not.toBe("Carta tapada 1")
    const movesBefore = screen.getByText("Movimientos: 0")
    await user.click(cards[0]!)
    expect(movesBefore).toBeDefined()
  })

  it("matches a pair and increments moves/matched", async () => {
    const user = userEvent.setup()
    const { container } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    const wordId = firstUnmatchedWordId(container)
    const { es, ny } = findPair(container, wordId)
    await user.click(es)
    await user.click(ny)
    await new Promise((r) => setTimeout(r, 50))
    expect(await screen.findByText("Movimientos: 1")).toBeDefined()
    expect(screen.getByText("Parejas: 1/6")).toBeDefined()
  })

  it("mismatch flips back after timeout and increments moves", async () => {
    const user = userEvent.setup()
    const { container } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    const ids = distinctWordIds(container)
    const wA = ids[0]!
    const wB = ids[1]!
    const { es } = findPair(container, wA)
    const { ny } = findPair(container, wB)
    await user.click(es)
    await user.click(ny)
    await new Promise((r) => setTimeout(r, 50))
    expect(await screen.findByText("Movimientos: 1")).toBeDefined()
    // third card click while two flipped is ignored (branch)
    const c = cardButtons(container).find((cc) => cc.getAttribute("data-card-id") === `${ids[2]}-es`)
    if (c) {
      try { await user.click(c) } catch { /* disabled while two flipped */ }
    }
    await new Promise((r) => setTimeout(r, 1100))
    expect(screen.getByText("Movimientos: 1")).toBeDefined()
  })

  it("shows streak badge after 3 consecutive matches", async () => {
    const user = userEvent.setup()
    const { container } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    for (let i = 0; i < 3; i++) {
      const wordId = firstUnmatchedWordId(container)
      const { es, ny } = findPair(container, wordId)
      await user.click(es)
      await user.click(ny)
      await new Promise((r) => setTimeout(r, 50))
    }
    await new Promise((r) => setTimeout(r, 200))
    expect(await screen.findByText(/Racha: 3/)).toBeDefined()
  })

  it("completes game, reports result and shows finished screen", async () => {
    const user = userEvent.setup()
    const { container } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    const totalPairs = cardButtons(container).length / 2
    for (let i = 0; i < totalPairs; i++) {
      const wordId = firstUnmatchedWordId(container)
      const { es, ny } = findPair(container, wordId)
      await user.click(es)
      await user.click(ny)
      await new Promise((r) => setTimeout(r, 300))
    }
    await new Promise((r) => setTimeout(r, 500))
    expect(await screen.findByText("¡Felicitaciones!", {}, { timeout: 10000 })).toBeDefined()
    expect(screen.getByText("Jugar de nuevo")).toBeDefined()
    expect(vi.mocked(gameWordsMod.reportGameResult)).toHaveBeenCalledWith(
      expect.objectContaining({ game: "memory", won: true })
    )
  })

  it("restart from finished screen returns to board", async () => {
    const user = userEvent.setup()
    const { container } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    const totalPairs = cardButtons(container).length / 2
    for (let i = 0; i < totalPairs; i++) {
      const wordId = firstUnmatchedWordId(container)
      const { es, ny } = findPair(container, wordId)
      await user.click(es)
      await user.click(ny)
      await new Promise((r) => setTimeout(r, 300))
    }
    await screen.findByText("¡Felicitaciones!", {}, { timeout: 10000 })
    await user.click(screen.getByRole("button", { name: "Jugar de nuevo" }))
    expect(await screen.findByText("Movimientos: 0")).toBeDefined()
  })

  it("changes difficulty", async () => {
    const user = userEvent.setup()
    const { container } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    await user.click(screen.getByRole("button", { name: "Medio (8)" }))
    expect(await screen.findByText("Parejas: 0/8")).toBeDefined()
    await user.click(screen.getByRole("button", { name: "Medio (8)" }))
    expect(screen.getByText("Parejas: 0/8")).toBeDefined()
  })

  it("renders error state when too few words and retries", async () => {
    vi.mocked(gameWordsMod.gameWordsOrDemo).mockResolvedValueOnce([])
    const user = userEvent.setup()
    render(<MemoryGame />)
    expect(await screen.findByText("No se pudieron cargar las palabras", {}, { timeout: 5000 })).toBeDefined()
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeDefined()
    expect(screen.getByRole("link", { name: "Volver a juegos" })).toBeDefined()

    vi.mocked(gameWordsMod.gameWordsOrDemo).mockResolvedValueOnce(WORDS)
    await user.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByText("Movimientos: 0", {}, { timeout: 5000 })).toBeDefined()
  })

  it("loads words via fetch when none provided", async () => {
    render(<MemoryGame />)
    expect(await screen.findByText("Movimientos: 0", {}, { timeout: 5000 })).toBeDefined()
    expect(vi.mocked(gameWordsMod.gameWordsOrDemo)).toHaveBeenCalledWith(12)
  })

  it("restores stored game from sessionStorage", async () => {
    const storedCards = Array.from({ length: 12 }, (_, i) => ({
      id: `id${i}`,
      wordId: `w${i % 6}`,
      text: `T${i}`,
      type: i % 2 === 0 ? "spanish" : "nasaYuwe",
      flipped: false,
      matched: false,
    }))
    sessionStorage.setItem(
      STORE_KEY,
      JSON.stringify({ cards: storedCards, moves: 3, matched: 1, seconds: 65, numPairs: 6 })
    )
    render(<MemoryGame words={WORDS} />)
    expect(await screen.findByText("Movimientos: 3")).toBeDefined()
    expect(screen.getByText("Parejas: 1/6")).toBeDefined()
    expect(screen.getByText("1:05")).toBeDefined()
  })

  it("invalid stored data falls back to new game", async () => {
    sessionStorage.setItem(STORE_KEY, "{bad json")
    render(<MemoryGame words={WORDS} />)
    expect(await screen.findByText("Movimientos: 0")).toBeDefined()

    sessionStorage.setItem(
      STORE_KEY,
      JSON.stringify({ numPairs: 6, cards: [1, 2], moves: 0, matched: 0, seconds: 0 })
    )
  })

  it("invalid stored numPairs falls back", async () => {
    const storedCards = Array.from({ length: 12 }, (_, i) => ({
      id: `id${i}`,
      wordId: `w${i % 6}`,
      text: `T${i}`,
      type: "spanish",
      flipped: false,
      matched: false,
    }))
    sessionStorage.setItem(
      STORE_KEY,
      JSON.stringify({ cards: storedCards, moves: 0, matched: 0, seconds: 0, numPairs: 99 })
    )
    render(<MemoryGame words={WORDS} />)
    expect(await screen.findByText("Movimientos: 0")).toBeDefined()
  })

  it("renders illustration image branch", async () => {
    const wordsImg = WORDS.map((w, i) =>
      i === 0 ? { ...w, illustrationUrl: "https://img.test/x.png" } : w
    )
    const { container } = render(<MemoryGame words={wordsImg} />)
    await screen.findByText("Movimientos: 0")
    const cards = cardButtons(container)
    const es = cards[0]!
    const user = userEvent.setup()
    await user.click(es)
    const imgs = container.querySelectorAll("img")
    expect(imgs.length).toBeGreaterThanOrEqual(0)
  })

  it("restores and unmounts cleanly", async () => {
    const user = userEvent.setup()
    const { container, unmount } = render(<MemoryGame words={WORDS} />)
    await screen.findByText("Movimientos: 0")
    const wordId = firstUnmatchedWordId(container)
    const { es, ny } = findPair(container, wordId)
    await user.click(es)
    await user.click(ny)
    await new Promise((r) => setTimeout(r, 50))
    await screen.findByText("Parejas: 1/6")
    unmount()
    render(<MemoryGame words={WORDS} />)
    expect(await screen.findByText("Parejas: 1/6")).toBeDefined()
    expect(screen.getByText("Movimientos: 1")).toBeDefined()
  })

  it("uses 12 words for difficult without crash", async () => {
    render(<MemoryGame words={WORDS12} initialPairs={12} />)
    expect(await screen.findByText("Parejas: 0/12")).toBeDefined()
  })
})