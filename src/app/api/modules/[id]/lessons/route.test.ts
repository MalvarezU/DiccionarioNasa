import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/auth", () => ({
  requireAdmin: vi.fn(),
  requireRole: vi.fn(),
  requireAuth: vi.fn(),
}))

vi.mock("@/lib/db", () => {
  const db: Record<string, unknown> = {
    module: { count: vi.fn(), create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    lesson: { findFirst: vi.fn(), create: vi.fn(), count: vi.fn() },
    auditLog: { create: vi.fn() },
  }
  db.$transaction = vi.fn()
  return { db }
})

vi.mock("@/lib/content-version", () => ({
  bumpContentVersion: vi.fn(),
  getContentVersion: vi.fn(),
}))

import { requireRole } from "@/lib/auth"
import { db } from "@/lib/db"
import { bumpContentVersion } from "@/lib/content-version"
import { POST } from "./route"

const editorSession = { user: { id: "e1", role: "editor" } } as never

const params = (id: string) => ({ params: Promise.resolve({ id }) })

function jsonReq(body: unknown): Request {
  return new Request("http://x/api/modules/m1/lessons", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

function allowEditor() {
  vi.mocked(requireRole).mockResolvedValue({ session: editorSession, error: null })
}
function denyRole() {
  vi.mocked(requireRole).mockResolvedValue({
    session: null,
    error: Response.json({ message: "Acceso denegado" }, { status: 403 }),
  })
}

describe("POST /api/modules/[id]/lessons", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.$transaction).mockImplementation(async (fn: any) => (typeof fn === "function" ? fn(db) : fn))
  })

  it("exige rol editor", async () => {
    denyRole()
    const res = await POST(jsonReq({ title: "L" }) as never, params("m1"))
    expect(res.status).toBe(403)
    expect(db.lesson.create).not.toHaveBeenCalled()
  })

  it("módulo inexistente → 404", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue(null as never)
    const res = await POST(jsonReq({ title: "L" }) as never, params("m1"))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.message).toBe("Módulo no encontrado")
  })

  it("title faltante → 400", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue({ id: "m1" } as never)
    const res = await POST(jsonReq({}) as never, params("m1"))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.message).toBe("El título es obligatorio")
  })

  it("title vacío/whitespace → 400", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue({ id: "m1" } as never)
    const res = await POST(jsonReq({ title: "   " }) as never, params("m1"))
    expect(res.status).toBe(400)
  })

  it("title no string → 400", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue({ id: "m1" } as never)
    const res = await POST(jsonReq({ title: 5 }) as never, params("m1"))
    expect(res.status).toBe(400)
  })

  it("JSON roto → 400", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue({ id: "m1" } as never)
    const res = await POST(
      new Request("http://x/api/modules/m1/lessons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }) as never,
      params("m1")
    )
    expect(res.status).toBe(400)
  })

  it("dupe title → 409", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue({ id: "m1" } as never)
    vi.mocked(db.lesson.findFirst).mockResolvedValueOnce({ id: "l-existing" } as never)
    const res = await POST(jsonReq({ title: "Dup" }) as never, params("m1"))
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.message).toContain("Ya existe la lección")
  })

  it("crea lección: auto lessonNumber + order + content, bump, 201", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue({ id: "m1" } as never)
    // dupe check → null; last → lessonNumber 2
    vi.mocked(db.lesson.findFirst)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({ lessonNumber: 2 } as never)
    vi.mocked(db.lesson.count).mockResolvedValue(3 as never)
    vi.mocked(db.lesson.create).mockResolvedValue({ id: "l-new", title: "Nueva", lessonNumber: 3 } as never)

    const res = await POST(jsonReq({ title: "  Nueva  " }) as never, params("m1"))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.lesson).toMatchObject({ id: "l-new" })
    expect(db.lesson.findFirst).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ where: { moduleId: "m1", title: { equals: "Nueva" } } })
    )
    expect(db.lesson.findFirst).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { moduleId: "m1" }, orderBy: { lessonNumber: "desc" } })
    )
    expect(db.lesson.count).toHaveBeenCalledWith({ where: { moduleId: "m1" } })
    expect(db.lesson.create).toHaveBeenCalledWith({
      data: {
        moduleId: "m1",
        title: "Nueva",
        order: 3,
        lessonNumber: 3,
        content: { version: 2, blocks: [] },
        updatedAt: expect.any(Date),
      },
    })
    expect(bumpContentVersion).toHaveBeenCalledTimes(1)
  })

  it("sin lecciones previas: lessonNumber 1, order 0", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue({ id: "m1" } as never)
    vi.mocked(db.lesson.findFirst)
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(null as never)
    vi.mocked(db.lesson.count).mockResolvedValue(0 as never)
    vi.mocked(db.lesson.create).mockResolvedValue({ id: "l1", title: "Primera", lessonNumber: 1 } as never)

    const res = await POST(jsonReq({ title: "Primera" }) as never, params("m1"))
    expect(res.status).toBe(201)
    expect(db.lesson.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lessonNumber: 1, order: 0 }),
      })
    )
  })

  it("500 y loggea Lesson create error", async () => {
    allowEditor()
    vi.mocked(db.module.findUnique).mockResolvedValue({ id: "m1" } as never)
    vi.mocked(db.lesson.findFirst).mockResolvedValue(null as never)
    vi.mocked(db.lesson.count).mockResolvedValue(0 as never)
    vi.mocked(db.$transaction).mockRejectedValue(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await POST(jsonReq({ title: "L" }) as never, params("m1"))
    expect(res.status).toBe(500)
    expect(spy).toHaveBeenCalledWith("Lesson create error:", expect.any(Error))
    spy.mockRestore()
  })
})
