import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/auth", () => ({
  requireAuth: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  db: {
    lesson: { findUnique: vi.fn() },
    userLessonProgress: { upsert: vi.fn() },
  },
}))

import { requireAuth } from "@/lib/auth"
import { db } from "@/lib/db"
import { POST } from "./route"

const session = { user: { id: "u1" } }
const authed = { session: session as never, error: null }
const unauthed = {
  session: null,
  error: Response.json({ message: "Debes iniciar sesión" }, { status: 401 }),
}

function req(body: unknown) {
  return new Request("http://x/api/progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

describe("POST /api/progress", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAuth).mockResolvedValue(authed as never)
  })

  it("401 sin sesión", async () => {
    vi.mocked(requireAuth).mockResolvedValue(unauthed as never)
    const res = await POST(new Request("http://x/api/progress", { method: "POST" }) as never)
    expect(res.status).toBe(401)
    expect(db.lesson.findUnique).not.toHaveBeenCalled()
  })

  it("400 sin lessonId", async () => {
    const res = await POST(req({}))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ message: "lessonId obligatorio" })
  })

  it("400 lessonId no string", async () => {
    const res = await POST(req({ lessonId: 123 }))
    expect(res.status).toBe(400)
  })

  it("404 lección no encontrada", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue(null)
    const res = await POST(req({ lessonId: "l1" }))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ message: "Lección no encontrada" })
  })

  it("ping de visita (sin completed) no des-completa: update solo lastVisitedAt", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockResolvedValue({ id: "p1", completed: false } as never)
    const res = await POST(req({ lessonId: "l1" }))
    expect(res.status).toBe(200)
    const call = vi.mocked(db.userLessonProgress.upsert).mock.calls[0][0] as any
    expect(call.create.completed).toBe(false)
    expect(call.create.completedAt).toBeNull()
    expect(call.update).toEqual({ lastVisitedAt: expect.any(Date) })
    expect(call.update.completed).toBeUndefined()
  })

  it("completed true setea completedAt y score", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockResolvedValue({ id: "p1", completed: true } as never)
    const res = await POST(req({ lessonId: "l1", completed: true, score: 85.7 }))
    expect(res.status).toBe(200)
    const call = vi.mocked(db.userLessonProgress.upsert).mock.calls[0][0] as any
    expect(call.create.completed).toBe(true)
    expect(call.create.completedAt).toBeInstanceOf(Date)
    expect(call.create.score).toBe(85)
    expect(call.update.completed).toBe(true)
    expect(call.update.completedAt).toBeInstanceOf(Date)
    expect(call.update.score).toBe(85)
    expect(call.update.lastVisitedAt).toBeInstanceOf(Date)
  })

  it("completed false explícito des-completa", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockResolvedValue({ id: "p1", completed: false } as never)
    await POST(req({ lessonId: "l1", completed: false }))
    const call = vi.mocked(db.userLessonProgress.upsert).mock.calls[0][0] as any
    expect(call.create.completed).toBe(false)
    expect(call.create.completedAt).toBeNull()
    expect(call.update.completed).toBe(false)
    expect(call.update.completedAt).toBeNull()
  })

  it("score inválido/undefined se omite", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockResolvedValue({ id: "p1" } as never)
    await POST(req({ lessonId: "l1", score: "abc" }))
    const call = vi.mocked(db.userLessonProgress.upsert).mock.calls[0][0] as any
    expect(call.create.score).toBeUndefined()
    expect(call.update.score).toBeUndefined()
  })

  it("score negativo se clampea a 0", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockResolvedValue({ id: "p1" } as never)
    await POST(req({ lessonId: "l1", score: -5 }))
    const call = vi.mocked(db.userLessonProgress.upsert).mock.calls[0][0] as any
    expect(call.create.score).toBe(0)
  })

  it("score null se omite", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockResolvedValue({ id: "p1" } as never)
    await POST(req({ lessonId: "l1", score: null }))
    const call = vi.mocked(db.userLessonProgress.upsert).mock.calls[0][0] as any
    expect(call.create.score).toBeUndefined()
  })

  it("body null/inválido → 400", async () => {
    const res = await POST(new Request("http://x/api/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    }) as never)
    expect(res.status).toBe(400)
  })

  it("500 si falla la base", async () => {
    vi.mocked(db.lesson.findUnique).mockRejectedValue(new Error("db"))
    const res = await POST(req({ lessonId: "l1" }))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: "Error interno del servidor" })
  })

  it("500 si upsert falla", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockRejectedValue(new Error("db"))
    const res = await POST(req({ lessonId: "l1" }))
    expect(res.status).toBe(500)
  })

  it("where upsert por userId_lessonId", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockResolvedValue({ id: "p1" } as never)
    await POST(req({ lessonId: "l1" }))
    const call = vi.mocked(db.userLessonProgress.upsert).mock.calls[0][0] as any
    expect(call.where).toEqual({ userId_lessonId: { userId: "u1", lessonId: "l1" } })
    const body = null
    void body
  })

  it("devuelve progress", async () => {
    vi.mocked(db.lesson.findUnique).mockResolvedValue({ id: "l1" } as never)
    vi.mocked(db.userLessonProgress.upsert).mockResolvedValue({ id: "p1", completed: true } as never)
    const res = await POST(req({ lessonId: "l1", completed: true }))
    const b = await res.json()
    expect(b.progress).toEqual({ id: "p1", completed: true })
  })
})
