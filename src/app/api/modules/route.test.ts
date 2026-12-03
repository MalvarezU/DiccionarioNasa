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

function jsonReq(body: unknown, method = "POST"): Request {
  return new Request("http://x/api/modules", {
    method,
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

describe("POST /api/modules", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.$transaction).mockImplementation(async (fn: any) => (typeof fn === "function" ? fn(db) : fn))
  })

  it("exige rol editor", async () => {
    denyRole()
    const res = await POST(jsonReq({ courseId: "c1", title: "M" }) as never)
    expect(res.status).toBe(403)
    expect(db.module.create).not.toHaveBeenCalled()
  })

  it("courseId faltante → 400", async () => {
    allowEditor()
    const res = await POST(jsonReq({ title: "M" }) as never)
    expect(res.status).toBe(400)
  })

  it("title faltante → 400", async () => {
    allowEditor()
    const res = await POST(jsonReq({ courseId: "c1" }) as never)
    expect(res.status).toBe(400)
  })

  it("title vacío/whitespace → 400", async () => {
    allowEditor()
    const res = await POST(jsonReq({ courseId: "c1", title: "   " }) as never)
    expect(res.status).toBe(400)
  })

  it("courseId no string → 400", async () => {
    allowEditor()
    const res = await POST(jsonReq({ courseId: 123, title: "M" }) as never)
    expect(res.status).toBe(400)
  })

  it("body null → 400", async () => {
    allowEditor()
    const res = await POST(
      new Request("http://x/api/modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "null",
      }) as never
    )
    expect(res.status).toBe(400)
  })

  it("body inválido (JSON roto) → 400", async () => {
    allowEditor()
    const res = await POST(
      new Request("http://x/api/modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not json",
      }) as never
    )
    expect(res.status).toBe(400)
  })

  it("crea módulo con order=count y bump, 201", async () => {
    allowEditor()
    vi.mocked(db.module.count).mockResolvedValue(3 as never)
    vi.mocked(db.module.create).mockResolvedValue({ id: "m1", title: "M", order: 3 } as never)
    const res = await POST(jsonReq({ courseId: "c1", title: "  M  " }) as never)
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.module).toMatchObject({ id: "m1" })
    expect(db.module.count).toHaveBeenCalledWith({ where: { courseId: "c1" } })
    expect(db.module.create).toHaveBeenCalledWith({ data: { courseId: "c1", title: "M", order: 3 } })
    expect(bumpContentVersion).toHaveBeenCalledTimes(1)
  })

  it("500 y loggea Module create error", async () => {
    allowEditor()
    vi.mocked(db.$transaction).mockRejectedValue(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await POST(jsonReq({ courseId: "c1", title: "M" }) as never)
    expect(res.status).toBe(500)
    expect(spy).toHaveBeenCalledWith("Module create error:", expect.any(Error))
    spy.mockRestore()
  })
})
