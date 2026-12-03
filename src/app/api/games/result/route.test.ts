import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/auth", () => ({
  requireAuth: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  db: {
    userGameSession: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
  },
}))

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}))

vi.mock("@/app/api/auth/[...nextauth]/route", () => ({
  authOptions: {},
}))

import { requireAuth } from "@/lib/auth"
import { db } from "@/lib/db"
import { getServerSession } from "next-auth"
import { POST, GET } from "./route"

const authed = { session: { user: { id: "u1" } } as never, error: null }
const unauthed = {
  session: null,
  error: Response.json({ message: "Debes iniciar sesión" }, { status: 401 }),
}

function req(body: unknown) {
  return new Request("http://x/api/games/result", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

describe("POST /api/games/result", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue(null)
  })

  it("400 juego inválido", async () => {
    const res = await POST(req({ game: "ajedrez" }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ message: "Juego inválido" })
  })

  it("400 body inválido/null", async () => {
    const res = await POST(new Request("http://x/api/games/result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    }) as never)
    expect(res.status).toBe(400)
  })

  it("saved:false sin userId ni sessionKey", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    const res = await POST(req({ game: "flashcards", won: true, score: 10, streak: 3 }))
    expect((await res.json()).saved).toBe(false)
    expect(db.userGameSession.create).not.toHaveBeenCalled()
  })

  it("autenticado crea sesión", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue(null)
    vi.mocked(db.userGameSession.create).mockResolvedValue({} as never)
    const res = await POST(req({ game: "memory", won: true, score: 100.9, streak: 2.5 }))
    expect((await res.json()).saved).toBe(true)
    const call = vi.mocked(db.userGameSession.create).mock.calls[0][0] as any
    expect(call.data).toMatchObject({
      userId: "u1",
      sessionKey: null,
      game: "memory",
      played: 1,
      won: 1,
      bestScore: 100,
      bestStreak: 2,
    })
    expect(call.where).toBeUndefined()
  })

  it("autenticado actualiza acumulando máximos", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue({
      id: "s1",
      bestScore: 200,
      bestStreak: 5,
    } as never)
    vi.mocked(db.userGameSession.update).mockResolvedValue({} as never)
    const res = await POST(req({ game: "memory", won: false, score: 50, streak: 9 }))
    expect((await res.json()).saved).toBe(true)
    const call = vi.mocked(db.userGameSession.update).mock.calls[0][0] as any
    expect(call.where).toEqual({ id: "s1" })
    expect(call.data).toMatchObject({
      played: { increment: 1 },
      won: { increment: 0 },
      bestScore: 200,
      bestStreak: 9,
    })
  })

  it("autenticado actualiza con won:true", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue({
      id: "s2",
      bestScore: 10,
      bestStreak: 1,
    } as never)
    vi.mocked(db.userGameSession.update).mockResolvedValue({} as never)
    await POST(req({ game: "memory", won: true, score: 5, streak: 2 }))
    const call = vi.mocked(db.userGameSession.update).mock.calls[0][0] as any
    expect(call.data.won).toEqual({ increment: 1 })
  })

  it("anónimo con sessionKey persiste por sessionKey_game", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue(null)
    vi.mocked(db.userGameSession.create).mockResolvedValue({} as never)
    const res = await POST(req({ game: "flashcards", won: false, score: 5, streak: 1, sessionKey: "  abc  " }))
    expect((await res.json()).saved).toBe(true)
    const call = vi.mocked(db.userGameSession.create).mock.calls[0][0] as any
    // sessionKey trimmed? route slices only, no trim. body string "  abc  " truthy -> slice
    expect(call.data.sessionKey).toBe("  abc  ".slice(0, 64))
    expect(call.data.userId).toBeNull()
    const findCall = vi.mocked(db.userGameSession.findUnique).mock.calls[0][0] as any
    expect(findCall.where).toEqual({ sessionKey_game: { sessionKey: "  abc  ".slice(0, 64), game: "flashcards" } })
  })

  it("sessionKey vacío → null → saved:false si no userId", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    const res = await POST(req({ game: "flashcards", sessionKey: "" }))
    expect((await res.json()).saved).toBe(false)
  })

  it("sessionKey no string → null", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    const res = await POST(req({ game: "flashcards", sessionKey: 123 }))
    expect((await res.json()).saved).toBe(false)
  })

  it("score/streak no finitos → 0", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue(null)
    vi.mocked(db.userGameSession.create).mockResolvedValue({} as never)
    await POST(req({ game: "memory", score: "x", streak: null }))
    const call = vi.mocked(db.userGameSession.create).mock.calls[0][0] as any
    expect(call.data.bestScore).toBe(0)
    expect(call.data.bestStreak).toBe(0)
  })

  it("score/streak clamp a 1_000_000", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue(null)
    vi.mocked(db.userGameSession.create).mockResolvedValue({} as never)
    await POST(req({ game: "memory", score: 2_000_000, streak: 2_000_000 }))
    const call = vi.mocked(db.userGameSession.create).mock.calls[0][0] as any
    expect(call.data.bestScore).toBe(1_000_000)
    expect(call.data.bestStreak).toBe(1_000_000)
  })

  it("score negativo → 0", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue(null)
    vi.mocked(db.userGameSession.create).mockResolvedValue({} as never)
    await POST(req({ game: "memory", score: -5, streak: -1 }))
    const call = vi.mocked(db.userGameSession.create).mock.calls[0][0] as any
    expect(call.data.bestScore).toBe(0)
    expect(call.data.bestStreak).toBe(0)
  })

  it("won true/false", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue(null)
    vi.mocked(db.userGameSession.create).mockResolvedValue({} as never)
    await POST(req({ game: "memory", won: "yes" }))
    let call = vi.mocked(db.userGameSession.create).mock.calls[0][0] as any
    expect(call.data.won).toBe(0)
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue(null)
    vi.mocked(db.userGameSession.create).mockResolvedValue({} as never)
    await POST(req({ game: "memory", won: true }))
    call = vi.mocked(db.userGameSession.create).mock.calls[0][0] as any
    expect(call.data.won).toBe(1)
  })

  it("sessionKey truncado a 64", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    const long = "a".repeat(100)
    vi.mocked(db.userGameSession.findUnique).mockResolvedValue(null)
    vi.mocked(db.userGameSession.create).mockResolvedValue({} as never)
    await POST(req({ game: "flashcards", sessionKey: long }))
    const call = vi.mocked(db.userGameSession.create).mock.calls[0][0] as any
    expect(call.data.sessionKey).toBe(long.slice(0, 64))
  })

  it("500 si falla db", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(db.userGameSession.findUnique).mockRejectedValue(new Error("db"))
    const res = await POST(req({ game: "memory" }))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: "Error interno del servidor" })
  })

  it("500 si getServerSession throw", async () => {
    vi.mocked(getServerSession).mockRejectedValue(new Error("auth"))
    const res = await POST(req({ game: "memory" }))
    expect(res.status).toBe(500)
  })
})

describe("GET /api/games/stats", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAuth).mockResolvedValue(authed as never)
  })

  it("401 sin sesión", async () => {
    vi.mocked(requireAuth).mockResolvedValue(unauthed as never)
    const res = await GET()
    expect(res.status).toBe(401)
    expect(db.userGameSession.findMany).not.toHaveBeenCalled()
  })

  it("agrega por juego", async () => {
    vi.mocked(db.userGameSession.findMany).mockResolvedValue([
      { game: "flashcards", played: 3, won: 2, bestScore: 80, bestStreak: 4 },
      { game: "memory", played: 1, won: 0, bestScore: 10, bestStreak: 1 },
    ] as never)
    const res = await GET()
    const body = await res.json()
    expect(body.byGame.flashcards).toEqual({ played: 3, won: 2, bestScore: 80, bestStreak: 4 })
    expect(body.byGame.memory.bestScore).toBe(10)
  })

  it("where userId", async () => {
    vi.mocked(db.userGameSession.findMany).mockResolvedValue([] as never)
    await GET()
    expect(db.userGameSession.findMany).toHaveBeenCalledWith({ where: { userId: "u1" } })
  })

  it("500 si falla", async () => {
    vi.mocked(db.userGameSession.findMany).mockRejectedValue(new Error("db"))
    const res = await GET()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: "Error interno del servidor" })
  })

  it("byGame vacío", async () => {
    vi.mocked(db.userGameSession.findMany).mockResolvedValue([] as never)
    const res = await GET()
    expect(await res.json()).toEqual({ byGame: {} })
  })
})
