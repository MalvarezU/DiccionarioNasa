import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    passwordReset: { updateMany: vi.fn(), create: vi.fn() },
  },
}))

import { db } from "@/lib/db"
import { __resetRateLimitStore } from "@/lib/rate-limit"
import { POST } from "./route"
import { jsonRequest } from "@/test/factories/request"

function makeRequest(body: unknown) {
  return jsonRequest("http://localhost:3000/api/auth/recover", body)
}

const existingUser = { id: "u1", email: "v@x.com", name: "V", role: "user" }

describe("POST /api/auth/recover (anti-enumeración) [B1.4]", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetRateLimitStore()
    vi.unstubAllEnvs()
    global.fetch = vi.fn()
    vi.stubEnv("RESEND_API_KEY", "re_test")
    vi.stubEnv("NEXTAUTH_URL", "https://piiyaak.com")
    vi.mocked(global.fetch).mockResolvedValue(Response.json({ id: "m1" }) as never)
  })

  it("200 {ok:true} idéntico exista o no el usuario (no enumera)", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(existingUser as never)
    vi.mocked(db.passwordReset.updateMany).mockResolvedValue({ count: 0 } as never)
    vi.mocked(db.passwordReset.create).mockResolvedValue({} as never)
    const conUsuario = await POST(makeRequest({ email: "v@x.com" }))
    expect(conUsuario.status).toBe(200)
    expect(await conUsuario.json()).toEqual({ ok: true })

    vi.mocked(db.user.findUnique).mockResolvedValue(null)
    const sinUsuario = await POST(makeRequest({ email: "nadie@x.com" }))
    expect(sinUsuario.status).toBe(200)
    expect(await sinUsuario.json()).toEqual({ ok: true })
  })

  it("usuario existente: trimea el email, invalida previos y crea token de 1h", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(existingUser as never)
    vi.mocked(db.passwordReset.updateMany).mockResolvedValue({ count: 1 } as never)
    vi.mocked(db.passwordReset.create).mockResolvedValue({} as never)

    const res = await POST(makeRequest({ email: "  v@x.com  " }))
    expect(res.status).toBe(200)
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { email: "v@x.com" } })
    expect(db.passwordReset.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", usedAt: null },
      data: { usedAt: expect.any(Date) },
    })
    expect(db.passwordReset.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "u1",
          token: expect.any(String),
          expires: expect.any(Date),
        }),
      })
    )
    const created = vi.mocked(db.passwordReset.create).mock.calls[0]?.[0] as
      | { data: { expires: Date } }
      | undefined
    expect((created?.data.expires.getTime() ?? 0) - Date.now()).toBeGreaterThan(3_500_000)

    expect(global.fetch).toHaveBeenCalledWith("https://api.resend.com/emails", expect.anything())
    const [, init] = vi.mocked(global.fetch).mock.calls[0] as unknown as [
      string,
      { body: string },
    ]
    expect((JSON.parse(init.body) as { html: string }).html).toContain("/reset?token=")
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

  it("cuerpo JSON roto: 200 neutral sin tocar la BD", async () => {
    const res = await POST(makeRequest("{not json"))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(db.user.findUnique).not.toHaveBeenCalled()
  })

  it("email ausente, vacío, con espacios o no-string: 200 neutral sin BD", async () => {
    for (const body of [{}, { email: "   " }, { email: 42 }, { email: null }]) {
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
    const res = await POST(makeRequest({ email: "v@x.com" }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(errSpy).toHaveBeenCalledWith("Recover error:", expect.any(Error))
    errSpy.mockRestore()
  })
})
