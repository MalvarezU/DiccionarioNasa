import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn(), update: vi.fn() },
  },
}))

import { db } from "@/lib/db"
import { __resetRateLimitStore } from "@/lib/rate-limit"
import { POST } from "./route"
import { jsonRequest } from "@/test/factories/request"

function makeRequest(body: unknown) {
  return jsonRequest("http://localhost:3000/api/auth/verify-request", body)
}

const pendingUser = { id: "u2", email: "n@x.com", emailVerified: null }
const verifiedUser = { id: "u1", email: "v@x.com", emailVerified: new Date() }

describe("POST /api/auth/verify-request (anti-enumeración) [B1.2]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetRateLimitStore()
    vi.unstubAllEnvs()
    global.fetch = vi.fn()
    vi.stubEnv("RESEND_API_KEY", "re_test")
    vi.stubEnv("NEXTAUTH_URL", "https://piiyaak.com")
    vi.mocked(global.fetch).mockResolvedValue(Response.json({ id: "m1" }) as never)
  })

  it("200 neutral sin usuario y con usuario ya verificado (no reenvía)", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(null)
    const sinUsuario = await POST(makeRequest({ email: "nadie@x.com" }))
    expect(sinUsuario.status).toBe(200)
    expect(await sinUsuario.json()).toEqual({ ok: true })

    vi.mocked(db.user.findUnique).mockResolvedValue(verifiedUser as never)
    const verificado = await POST(makeRequest({ email: "v@x.com" }))
    expect(verificado.status).toBe(200)
    expect(await verificado.json()).toEqual({ ok: true })
    expect(db.user.update).not.toHaveBeenCalled()
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("usuario pendiente: trimea el email, crea token de 24h y envía enlace", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(pendingUser as never)
    vi.mocked(db.user.update).mockResolvedValue({} as never)

    const res = await POST(makeRequest({ email: "  n@x.com " }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { email: "n@x.com" } })
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u2" },
      data: expect.objectContaining({
        verifyToken: expect.any(String),
        verifyExpires: expect.any(Date),
      }),
    })
    const updated = vi.mocked(db.user.update).mock.calls[0]?.[0] as
      | { data: { verifyExpires: Date } }
      | undefined
    expect((updated?.data.verifyExpires.getTime() ?? 0) - Date.now()).toBeGreaterThan(
      23 * 3_600_000
    )

    expect(global.fetch).toHaveBeenCalledWith("https://api.resend.com/emails", expect.anything())
    const [, init] = vi.mocked(global.fetch).mock.calls[0] as unknown as [
      string,
      { body: string },
    ]
    expect((JSON.parse(init.body) as { html: string }).html).toContain("/api/auth/verify?token=")
  })

  it("rate limit: 429 tras 5 intentos por minuto", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(null)
    for (let i = 0; i < 5; i++) {
      const res = await POST(makeRequest({ email: `u${i}@x.com` }))
      expect(res.status).toBe(200)
    }
    const limited = await POST(makeRequest({ email: "otro@x.com" }))
    expect(limited.status).toBe(429)
    expect(limited.headers.get("Retry-After")).toBeTruthy()
    expect(await limited.json()).toMatchObject({
      message: expect.stringContaining("Demasiadas"),
    })
    expect(db.user.findUnique).toHaveBeenCalledTimes(5)
  })

  it("cuerpo JSON roto o email ausente/vacío/no-string: 200 neutral sin BD", async () => {
    const roto = await POST(makeRequest("{not json"))
    expect(roto.status).toBe(200)
    expect(await roto.json()).toEqual({ ok: true })

    for (const body of [{}, { email: "   " }, { email: 42 }]) {
      __resetRateLimitStore()
      const res = await POST(makeRequest(body))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true })
    }
    expect(db.user.findUnique).not.toHaveBeenCalled()
  })

  it("error inesperado: 200 neutral con log (no filtra información)", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.mocked(db.user.findUnique).mockRejectedValue(new Error("db down"))
    const res = await POST(makeRequest({ email: "n@x.com" }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(errSpy).toHaveBeenCalledWith("Verify request error:", expect.any(Error))
    errSpy.mockRestore()
  })
})
