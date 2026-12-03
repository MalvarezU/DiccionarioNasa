import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}))

import { db } from "@/lib/db"
import { GET } from "./route"
import { urlRequest } from "@/test/factories/request"

const future = new Date(Date.now() + 60_000)
const past = new Date(Date.now() - 60_000)

describe("GET /api/auth/verify", () => {
  beforeEach(() => vi.clearAllMocks())

  it("redirige con verify=error si no hay token", async () => {
    const res = await GET(urlRequest("http://localhost:3000/api/auth/verify"))
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toContain("verify=error")
    expect(db.user.findUnique).not.toHaveBeenCalled()
  })

  it("redirige con verify=error si el token no existe", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(null)
    const res = await GET(
      urlRequest("http://localhost:3000/api/auth/verify?token=abc")
    )
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toContain("verify=error")
    expect(db.user.update).not.toHaveBeenCalled()
  })

  it("redirige con verify=error si el token expiró", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u1",
      verifyExpires: past,
    } as never)
    const res = await GET(
      urlRequest("http://localhost:3000/api/auth/verify?token=abc")
    )
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toContain("verify=error")
    expect(db.user.update).not.toHaveBeenCalled()
  })

  it("verifica la cuenta y redirige con verified=1", async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: "u1",
      verifyExpires: future,
    } as never)
    vi.mocked(db.user.update).mockResolvedValue({} as never)

    const res = await GET(
      urlRequest("http://localhost:3000/api/auth/verify?token=abc")
    )
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toContain("verified=1")
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { emailVerified: expect.any(Date), verifyToken: null, verifyExpires: null },
    })
  })

  it("redirige con verify=error y loguea cuando la BD falla", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.mocked(db.user.findUnique).mockRejectedValue(new Error("boom"))

    const res = await GET(
      urlRequest("http://localhost:3000/api/auth/verify?token=abc")
    )
    expect(res.status).toBe(307)
    expect(res.headers.get("location")).toContain("verify=error")
    expect(spy).toHaveBeenCalledWith("Verify error:", expect.any(Error))
    spy.mockRestore()
  })
})