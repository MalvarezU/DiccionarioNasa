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

import { requireAdmin, requireRole } from "@/lib/auth"
import { db } from "@/lib/db"
import { bumpContentVersion } from "@/lib/content-version"
import { PATCH, DELETE } from "./route"

const editorSession = { user: { id: "e1", role: "editor" } } as never
const adminSession = { user: { id: "a1", role: "admin" } } as never

const params = (id: string) => ({ params: Promise.resolve({ id }) })

function jsonReq(body: unknown, method = "PATCH"): Request {
  return new Request("http://x/api/modules/m1", {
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

describe("PATCH /api/modules/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.$transaction).mockImplementation(async (fn: any) => (typeof fn === "function" ? fn(db) : fn))
  })

  it("exige rol editor", async () => {
    denyRole()
    const res = await PATCH(jsonReq({ title: "T" }) as never, params("m1"))
    expect(res.status).toBe(403)
    expect(db.module.update).not.toHaveBeenCalled()
  })

  it("body vacío {} → 400 Nada que actualizar", async () => {
    allowEditor()
    const res = await PATCH(jsonReq({}) as never, params("m1"))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.message).toBe("Nada que actualizar")
  })

  it("JSON roto → 400", async () => {
    allowEditor()
    const res = await PATCH(
      new Request("http://x/api/modules/m1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }) as never,
      params("m1")
    )
    expect(res.status).toBe(400)
  })

  it("solo campos inválidos → 400", async () => {
    allowEditor()
    const res = await PATCH(jsonReq({ foo: "bar", title: "   ", order: -1 }) as never, params("m1"))
    expect(res.status).toBe(400)
  })

  it("title vacío no se incluye → 400 si nada más", async () => {
    allowEditor()
    const res = await PATCH(jsonReq({ title: "   " }) as never, params("m1"))
    expect(res.status).toBe(400)
  })

  it("order no entero → ignorado", async () => {
    allowEditor()
    vi.mocked(db.module.update).mockResolvedValue({ id: "m1" } as never)
    const res = await PATCH(jsonReq({ title: "T", order: 1.5 }) as never, params("m1"))
    expect(res.status).toBe(200)
    const arg = vi.mocked(db.module.update).mock.calls[0]![0] as { data: Record<string, unknown> }
    expect(arg.data).not.toHaveProperty("order")
    expect(arg.data.title).toBe("T")
  })

  it("actualiza title (trim) y order, bump, 200", async () => {
    allowEditor()
    vi.mocked(db.module.update).mockResolvedValue({ id: "m1", title: "Nuevo", order: 2 } as never)
    const res = await PATCH(jsonReq({ title: "  Nuevo  ", order: 2 }) as never, params("m1"))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.module).toMatchObject({ id: "m1" })
    expect(db.module.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "m1" }, data: { title: "Nuevo", order: 2 } })
    )
    expect(bumpContentVersion).toHaveBeenCalledTimes(1)
  })

  it("order 0 válido", async () => {
    allowEditor()
    vi.mocked(db.module.update).mockResolvedValue({ id: "m1" } as never)
    const res = await PATCH(jsonReq({ order: 0 }) as never, params("m1"))
    expect(res.status).toBe(200)
    expect(db.module.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { order: 0 } })
    )
  })

  it("500 y loggea Module update error", async () => {
    allowEditor()
    vi.mocked(db.module.update).mockRejectedValue(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await PATCH(jsonReq({ title: "T" }) as never, params("m1"))
    expect(res.status).toBe(500)
    expect(spy).toHaveBeenCalledWith("Module update error:", expect.any(Error))
    spy.mockRestore()
  })
})

describe("DELETE /api/modules/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.$transaction).mockImplementation(async (fn: any) => (typeof fn === "function" ? fn(db) : fn))
  })

  it("exige admin", async () => {
    denyAdmin()
    const res = await DELETE({} as never, params("m1"))
    expect(res.status).toBe(403)
    expect(db.module.update).not.toHaveBeenCalled()
  })

  it("borrado lógico: deletedAt + auditLog DELETE + bump, 200", async () => {
    allowAdmin()
    vi.mocked(db.module.update).mockResolvedValue({ id: "m1" } as never)
    vi.mocked(db.auditLog.create).mockResolvedValue({} as never)
    const res = await DELETE({} as never, params("m1"))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ success: true })
    expect(db.module.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "m1" },
        data: expect.objectContaining({ deletedAt: expect.any(Date) }),
      })
    )
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "DELETE", entity: "Module", entityId: "m1", userId: "a1" }),
      })
    )
    expect(bumpContentVersion).toHaveBeenCalledTimes(1)
  })

  it("500 y loggea Module delete error", async () => {
    allowAdmin()
    vi.mocked(db.$transaction).mockRejectedValue(new Error("boom"))
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await DELETE({} as never, params("m1"))
    expect(res.status).toBe(500)
    expect(spy).toHaveBeenCalledWith("Module delete error:", expect.any(Error))
    spy.mockRestore()
  })
})
