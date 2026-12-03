import { vi, describe, it, expect, beforeEach } from "vitest"

vi.mock("@/lib/db", () => ({
  db: {
    dictionaryWord: { findMany: vi.fn() },
    auditLog: { findMany: vi.fn() },
  },
}))

vi.mock("@/lib/content-version", () => ({
  getContentVersion: vi.fn(),
}))

vi.mock("@/lib/media/word-sha256", () => ({
  resolveWordMediaSha256: vi.fn(),
}))

import { db } from "@/lib/db"
import { getContentVersion } from "@/lib/content-version"
import { resolveWordMediaSha256 } from "@/lib/media/word-sha256"
import { GET } from "./route"

const CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=300"

function word(id: string, status = "PUBLISHED", updatedAt = new Date("2026-09-02T00:00:00Z")) {
  return {
    id, spanish: "a", nasaYuwe: "b", pronunciation: null, audioUrl: null,
    illustrationUrl: null, culturalContext: null, category: null, examples: null,
    status, updatedAt,
  }
}

function encodeCursor(obj: unknown) {
  return Buffer.from(JSON.stringify(obj)).toString("base64url")
}

describe("GET /api/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getContentVersion).mockResolvedValue(41)
    vi.mocked(resolveWordMediaSha256).mockResolvedValue(new Map())
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([word("w1")] as never)
    vi.mocked(db.auditLog.findMany).mockResolvedValue([] as never)
  })

  it("200 con Cache-Control público", async () => {
    const res = await GET(new Request("http://x/api/sync") as never)
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toBe(CACHE_CONTROL)
  })

  it("default limit 500 → take 501", async () => {
    await GET(new Request("http://x/api/sync") as never)
    expect(db.dictionaryWord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 501 })
    )
  })

  it("limit clamp max 1000", async () => {
    await GET(new Request("http://x/api/sync?limit=5000") as never)
    expect(db.dictionaryWord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 1001 })
    )
  })

  it("limit min 1", async () => {
    await GET(new Request("http://x/api/sync?limit=0") as never)
    expect(db.dictionaryWord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 2 })
    )
  })

  it("limit NaN → default 500", async () => {
    await GET(new Request("http://x/api/sync?limit=abc") as never)
    expect(db.dictionaryWord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 501 })
    )
  })

  it("limit negativo → default? Math.max(1, floor(-5)) = 1? Actually floor(-5)=-5, max(1,-5)=1, min(1000,1)=1 → take 2", async () => {
    await GET(new Request("http://x/api/sync?limit=-5") as never)
    expect(db.dictionaryWord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 2 })
    )
  })

  it("where PUBLISHED + updatedAt gt since (default epoch)", async () => {
    await GET(new Request("http://x/api/sync") as never)
    const call = vi.mocked(db.dictionaryWord.findMany).mock.calls[0][0] as any
    expect(call.where.AND).toEqual([
      { status: "PUBLISHED" },
      { updatedAt: { gt: new Date(0) } },
    ])
  })

  it("since válido filtra", async () => {
    const t0 = new Date("2026-09-01T00:00:00Z")
    await GET(new Request(`http://x/api/sync?since=${t0.toISOString()}`) as never)
    const call = vi.mocked(db.dictionaryWord.findMany).mock.calls[0][0] as any
    expect(call.where.AND[1]).toEqual({ updatedAt: { gt: t0 } })
  })

  it("since inválido → epoch", async () => {
    await GET(new Request("http://x/api/sync?since=notadate") as never)
    const call = vi.mocked(db.dictionaryWord.findMany).mock.calls[0][0] as any
    expect(call.where.AND[1]).toEqual({ updatedAt: { gt: new Date(0) } })
  })

  it("cursor válido → keyset OR filter", async () => {
    const c = { updatedAt: "2026-09-01T00:00:00.000Z", id: "w0" }
    await GET(new Request(`http://x/api/sync?cursor=${encodeCursor(c)}`) as never)
    const call = vi.mocked(db.dictionaryWord.findMany).mock.calls[0][0] as any
    expect(call.where.AND[1]).toEqual({
      OR: [
        { updatedAt: { gt: new Date(c.updatedAt) } },
        { updatedAt: { equals: new Date(c.updatedAt) }, id: { gt: c.id } },
      ],
    })
  })

  it("cursor inválido → since filter (epoch)", async () => {
    await GET(new Request("http://x/api/sync?cursor=!!!") as never)
    const call = vi.mocked(db.dictionaryWord.findMany).mock.calls[0][0] as any
    expect(call.where.AND[1]).toEqual({ updatedAt: { gt: new Date(0) } })
  })

  it("cursor con updatedAt NaN → invalid → null", async () => {
    const c = { updatedAt: "nope", id: "w0" }
    await GET(new Request(`http://x/api/sync?cursor=${encodeCursor(c)}`) as never)
    const call = vi.mocked(db.dictionaryWord.findMany).mock.calls[0][0] as any
    expect(call.where.AND[1]).toEqual({ updatedAt: { gt: new Date(0) } })
  })

  it("cursor sin campos → invalid", async () => {
    const c = { foo: 1 }
    await GET(new Request(`http://x/api/sync?cursor=${encodeCursor(c)}`) as never)
    const call = vi.mocked(db.dictionaryWord.findMany).mock.calls[0][0] as any
    expect(call.where.AND[1]).toEqual({ updatedAt: { gt: new Date(0) } })
  })

  it("orderBy updatedAt asc, id asc", async () => {
    await GET(new Request("http://x/api/sync") as never)
    const call = vi.mocked(db.dictionaryWord.findMany).mock.calls[0][0] as any
    expect(call.orderBy).toEqual([{ updatedAt: "asc" }, { id: "asc" }])
  })

  it("hasMore false → nextCursor null", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([word("w1")] as never)
    const res = await GET(new Request("http://x/api/sync?limit=2") as never)
    const body = await res.json()
    expect(body.nextCursor).toBeNull()
    expect(body.words).toHaveLength(1)
  })

  it("hasMore true → nextCursor string y page sliced", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([word("w1"), word("w2"), word("w3")] as never)
    const res = await GET(new Request("http://x/api/sync?limit=2") as never)
    const body = await res.json()
    expect(body.words).toHaveLength(2)
    expect(typeof body.nextCursor).toBe("string")
    // decode
    const c = JSON.parse(Buffer.from(body.nextCursor, "base64url").toString())
    expect(c.id).toBe("w2")
  })

  it("nextCursor updatedAt serializado", async () => {
    const d = new Date("2026-09-02T00:00:00Z")
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([word("w1", "PUBLISHED", d), word("w2", "PUBLISHED", d)] as never)
    const res = await GET(new Request("http://x/api/sync?limit=1") as never)
    const body = await res.json()
    const c = JSON.parse(Buffer.from(body.nextCursor, "base64url").toString())
    expect(c.updatedAt).toBe(d.toISOString())
  })

  it("nextCursor updatedAt string cuando no es Date", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([
      { ...word("w1"), updatedAt: "2026-09-02T00:00:00Z" },
      { ...word("w2"), updatedAt: "2026-09-02T00:00:00Z" },
    ] as never)
    const res = await GET(new Request("http://x/api/sync?limit=1") as never)
    const body = await res.json()
    const c = JSON.parse(Buffer.from(body.nextCursor, "base64url").toString())
    expect(c.updatedAt).toBe("2026-09-02T00:00:00Z")
  })

  it("removedIds incluye archived defense + tombstones, dedup", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([
      word("w1"),
      word("w2", "ARCHIVED"),
      word("w3", "archived"),
    ] as never)
    vi.mocked(db.auditLog.findMany).mockResolvedValue([{ entityId: "w9", changes: JSON.stringify({ deleted: { status: "PUBLISHED" } }) }, { entityId: "w2", changes: JSON.stringify({ deleted: { status: "PUBLISHED" } }) }] as never)
    const res = await GET(new Request("http://x/api/sync") as never)
    const body = await res.json()
    expect(body.removedIds).toEqual(expect.arrayContaining(["w2", "w3", "w9"]))
    // dedup set
    const set = new Set(body.removedIds)
    expect(set.size).toBe(body.removedIds.length)
  })

  it("tombstone con entityId null se omite", async () => {
    vi.mocked(db.auditLog.findMany).mockResolvedValue([{ entityId: null, changes: null }, { entityId: "w9", changes: JSON.stringify({ deleted: { status: "PUBLISHED" } }) }] as never)
    const res = await GET(new Request("http://x/api/sync") as never)
    const body = await res.json()
    expect(body.removedIds).toEqual(["w9"])
  })

  it("visible excluye archived", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([
      word("w1"),
      word("w2", "ARCHIVED"),
    ] as never)
    vi.mocked(resolveWordMediaSha256).mockResolvedValue(new Map())
    await GET(new Request("http://x/api/sync") as never)
    // resolveWordMediaSha256 called with visible only
    const arg = vi.mocked(resolveWordMediaSha256).mock.calls[0][0]
    expect(arg).toHaveLength(1)
    expect((arg as any)[0].id).toBe("w1")
  })

  it("words mapping incluye hashes", async () => {
    const hashes = new Map([["w1", { audioSha256: "aa", illustrationSha256: "bb" }]])
    vi.mocked(resolveWordMediaSha256).mockResolvedValue(hashes as never)
    const res = await GET(new Request("http://x/api/sync") as never)
    const body = await res.json()
    expect(body.words[0].audioSha256).toBe("aa")
    expect(body.words[0].illustrationSha256).toBe("bb")
  })

  it("hashes null si no presente", async () => {
    vi.mocked(resolveWordMediaSha256).mockResolvedValue(new Map() as never)
    const res = await GET(new Request("http://x/api/sync") as never)
    const body = await res.json()
    expect(body.words[0].audioSha256).toBeNull()
    expect(body.words[0].illustrationSha256).toBeNull()
  })

  it("updatedAt string si no Date", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([
      { ...word("w1"), updatedAt: "2026-09-02T00:00:00Z" },
    ] as never)
    const res = await GET(new Request("http://x/api/sync") as never)
    const body = await res.json()
    expect(body.words[0].updatedAt).toBe("2026-09-02T00:00:00Z")
  })

  it("contentVersion y serverTime", async () => {
    vi.mocked(getContentVersion).mockResolvedValue(7)
    const res = await GET(new Request("http://x/api/sync") as never)
    const body = await res.json()
    expect(body.contentVersion).toBe("7")
    expect(typeof body.serverTime).toBe("string")
  })

  it("tombstone pagination multiple pages", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ entityId: `e${i}`, createdAt: new Date("2026-09-01T00:00:00Z"), id: `a${i}`, changes: JSON.stringify({ deleted: { status: "PUBLISHED" } }) }))
    const page2 = [{ entityId: "last", createdAt: new Date("2026-09-02T00:00:00Z"), id: "z", changes: JSON.stringify({ deleted: { status: "PUBLISHED" } }) }]
    vi.mocked(db.auditLog.findMany)
      .mockResolvedValueOnce(page1 as never)
      .mockResolvedValueOnce(page2 as never)
    const res = await GET(new Request("http://x/api/sync") as never)
    const body = await res.json()
    expect(body.removedIds).toContain("last")
    expect(db.auditLog.findMany).toHaveBeenCalledTimes(2)
  })

  it("tombstone filter createdAt gt since on first page", async () => {
    const t0 = new Date("2026-09-01T00:00:00Z")
    await GET(new Request(`http://x/api/sync?since=${t0.toISOString()}`) as never)
    const call = vi.mocked(db.auditLog.findMany).mock.calls[0][0] as any
    expect(call.where.createdAt).toEqual({ gt: t0 })
  })

  it("tombstone cursor filter after first page", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ entityId: `e${i}`, createdAt: new Date("2026-09-01T00:00:00Z"), id: `a${i}`, changes: JSON.stringify({ deleted: { status: "PUBLISHED" } }) }))
    vi.mocked(db.auditLog.findMany)
      .mockResolvedValueOnce(page1 as never)
      .mockResolvedValueOnce([] as never)
    await GET(new Request("http://x/api/sync") as never)
    const secondCall = vi.mocked(db.auditLog.findMany).mock.calls[1][0] as any
    expect(secondCall.where).toMatchObject({
      action: "DELETE",
      entity: "DictionaryWord",
    })
    // cursor filter OR
    expect(secondCall.where.OR).toBeDefined()
  })

  it("auditLog query includes action/entity", async () => {
    await GET(new Request("http://x/api/sync") as never)
    const call = vi.mocked(db.auditLog.findMany).mock.calls[0][0] as any
    expect(call.where.action).toBe("DELETE")
    expect(call.where.entity).toBe("DictionaryWord")
    expect(call.select).toEqual({ entityId: true, createdAt: true, id: true, changes: true })
    expect(call.orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }])
    expect(call.take).toBe(1000)
  })

  it("500 si falla db", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockRejectedValue(new Error("db"))
    const res = await GET(new Request("http://x/api/sync") as never)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ message: "Error interno del servidor" })
  })

  it("500 si getContentVersion falla", async () => {
    vi.mocked(getContentVersion).mockRejectedValue(new Error("cv"))
    const res = await GET(new Request("http://x/api/sync") as never)
    expect(res.status).toBe(500)
  })

  it("500 si resolveWordMediaSha256 falla", async () => {
    vi.mocked(resolveWordMediaSha256).mockRejectedValue(new Error("sha"))
    const res = await GET(new Request("http://x/api/sync") as never)
    expect(res.status).toBe(500)
  })

  it("words array empty → nextCursor null", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([] as never)
    const res = await GET(new Request("http://x/api/sync") as never)
    const body = await res.json()
    expect(body.words).toEqual([])
    expect(body.nextCursor).toBeNull()
  })

  it("hasMore with last undefined? page empty → no nextCursor", async () => {
    vi.mocked(db.dictionaryWord.findMany).mockResolvedValue([] as never)
    const res = await GET(new Request("http://x/api/sync?limit=2") as never)
    const body = await res.json()
    expect(body.nextCursor).toBeNull()
  })
})
