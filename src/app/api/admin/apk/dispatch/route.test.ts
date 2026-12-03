import { vi, describe, it, expect, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/auth", () => ({
  requireAdmin: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  db: { auditLog: { create: vi.fn() } },
}))

import { requireAdmin } from "@/lib/auth"
import { db } from "@/lib/db"
import { POST } from "./route"

const adminSession = {
  user: { id: "admin1", name: "Admin", email: "admin@nasayuwe.com", role: "admin" },
} as never

function allow() {
  vi.mocked(requireAdmin).mockResolvedValue({ session: adminSession, error: null })
}

function deny() {
  vi.mocked(requireAdmin).mockResolvedValue({
    session: null,
    error: Response.json({ message: "No autorizado" }, { status: 401 }),
  })
}

function post(body: unknown, raw?: string) {
  if (raw !== undefined) {
    return POST(
      new Request("http://localhost:3000/api/admin/apk/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: raw,
      })
    )
  }
  return POST(
    new Request("http://localhost:3000/api/admin/apk/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  )
}

function fetchMock204() {
  return vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
}

describe("POST /api/admin/apk/dispatch", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("APK_DISPATCH_TOKEN", "test-token")
    vi.stubEnv("APK_GITHUB_OWNER", "test-owner")
    vi.stubEnv("APK_GITHUB_REPO", "test-repo")
    global.fetch = fetchMock204()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("sin sesión admin → 401 y fetch a GitHub no llamado", async () => {
    deny()

    const res = await post({ dry_run: true })
    const body = await res.json()

    expect(res.status).toBe(401)
    expect(body).toEqual({ message: "No autorizado" })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("cuerpo no-JSON → 400 Cuerpo de la solicitud inválido", async () => {
    allow()

    const res = await post(null, "{not json")
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body).toEqual({ message: "Cuerpo de la solicitud inválido" })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("campo desconocido → 400 (zod strict)", async () => {
    allow()

    const res = await post({ foo: 1 })
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body).toHaveProperty("message")
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("dry_run no booleano → 400", async () => {
    allow()

    const res = await post({ dry_run: "sí" })
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body).toHaveProperty("message")
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("cuerpo primitivo → 400 con path 'body'", async () => {
    allow()

    const res = await post(42 as never)
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.message).toContain("body:")
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("sin env → 500 sin llamar a GitHub", async () => {
    allow()
    vi.stubEnv("APK_DISPATCH_TOKEN", "")

    const res = await post({ dry_run: true })
    const body = await res.json()

    expect(res.status).toBe(500)
    expect(body).toEqual({ message: "Error interno del servidor" })
    expect(global.fetch).not.toHaveBeenCalled()
    expect(db.auditLog.create).not.toHaveBeenCalled()
  })

  it("GitHub 204 → 202 con correlationId uuid v4 y audit APK_DISPATCH", async () => {
    allow()

    const res = await post({ dry_run: false })
    const body = await res.json()

    expect(res.status).toBe(202)
    expect(body.run).toBeNull()
    expect(body.status).toBe("dispatched")
    expect(body.ref).toBe("main")
    expect(body.inputs).toEqual({ dry_run: false })
    expect(typeof body.correlationId).toBe("string")
    expect(body.correlationId).toHaveLength(36)

    expect(db.auditLog.create).toHaveBeenCalledTimes(1)
    const auditData = vi.mocked(db.auditLog.create).mock.calls[0][0] as {
      data: Record<string, unknown>
    }
    expect(auditData.data.action).toBe("APK_DISPATCH")
    expect(auditData.data.entity).toBe("ApkRelease")
    expect(auditData.data.entityId).toBe("latest")
    expect(auditData.data.userId).toBe("admin1")
    const changes = JSON.parse(auditData.data.changes as string)
    expect(changes.ref).toBe("main")
    expect(changes.inputs).toEqual({ dry_run: false })
    expect(changes.correlationId).toBe(body.correlationId)
  })

  it("body vacío → dry_run default true", async () => {
    allow()

    const res = await post({})
    const body = await res.json()

    expect(res.status).toBe(202)
    expect(body.inputs).toEqual({ dry_run: true })
    const [, init] = vi.mocked(global.fetch).mock.calls[0] as [string, RequestInit]
    const sent = JSON.parse(init.body as string)
    expect(sent).toEqual({ ref: "main", inputs: { dry_run: true } })
  })

  it("GitHub non-204 → 502 genérico sin filtrar upstream", async () => {
    allow()
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "UPSTREAM_SECRET_MARKER" }), {
        status: 422,
      })
    )

    const res = await post({ dry_run: true })
    const body = await res.json()

    expect(res.status).toBe(502)
    expect(body).toEqual({ message: "No se pudo disparar la generación de la APK" })
    expect(JSON.stringify(body)).not.toContain("UPSTREAM_SECRET_MARKER")
    expect(db.auditLog.create).not.toHaveBeenCalled()
  })

  it("fallo de red → 502 y sin audit", async () => {
    allow()
    vi.mocked(global.fetch).mockRejectedValueOnce(new Error("fetch failed"))

    const res = await post({ dry_run: true })
    const body = await res.json()

    expect(res.status).toBe(502)
    expect(body).toEqual({ message: "No se pudo disparar la generación de la APK" })
    expect(db.auditLog.create).not.toHaveBeenCalled()
  })

  it("verifica URL y headers hacia GitHub", async () => {
    allow()

    await post({ dry_run: true })

    const [url, init] = vi.mocked(global.fetch).mock.calls[0] as [string, RequestInit]
    expect(url).toBe(
      "https://api.github.com/repos/test-owner/test-repo/actions/workflows/apk-release.yml/dispatches"
    )
    const headers = init.headers as Record<string, string>
    expect(headers).toMatchObject({
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    })
  })
})
