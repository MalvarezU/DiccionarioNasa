import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { FlashcardGame } from "./flashcard-game"
import type { GameWord } from "@/lib/game-words"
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
    try {
      fx({ gsap: {}, root })
    } catch {
      /* ignore */
    }
    return { current: root }
  },
  slideReveal: vi.fn(),
  streakTierPulse: vi.fn(),
  countUp: vi.fn(),
  streakTier: (s: number) => (s >= 5 ? 2 : s >= 2 ? 1 : 0),
}))

const WORDS8: GameWord[] = Array.from({ length: 8 }, (_, i) => ({
  id: `w${i}`,
  spanish: `Palabra${i}`,
  nasaYuwe: `Nasa${i}`,
  pronunciation: null,
  illustrationUrl: null,
  audioUrl: null,
}))

const LEGACY_QS = [
  {
    word: { id: "w1", spanish: "Casa", nasaYuwe: "Yat", pronunciation: "yat", category: "sustantivo" },
    options: ["Yat", "Yu", "Ate", "Alku"],
    correctIndex: 0,
  },
  {
    word: { id: "w2", spanish: "Agua", nasaYuwe: "Yu", pronunciation: "yu", category: "sustantivo" },
    options: ["Yu", "Yat", "Ate", "Alku"],
    correctIndex: 0,
  },
]

const PREBUILT_QS = [
  {
    prompt: "Custom prompt",
    title: "CustomTitle",
    options: ["Alpha", "Beta"],
    correctIndex: 1,
  },
]

describe("FlashcardGame", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(gameWordsMod.gameWordsOrDemo).mockResolvedValue(WORDS8)
    vi.mocked(gameWordsMod.reportGameResult).mockResolvedValue(true)
  })

  it("renders provided legacy questions (es-nasa)", () => {
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    expect(screen.getByText("Casa")).toBeDefined()
    expect(screen.getByText("¿Cómo se dice en Nasa Yuwe?")).toBeDefined()
    expect(screen.getByRole("button", { name: "Yat" })).toBeDefined()
    expect(screen.getByText("Pregunta 1 de 2")).toBeDefined()
  })

  it("correct answer enables Siguiente and increments aciertos", async () => {
    const user = userEvent.setup()
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    await user.click(screen.getByRole("button", { name: "Yat" }))
    expect(await screen.findByRole("button", { name: "Siguiente" })).toBeDefined()
    expect(screen.getByLabelText("1 aciertos")).toBeDefined()
    await user.click(screen.getByRole("button", { name: "Siguiente" }))
    expect(screen.getByText("Agua")).toBeDefined()
  })

  it("wrong answer does not increment and shows wrong styling", async () => {
    const user = userEvent.setup()
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    await user.click(screen.getByRole("button", { name: "Yu" }))
    expect(screen.getByLabelText("0 aciertos")).toBeDefined()
    const next = screen.getByRole("button", { name: "Siguiente" })
    expect(next).not.toHaveClass("invisible")
  })

  it("completes all questions, reports and shows Excelente", async () => {
    const user = userEvent.setup()
    const onFinish = vi.fn()
    render(<FlashcardGame questions={LEGACY_QS as never} onFinish={onFinish} />)
    await user.click(screen.getByRole("button", { name: "Yat" }))
    await user.click(screen.getByRole("button", { name: "Siguiente" }))
    await user.click(screen.getByRole("button", { name: "Yu" }))
    await user.click(screen.getByRole("button", { name: "Ver resultados" }))

    expect(screen.getByText("¡Completado!")).toBeDefined()
    expect(screen.getByText("Jugar de nuevo")).toBeDefined()
    expect(screen.getByText("¡Excelente!")).toBeDefined()
    expect(onFinish).toHaveBeenCalledWith({ correct: 2, total: 2 })
    expect(vi.mocked(gameWordsMod.reportGameResult)).toHaveBeenCalledWith(
      expect.objectContaining({ game: "flashcards", won: true, score: 20, streak: 2 })
    )
  })

  it("completes with zero correct shows Sigue practicando", async () => {
    const user = userEvent.setup()
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    await user.click(screen.getByRole("button", { name: "Yu" }))
    await user.click(screen.getByRole("button", { name: "Siguiente" }))
    await user.click(screen.getByRole("button", { name: "Yat" }))
    await user.click(screen.getByRole("button", { name: "Ver resultados" }))

    expect(screen.getByText("Sigue practicando")).toBeDefined()
  })

  it("completes with half correct shows Buen trabajo", async () => {
    const user = userEvent.setup()
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    await user.click(screen.getByRole("button", { name: "Yat" }))
    await user.click(screen.getByRole("button", { name: "Siguiente" }))
    await user.click(screen.getByRole("button", { name: "Yat" }))
    await user.click(screen.getByRole("button", { name: "Ver resultados" }))

    expect(screen.getByText("Buen trabajo")).toBeDefined()
  })

  it("restart resets to first question", async () => {
    const user = userEvent.setup()
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    await user.click(screen.getByRole("button", { name: "Yat" }))
    await user.click(screen.getByRole("button", { name: "Siguiente" }))
    await user.click(screen.getByRole("button", { name: "Yu" }))
    await user.click(screen.getByRole("button", { name: "Ver resultados" }))
    await user.click(screen.getByRole("button", { name: "Jugar de nuevo" }))
    expect(screen.getByText("Casa")).toBeDefined()
    expect(screen.getByText("Pregunta 1 de 2")).toBeDefined()
  })

  it("toggles direction to nasa-es and changes prompt", async () => {
    const user = userEvent.setup()
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    await user.click(screen.getByRole("button", { name: /Nasa Yuwe → Español/ }))
    expect(screen.getByText("¿Qué significa en español?")).toBeDefined()
    expect(screen.getByText("Yat")).toBeDefined()
  })

  it("clicking active direction button is no-op", async () => {
    const user = userEvent.setup()
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    await user.click(screen.getByRole("button", { name: /Español → Nasa Yuwe/ }))
    expect(screen.getByText("¿Cómo se dice en Nasa Yuwe?")).toBeDefined()
  })

  it("renders prebuilt questions as-is", async () => {
    const user = userEvent.setup()
    render(<FlashcardGame questions={PREBUILT_QS as never} />)
    expect(screen.getByText("Custom prompt")).toBeDefined()
    expect(screen.getByText("CustomTitle")).toBeDefined()
    expect(screen.getByRole("button", { name: "Alpha" })).toBeDefined()
    await user.click(screen.getByRole("button", { name: "Beta" }))
    expect(screen.getByLabelText("1 aciertos")).toBeDefined()
  })

  it("no questions: shows loading then game", async () => {
    render(<FlashcardGame />)
    expect(await screen.findByText("Cargando palabras...", {}, { timeout: 3000 })).toBeDefined()
    expect(await screen.findByText(/Pregunta 1 de 8/, {}, { timeout: 3000 })).toBeDefined()
  })

  it("no questions: load failure and retry", async () => {
    vi.mocked(gameWordsMod.gameWordsOrDemo).mockResolvedValueOnce([])
    const user = userEvent.setup()
    render(<FlashcardGame />)
    expect(await screen.findByText("No se pudieron cargar las palabras", {}, { timeout: 3000 })).toBeDefined()
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeDefined()
    expect(screen.getByRole("link", { name: "Volver a juegos" })).toBeDefined()

    vi.mocked(gameWordsMod.gameWordsOrDemo).mockResolvedValueOnce(WORDS8)
    await user.click(screen.getByRole("button", { name: "Reintentar" }))
    expect(await screen.findByText(/Pregunta 1 de 8/, {}, { timeout: 3000 })).toBeDefined()
  })

  it("streak badge slot exists", () => {
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    expect(screen.getByTestId("flash-streak-slot")).toBeDefined()
  })

  it("next button container reserved before answer", () => {
    render(<FlashcardGame questions={LEGACY_QS as never} />)
    const slot = screen.getByTestId("flash-next")
    expect(slot).toHaveClass("min-h-10")
    const hiddenBtn = within(slot).getByRole("button", { hidden: true, name: "Siguiente" })
    expect(hiddenBtn).toHaveClass("invisible")
  })
})
