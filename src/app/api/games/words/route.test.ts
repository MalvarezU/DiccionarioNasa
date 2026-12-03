import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/db", () => ({
  db: {
    $queryRawUnsafe: vi.fn(),
  },
}))

import { db } from "@/lib/db"
import { GET } from "./route"

function req(qs = "") {
  return new Request(`http://x/api/games/words${qs ? "?" + qs : ""}`) as never
}

describe("GET /api/games/words", () => {
  beforeEach(() => vi.clearAllMocks())

  it("defaults count=12", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([{ id: "w1" }])
    const res = await GET(req())
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.total).toBe(1)
    const [, count] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, number]
    expect(count).toBe(12)
  })

  it("pide N aleatorias publicadas", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([{ id: "w1" }, { id: "w2" }])
    const res = await GET(req("count=8"))
    const body = await res.json()
    expect(body.total).toBe(2)
    const [sql, count] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, number]
    expect(count).toBe(8)
    expect(sql).toContain("PUBLISHED")
    expect(sql).toContain("RAND()")
  })

  it("limita count a 1..48 (99→48)", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=99"))
    const [, count] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, number]
    expect(count).toBe(48)
  })

  it("count=0 → 1", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=0"))
    const [, count] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, number]
    expect(count).toBe(1)
  })

  it("count negativo → 1", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=-5"))
    const [, count] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, number]
    expect(count).toBe(1)
  })

  it("count NaN → default 12", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=abc"))
    const [, count] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, number]
    expect(count).toBe(12)
  })

  it("count infinito → default 12", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=Infinity"))
    const [, count] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, number]
    expect(count).toBe(12)
  })

  it("excluye ids, orden NOT IN antes de LIMIT", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=24&exclude=a,b"))
    const [, ...args] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, ...Array<string | number>]
    expect(args).toEqual(["a", "b", 24])
  })

  it("exclude vacíos filtrados", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=8&exclude=, ,a"))
    const [, ...args] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, ...Array<string | number>]
    expect(args).toEqual(["a", 8])
  })

  it("exclude limitado a EXCLUDE_MAX (64)", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    const many = Array.from({ length: 70 }, (_, i) => `id${i}`).join(",")
    await GET(req(`count=8&exclude=${many}`))
    const [sql] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string]
    // solo 64 placeholders de exclude + 1 de limit
    const placeholders = (sql.match(/\?/g) || []).length
    expect(placeholders).toBe(65)
  })

  it("exclude acepta 64 ids mientras count se topa en 48", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    const many = Array.from({ length: 64 }, (_, i) => `id${i}`).join(",")
    await GET(req(`count=99&exclude=${many}`))
    const [sql, ...args] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, ...Array<string | number>]
    const placeholders = (sql.match(/\?/g) || []).length
    // 64 exclude + 1 limit
    expect(placeholders).toBe(65)
    // count topado en 48 (último arg)
    expect(args[args.length - 1]).toBe(48)
    expect(args).toHaveLength(65)
  })

  it("withAudio=1 filtra audioUrl IS NOT NULL", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=12&withAudio=1"))
    const [sql, count] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, number]
    expect(sql).toContain("audioUrl IS NOT NULL")
    expect(count).toBe(12)
  })

  it("sin withAudio no filtra por audio", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=8"))
    const [sql] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string]
    expect(sql).not.toContain("audioUrl IS NOT NULL")
  })

  it("combina withAudio + exclude", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([])
    await GET(req("count=8&exclude=a,b&withAudio=1"))
    const [sql, ...args] = vi.mocked(db.$queryRawUnsafe).mock.calls[0] as unknown as [string, ...Array<string | number>]
    expect(sql).toContain("audioUrl IS NOT NULL")
    expect(sql).toContain("NOT IN")
    expect(args).toEqual(["a", "b", 8])
  })

  it("500 si falla db", async () => {
    vi.mocked(db.$queryRawUnsafe).mockRejectedValue(new Error("db"))
    const res = await GET(req("count=8"))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body).toEqual({ words: [], total: 0, message: "Error interno del servidor" })
  })

  it("devuelve words y total", async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValue([{ id: "w1", spanish: "hola" }] as never)
    const res = await GET(req("count=8"))
    const body = await res.json()
    expect(body.words).toHaveLength(1)
    expect(body.total).toBe(1)
  })
})
