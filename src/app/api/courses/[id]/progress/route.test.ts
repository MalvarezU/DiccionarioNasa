import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/auth", () => ({
  requireAdmin: vi.fn(),
  requireRole: vi.fn(),
  requireAuth: vi.fn(),
}))

vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    course: { findUnique: vi.fn() },
    userLessonProgress: { findMany: vi.fn() },
  }
  return { db }
})

import { requireAuth } from "@/lib/auth"
import { db } from "@/lib/db"
import { GET } from "./route"

const userSession = { user: { id: "u1", role: "user" } } as never
const params = (id: string) => ({ params: Promise.resolve({ id }) })

function allowUser() {
  vi.mocked(requireAuth).mockResolvedValue({ session: userSession, error: null })
}
function denyUser() {
  vi.mocked(requireAuth).mockResolvedValue({
    session: null,
    error: Response.json({ message: "No autorizado" }, { status: 401 }),
  })
}

describe("GET /api/courses/[id]/progress", () => {
  beforeEach(() => vi.clearAllMocks())

  it("exige autenticación", async () => {
    denyUser()
    const res = await GET({} as never, params("c1"))
    expect(res.status).toBe(401)
  })

  it("404 si el curso no existe", async () => {
    allowUser()
    vi.mocked(db.course.findUnique).mockResolvedValue(null)
    const res = await GET({} as never, params("c1"))
    expect(res.status).toBe(404)
  })

  it("curso sin lecciones: pct 0, byModule vacío, lastVisited null", async () => {
    allowUser()
    vi.mocked(db.course.findUnique).mockResolvedValue({
      id: "c1",
      modules: [{ id: "m1", lessons: [] }],
    } as never)
    vi.mocked(db.userLessonProgress.findMany).mockResolvedValue([] as never)
    const res = await GET({} as never, params("c1"))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ pct: 0, byModule: { m1: 0 }, completedIds: [], lastVisitedLessonId: null })
    expect(vi.mocked(db.userLessonProgress.findMany)).not.toHaveBeenCalled()
  })

  it("calcula pct, byModule, completedIds y lastVisited (sort)", async () => {
    allowUser()
    vi.mocked(db.course.findUnique).mockResolvedValue({
      id: "c1",
      modules: [
        { id: "m1", lessons: [{ id: "l1" }, { id: "l2" }] },
        { id: "m2", lessons: [{ id: "l3" }] },
      ],
    } as never)
    const older = new Date("2020-01-01T00:00:00Z")
    const newer = new Date("2021-01-01T00:00:00Z")
    vi.mocked(db.userLessonProgress.findMany).mockResolvedValue([
      { lessonId: "l1", completed: true, lastVisitedAt: older },
      { lessonId: "l2", completed: false, lastVisitedAt: newer },
    ] as never)
    const res = await GET({} as never, params("c1"))
    const body = await res.json()
    expect(body.pct).toBe(33)
    expect(body.byModule).toEqual({ m1: 50, m2: 0 })
    expect(body.completedIds).toEqual(["l1"])
    expect(body.lastVisitedLessonId).toBe("l2")
  })

  it("módulo sin lecciones → 0%", async () => {
    allowUser()
    vi.mocked(db.course.findUnique).mockResolvedValue({
      id: "c1",
      modules: [{ id: "m1", lessons: [] }],
    } as never)
    vi.mocked(db.userLessonProgress.findMany).mockResolvedValue([] as never)
    const res = await GET({} as never, params("c1"))
    const body = await res.json()
    expect(body.byModule).toEqual({ m1: 0 })
  })

  it("500 y loggea Course progress error", async () => {
    allowUser()
    vi.mocked(db.course.findUnique).mockRejectedValue(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await GET({} as never, params("c1"))
    expect(res.status).toBe(500)
    expect(spy).toHaveBeenCalledWith("Course progress error:", expect.any(Error))
    spy.mockRestore()
  })
})
