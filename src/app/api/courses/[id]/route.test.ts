import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/auth", () => ({
  requireAdmin: vi.fn(),
  requireRole: vi.fn(),
  requireAuth: vi.fn(),
}))

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}))

vi.mock("@/app/api/auth/[...nextauth]/route", () => ({
  authOptions: {},
}))

vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    course: { findUnique: vi.fn(), update: vi.fn() },
    userLessonProgress: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  }
  db.$transaction = vi.fn(async (fn: unknown) =>
    typeof fn === "function" ? (fn as (tx: unknown) => unknown)(db) : fn
  )
  return { db }
})

vi.mock("@/lib/content-version", () => ({
  bumpContentVersion: vi.fn(),
  getContentVersion: vi.fn(),
}))

import { getServerSession } from "next-auth"
import { requireAdmin, requireRole } from "@/lib/auth"
import { db } from "@/lib/db"
import { bumpContentVersion } from "@/lib/content-version"
import { GET, PATCH, DELETE } from "./route"

const editorSession = { user: { id: "e1", role: "editor" } } as never
const adminSession = { user: { id: "a1", role: "admin" } } as never
const params = (id: string) => ({ params: Promise.resolve({ id }) })

function jsonReq(url: string, body: unknown, method = "PATCH"): Request {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

function allowEditor() {
  vi.mocked(requireRole).mockResolvedValue({ session: editorSession, error: null })
}
function allowAdmin() {
  vi.mocked(requireAdmin).mockResolvedValue({ session: adminSession, error: null })
}
function denyRole() {
  vi.mocked(requireRole).mockResolvedValue({
    session: null,
    error: Response.json({ message: "Acceso denegado" }, { status: 403 }),
  })
}
function denyAdmin() {
  vi.mocked(requireAdmin).mockResolvedValue({
    session: null,
    error: Response.json({ message: "Acceso denegado" }, { status: 403 }),
  })
}

describe("GET /api/courses/[id]", () => {
  beforeEach(() => vi.clearAllMocks())

  it("404 cuando no existe", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    vi.mocked(db.course.findUnique).mockResolvedValue(null)
    const res = await GET({} as never, params("c1"))
    expect(res.status).toBe(404)
  })

  it("público ve publicado con stats null", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    vi.mocked(db.course.findUnique).mockResolvedValue({
      id: "c1",
      status: "PUBLISHED",
      modules: [{ id: "m1", lessons: [{ id: "l1" }] }],
    } as never)
    const res = await GET({} as never, params("c1"))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.stats).toBeNull()
  })

  it("público no ve borrador (404)", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    vi.mocked(db.course.findUnique).mockResolvedValue({
      id: "c1",
      status: "DRAFT",
      modules: [],
    } as never)
    const res = await GET({} as never, params("c1"))
    expect(res.status).toBe(404)
  })

  it("editor ve borrador con stats (sin lecciones → null promedio)", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { role: "editor" } } as never)
    vi.mocked(db.course.findUnique).mockResolvedValue({
      id: "c1",
      status: "DRAFT",
      modules: [{ id: "m1", lessons: [] }],
    } as never)
    vi.mocked(db.userLessonProgress.findMany).mockResolvedValue([] as never)
    const res = await GET({} as never, params("c1"))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.stats).toEqual({ alumnos: 0, promedioPct: null, completadas: 0 })
  })

  it("editor stats con progreso (alumnos/promedio/completadas)", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { role: "editor" } } as never)
    vi.mocked(db.course.findUnique).mockResolvedValue({
      id: "c1",
      status: "PUBLISHED",
      modules: [{ id: "m1", lessons: [{ id: "l1" }, { id: "l2" }] }],
    } as never)
    vi.mocked(db.userLessonProgress.findMany).mockResolvedValue([
      { userId: "u1", lessonId: "l1", completed: true },
      { userId: "u1", lessonId: "l2", completed: true },
      { userId: "u2", lessonId: "l1", completed: true },
      { userId: "u2", lessonId: "l2", completed: false },
    ] as never)
    const res = await GET({} as never, params("c1"))
    const body = await res.json()
    expect(body.stats).toEqual({ alumnos: 2, promedioPct: 75, completadas: 3 })
  })

  it("editor stats sin progreso: alumnos 0 y promedio null", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { role: "editor" } } as never)
    vi.mocked(db.course.findUnique).mockResolvedValue({
      id: "c1",
      status: "PUBLISHED",
      modules: [{ id: "m1", lessons: [{ id: "l1" }] }],
    } as never)
    vi.mocked(db.userLessonProgress.findMany).mockResolvedValue([] as never)
    const res = await GET({} as never, params("c1"))
    const body = await res.json()
    expect(body.stats).toEqual({ alumnos: 0, promedioPct: null, completadas: 0 })
  })

  it("500 y loggea Course detail error", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)
    vi.mocked(db.course.findUnique).mockRejectedValue(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await GET({} as never, params("c1"))
    expect(res.status).toBe(500)
    expect(spy).toHaveBeenCalledWith("Course detail error:", expect.any(Error))
    spy.mockRestore()
  })
})

describe("PATCH /api/courses/[id]", () => {
  beforeEach(() => vi.clearAllMocks())

  it("exige rol editor", async () => {
    denyRole()
    const res = await PATCH(jsonReq("http://x", { title: "T" }) as never, params("c1"))
    expect(res.status).toBe(403)
    expect(db.course.update).not.toHaveBeenCalled()
  })

  it("body null → 400 Nada que actualizar", async () => {
    allowEditor()
    vi.mocked(db.course.findUnique).mockResolvedValue({ id: "c1" } as never)
    const res = await PATCH(
      new Request("http://x", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: "null",
      }) as never,
      params("c1")
    )
    // body null → data vacío → 400
    expect(res.status).toBe(400)
  })

  it("actualiza título/description/status/sequential/coverImage", async () => {
    allowEditor()
    vi.mocked(db.course.update).mockResolvedValue({ id: "c1" } as never)
    const res = await PATCH(
      jsonReq("http://x", {
        title: "  Nuevo  ",
        description: "  desc  ",
        status: "PUBLISHED",
        sequential: false,
        coverImage: "/api/media/abc",
      }) as never,
      params("c1")
    )
    expect(res.status).toBe(200)
    expect(db.course.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: "Nuevo",
          description: "desc",
          status: "PUBLISHED",
          sequential: false,
          coverImage: "/api/media/abc",
        }),
      })
    )
    expect(bumpContentVersion).toHaveBeenCalledTimes(1)
  })

  it("description vacía → null", async () => {
    allowEditor()
    vi.mocked(db.course.update).mockResolvedValue({ id: "c1" } as never)
    await PATCH(jsonReq("http://x", { description: "   " }) as never, params("c1"))
    expect(db.course.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ description: null }) })
    )
  })

  it("description undefined no se incluye", async () => {
    allowEditor()
    vi.mocked(db.course.update).mockResolvedValue({ id: "c1" } as never)
    await PATCH(jsonReq("http://x", { title: "T" }) as never, params("c1"))
    const arg = vi.mocked(db.course.update).mock.calls[0]![0] as { data: Record<string, unknown> }
    expect(arg.data).not.toHaveProperty("description")
  })

  it("coverImage inválido → 400", async () => {
    allowEditor()
    const res = await PATCH(jsonReq("http://x", { coverImage: "javascript:alert(1)" }) as never, params("c1"))
    expect(res.status).toBe(400)
    expect(db.course.update).not.toHaveBeenCalled()
  })

  it("coverImage null/'' → null", async () => {
    allowEditor()
    vi.mocked(db.course.update).mockResolvedValue({ id: "c1" } as never)
    await PATCH(jsonReq("http://x", { coverImage: null }) as never, params("c1"))
    expect(db.course.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ coverImage: null }) })
    )
  })

  it("sin campos válidos → 400", async () => {
    allowEditor()
    const res = await PATCH(jsonReq("http://x", { foo: "bar" }) as never, params("c1"))
    expect(res.status).toBe(400)
    expect(bumpContentVersion).not.toHaveBeenCalled()
  })

  it("title vacío no se incluye", async () => {
    allowEditor()
    vi.mocked(db.course.update).mockResolvedValue({ id: "c1" } as never)
    // solo title vacío → data vacío → 400
    const res = await PATCH(jsonReq("http://x", { title: "   " }) as never, params("c1"))
    expect(res.status).toBe(400)
  })

  it("500 y loggea Course update error", async () => {
    allowEditor()
    vi.mocked(db.course.update).mockRejectedValue(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await PATCH(jsonReq("http://x", { title: "T" }) as never, params("c1"))
    expect(res.status).toBe(500)
    expect(spy).toHaveBeenCalledWith("Course update error:", expect.any(Error))
    spy.mockRestore()
  })
})

describe("DELETE /api/courses/[id]", () => {
  beforeEach(() => vi.clearAllMocks())

  it("exige admin", async () => {
    denyAdmin()
    const res = await DELETE({} as never, params("c1"))
    expect(res.status).toBe(403)
    expect(db.course.update).not.toHaveBeenCalled()
  })

  it("archiva con bump y audit", async () => {
    allowAdmin()
    vi.mocked(db.course.update).mockResolvedValue({ id: "c1", status: "ARCHIVED" } as never)
    vi.mocked(db.auditLog.create).mockResolvedValue({} as never)
    const res = await DELETE({} as never, params("c1"))
    expect(res.status).toBe(200)
    expect(db.course.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "c1" }, data: { status: "ARCHIVED" } })
    )
    expect(db.auditLog.create).toHaveBeenCalled()
    expect(bumpContentVersion).toHaveBeenCalledTimes(1)
  })

  it("500 y loggea Course delete error", async () => {
    allowAdmin()
    vi.mocked(db.$transaction).mockRejectedValue(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await DELETE({} as never, params("c1"))
    expect(res.status).toBe(500)
    expect(spy).toHaveBeenCalledWith("Course delete error:", expect.any(Error))
    spy.mockRestore()
  })
})
