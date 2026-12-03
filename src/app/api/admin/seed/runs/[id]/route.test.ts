import { vi, describe, it, expect, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/auth", () => ({
  requireAdmin: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  db: {},
}))

import { requireAdmin } from "@/lib/auth"
import { GET } from "./route"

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

describe("GET /api/admin/seed/runs/[id] [Fase D W1]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("SEED_DISPATCH_TOKEN", "test-token")
    vi.stubEnv("SEED_GITHUB_OWNER", "test-owner")
    vi.stubEnv("SEED_GITHUB_REPO", "test-repo")
    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 123,
          status: "completed",
          conclusion: "success",
          created_at: "2026-11-09T03:00:00.000Z",
          updated_at: "2026-11-09T03:05:00.000Z",
          html_url: "https://github.com/o/r/actions/runs/123",
          inputs: { dry_run: true },
        }),
        { status: 200 }
      )
    )
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("sin sesión admin → 401 y fetch a GitHub no llamado", async () => {
    deny()

    const res = await GET(new Request("http://x/api/admin/seed/runs/123"), {
      params: Promise.resolve({ id: "123" }),
    } as never)

    expect(res.status).toBe(401)
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("id no numérico → 400 sin llamar a GitHub", async () => {
    allow()

    const res = await GET(new Request("http://x/api/admin/seed/runs/abc"), {
      params: Promise.resolve({ id: "abc" }),
    } as never)
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body).toEqual({ message: "`id` debe ser un identificador numérico" })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("id vacío → 400", async () => {
    allow()

    const res = await GET(new Request("http://x/api/admin/seed/runs/"), {
      params: Promise.resolve({ id: "" }),
    } as never)

    expect(res.status).toBe(400)
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("env faltante → 500 sin llamar a GitHub", async () => {
    allow()
    vi.stubEnv("SEED_DISPATCH_TOKEN", "")

    const res = await GET(new Request("http://x/api/admin/seed/runs/123"), {
      params: Promise.resolve({ id: "123" }),
    } as never)
    const body = await res.json()

    expect(res.status).toBe(500)
    expect(body).toEqual({ message: "Error interno del servidor" })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("fallo de red hacia GitHub → 502 genérico", async () => {
    allow()
    vi.mocked(global.fetch).mockRejectedValueOnce(new Error("fetch failed"))

    const res = await GET(new Request("http://x/api/admin/seed/runs/123"), {
      params: Promise.resolve({ id: "123" }),
    } as never)
    const body = await res.json()

    expect(res.status).toBe(502)
    expect(body).toEqual({ message: "No se pudo obtener el estado de las ejecuciones" })
  })

  it("upstream 404 → propio 404", async () => {
    allow()
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Not Found" }), { status: 404 })
    )

    const res = await GET(new Request("http://x/api/admin/seed/runs/999"), {
      params: Promise.resolve({ id: "999" }),
    } as never)
    const body = await res.json()

    expect(res.status).toBe(404)
    expect(body).toEqual({ message: "Ejecución no encontrada" })
  })

  it("upstream !ok (500) → 502 genérico sin filtrar cuerpo", async () => {
    allow()
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "UPSTREAM_SECRET_MARKER" }), {
        status: 500,
      })
    )

    const res = await GET(new Request("http://x/api/admin/seed/runs/123"), {
      params: Promise.resolve({ id: "123" }),
    } as never)
    const body = await res.json()

    expect(res.status).toBe(502)
    expect(body).toEqual({ message: "No se pudo obtener el estado de las ejecuciones" })
    expect(JSON.stringify(body)).not.toContain("UPSTREAM_SECRET_MARKER")
  })

  it("éxito → toSeedRun con forma mínima", async () => {
    allow()

    const res = await GET(new Request("http://x/api/admin/seed/runs/123"), {
      params: Promise.resolve({ id: "123" }),
    } as never)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({
      id: 123,
      status: "completed",
      conclusion: "success",
      createdAt: "2026-11-09T03:00:00.000Z",
      updatedAt: "2026-11-09T03:05:00.000Z",
      inputs: { dry_run: true },
      htmlUrl: "https://github.com/o/r/actions/runs/123",
    })
  })

  it("verifica URL upstream incluye el id", async () => {
    allow()

    await GET(new Request("http://x/api/admin/seed/runs/123"), {
      params: Promise.resolve({ id: "123" }),
    } as never)

    const [url] = vi.mocked(global.fetch).mock.calls[0] as [string]
    expect(url).toContain("/runs/123")
  })

  it("upstream 200 sin inputs → inputs {}", async () => {
    allow()
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 7,
          status: "in_progress",
          conclusion: null,
          created_at: "2026-11-09T03:00:00.000Z",
          updated_at: "2026-11-09T03:01:00.000Z",
          html_url: "https://github.com/o/r/actions/runs/7",
        }),
        { status: 200 }
      )
    )

    const res = await GET(new Request("http://x/api/admin/seed/runs/7"), {
      params: Promise.resolve({ id: "7" }),
    } as never)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.inputs).toEqual({})
    expect(body.conclusion).toBeNull()
  })
})
