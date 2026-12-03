import { vi, describe, it, expect, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/auth", () => ({
  requireAdmin: vi.fn(),
}))

import { requireAdmin } from "@/lib/auth"
import { NextRequest } from "next/server"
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

function upstreamRuns() {
  return {
    total_count: 42,
    workflow_runs: [
      {
        id: 101,
        status: "completed",
        conclusion: "success",
        created_at: "2026-11-09T03:00:00.000Z",
        updated_at: "2026-11-09T03:05:00.000Z",
        html_url: "https://github.com/o/r/actions/runs/101",
        inputs: { dry_run: true },
        head_sha: "deadbeef",
        run_number: 7,
        actor: { login: "someone" },
      },
      {
        id: 100,
        status: "in_progress",
        conclusion: null,
        created_at: "2026-11-08T03:00:00.000Z",
        updated_at: "2026-11-08T03:01:00.000Z",
        html_url: "https://github.com/o/r/actions/runs/100",
      },
    ],
  }
}

describe("GET /api/admin/apk/runs", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("APK_DISPATCH_TOKEN", "test-token")
    vi.stubEnv("APK_GITHUB_OWNER", "test-owner")
    vi.stubEnv("APK_GITHUB_REPO", "test-repo")
    global.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(upstreamRuns()), { status: 200 })
    )
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("sin sesión admin → 401 y fetch no llamado", async () => {
    deny()

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs"))

    expect(res.status).toBe(401)
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("lista mockeada → forma mínima exacta sin campos internos", async () => {
    allow()

    const res = await GET(
      new NextRequest("http://x/api/admin/apk/runs?per_page=10&page=1")
    )
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({
      runs: [
        {
          id: 101,
          status: "completed",
          conclusion: "success",
          createdAt: "2026-11-09T03:00:00.000Z",
          updatedAt: "2026-11-09T03:05:00.000Z",
          inputs: { dry_run: true },
          htmlUrl: "https://github.com/o/r/actions/runs/101",
        },
        {
          id: 100,
          status: "in_progress",
          conclusion: null,
          createdAt: "2026-11-08T03:00:00.000Z",
          updatedAt: "2026-11-08T03:01:00.000Z",
          inputs: {},
          htmlUrl: "https://github.com/o/r/actions/runs/100",
        },
      ],
      totalCount: 42,
      page: 1,
      per_page: 10,
    })
    const [, init] = vi.mocked(global.fetch).mock.calls[0] as [string, RequestInit]
    const headers = init.headers as Record<string, string>
    expect(headers).toMatchObject({
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    })
    expect(headers.Authorization).toBe("Bearer test-token")
    expect(JSON.stringify(body)).not.toContain("test-token")
  })

  it("defaults cuando faltan params", async () => {
    allow()

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs"))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.page).toBe(1)
    expect(body.per_page).toBe(10)
    const [url] = vi.mocked(global.fetch).mock.calls[0] as [string]
    expect(url).toContain("per_page=10")
    expect(url).toContain("page=1")
  })

  it("clamping per_page > 30 → 30", async () => {
    allow()

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs?per_page=99&page=2"))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.per_page).toBe(30)
    expect(body.page).toBe(2)
  })

  it("per_page no numérico → default 10", async () => {
    allow()

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs?per_page=abc"))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.per_page).toBe(10)
  })

  it("page no entero → default 1", async () => {
    allow()

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs?page=1.5"))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.page).toBe(1)
  })

  it("page < 1 → default 1", async () => {
    allow()

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs?page=0"))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.page).toBe(1)
  })

  it("upstream sin workflow_runs/total_count → defaults", async () => {
    allow()
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({}), { status: 200 })
    )

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs"))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.runs).toEqual([])
    expect(body.totalCount).toBe(0)
  })

  it("upstream !ok → 502 genérico", async () => {
    allow()
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "UPSTREAM_SECRET_MARKER" }), {
        status: 500,
      })
    )

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs"))
    const body = await res.json()

    expect(res.status).toBe(502)
    expect(body).toEqual({ message: "No se pudo obtener el estado de las ejecuciones de la APK" })
    expect(JSON.stringify(body)).not.toContain("UPSTREAM_SECRET_MARKER")
  })

  it("fallo de red → 502", async () => {
    allow()
    vi.mocked(global.fetch).mockRejectedValueOnce(new Error("fetch failed"))

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs"))
    const body = await res.json()

    expect(res.status).toBe(502)
    expect(body).toEqual({ message: "No se pudo obtener el estado de las ejecuciones de la APK" })
  })

  it("sin env → 500", async () => {
    allow()
    vi.stubEnv("APK_DISPATCH_TOKEN", "")

    const res = await GET(new NextRequest("http://x/api/admin/apk/runs"))
    const body = await res.json()

    expect(res.status).toBe(500)
    expect(body).toEqual({ message: "Error interno del servidor" })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("verifica URL base", async () => {
    allow()

    await GET(new NextRequest("http://x/api/admin/apk/runs?per_page=5&page=2"))

    const [url] = vi.mocked(global.fetch).mock.calls[0] as [string]
    expect(url).toBe(
      "https://api.github.com/repos/test-owner/test-repo/actions/workflows/apk-release.yml/runs?per_page=5&page=2"
    )
  })
})
