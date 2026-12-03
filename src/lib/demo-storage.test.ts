import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  getLocalFavorites,
  toggleLocalFavorite,
  isLocalFavorite,
  getLocalFavoritesWithWord,
  getLocalHistory,
  recordLocalHistory,
  clearLocalHistory,
  getLocalHistoryWithWord,
  syncFavoritesToApi,
  syncHistoryToApi,
} from "./demo-storage"

describe("demo-storage", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  describe("favorites", () => {
    it("getLocalFavorites empty initially", () => {
      expect(getLocalFavorites("u1")).toEqual([])
    })

    it("toggleLocalFavorite adds and returns true, then removes and returns false", () => {
      const added = toggleLocalFavorite("u1", "w1")
      expect(added).toBe(true)
      expect(isLocalFavorite("u1", "w1")).toBe(true)
      expect(getLocalFavorites("u1")).toHaveLength(1)
      expect(getLocalFavorites("u1")[0].wordId).toBe("w1")

      const removed = toggleLocalFavorite("u1", "w1")
      expect(removed).toBe(false)
      expect(isLocalFavorite("u1", "w1")).toBe(false)
      expect(getLocalFavorites("u1")).toHaveLength(0)
    })

    it("isolates favorites by user", () => {
      toggleLocalFavorite("u1", "w1")
      toggleLocalFavorite("u2", "w2")
      expect(getLocalFavorites("u1").map((f) => f.wordId)).toEqual(["w1"])
      expect(getLocalFavorites("u2").map((f) => f.wordId)).toEqual(["w2"])
      expect(isLocalFavorite("u1", "w2")).toBe(false)
    })

    it("getLocalFavoritesWithWord maps and sorts by createdAt desc", () => {
      toggleLocalFavorite("u1", "w1")
      toggleLocalFavorite("u1", "w2")
      const getWord = (id: string) => ({ id, label: id.toUpperCase() })
      const res = getLocalFavoritesWithWord("u1", getWord)
      expect(res).toHaveLength(2)
      for (const r of res) expect(r.word).toEqual({ id: r.wordId, label: r.wordId.toUpperCase() })
      expect(res[0].createdAt >= res[1].createdAt).toBe(true)
    })
  })

  describe("history", () => {
    it("getLocalHistory empty initially", () => {
      expect(getLocalHistory("u1")).toEqual([])
    })

    it("recordLocalHistory creates new entry", () => {
      recordLocalHistory("u1", "w1")
      const h = getLocalHistory("u1")
      expect(h).toHaveLength(1)
      expect(h[0].wordId).toBe("w1")
    })

    it("recordLocalHistory updates existing entry createdAt", async () => {
      recordLocalHistory("u1", "w1")
      const before = getLocalHistory("u1")[0].createdAt
      await new Promise((r) => setTimeout(r, 5))
      recordLocalHistory("u1", "w1")
      const after = getLocalHistory("u1")
      expect(after).toHaveLength(1)
      expect(after[0].createdAt).not.toBe(before)
    })

    it("clearLocalHistory removes only that user's entries", () => {
      recordLocalHistory("u1", "w1")
      recordLocalHistory("u2", "w2")
      clearLocalHistory("u1")
      expect(getLocalHistory("u1")).toEqual([])
      expect(getLocalHistory("u2")).toHaveLength(1)
    })

    it("getLocalHistoryWithWord maps and sorts desc", () => {
      recordLocalHistory("u1", "w1")
      recordLocalHistory("u1", "w2")
      const getWord = (id: string) => id
      const res = getLocalHistoryWithWord("u1", getWord)
      expect(res).toHaveLength(2)
      expect(res[0].createdAt >= res[1].createdAt).toBe(true)
      expect(res.map((r) => r.word)).toContain("w1")
    })
  })

  describe("sync helpers", () => {
    it("syncFavoritesToApi with no favorites resolves without fetch", async () => {
      const fetchMock = vi.fn()
      global.fetch = fetchMock as any
      await syncFavoritesToApi("u1")
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it("syncFavoritesToApi posts each favorite", async () => {
      toggleLocalFavorite("u1", "w1")
      toggleLocalFavorite("u1", "w2")
      const fetchMock = vi.fn().mockResolvedValue(new Response())
      global.fetch = fetchMock as any
      await syncFavoritesToApi("u1")
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/dictionary/favorites",
        expect.objectContaining({ method: "POST" })
      )
    })

    it("syncFavoritesToApi swallows fetch errors", async () => {
      toggleLocalFavorite("u1", "w1")
      const fetchMock = vi.fn().mockRejectedValue(new Error("offline"))
      global.fetch = fetchMock as any
      await expect(syncFavoritesToApi("u1")).resolves.toBeUndefined()
    })

    it("syncHistoryToApi with no history resolves without fetch", async () => {
      const fetchMock = vi.fn()
      global.fetch = fetchMock as any
      await syncHistoryToApi("u1")
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it("syncHistoryToApi posts each history entry", async () => {
      recordLocalHistory("u1", "w1")
      recordLocalHistory("u1", "w2")
      const fetchMock = vi.fn().mockResolvedValue(new Response())
      global.fetch = fetchMock as any
      await syncHistoryToApi("u1")
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/dictionary/history",
        expect.objectContaining({ method: "POST" })
      )
    })

    it("syncHistoryToApi swallows fetch errors", async () => {
      recordLocalHistory("u1", "w1")
      const fetchMock = vi.fn().mockRejectedValue(new Error("offline"))
      global.fetch = fetchMock as any
      await expect(syncHistoryToApi("u1")).resolves.toBeUndefined()
    })
  })
})
