import { vi, describe, it, expect, beforeEach, afterEach } from "vitest"

import {
  SEED_WORKFLOW,
  SEED_REF,
  RUNS_UPSTREAM_ERROR,
  getSeedEnv,
  seedApiBase,
  seedHeaders,
  toSeedRun,
} from "./github"

describe("seed/github helpers [Fase D W1]", () => {
  describe("constants", () => {
    it("SEED_WORKFLOW", () => {
      expect(SEED_WORKFLOW).toBe("seed-content.yml")
    })
    it("SEED_REF", () => {
      expect(SEED_REF).toBe("main")
    })
    it("RUNS_UPSTREAM_ERROR", () => {
      expect(RUNS_UPSTREAM_ERROR).toBe("No se pudo obtener el estado de las ejecuciones")
    })
  })

  describe("getSeedEnv", () => {
    beforeEach(() => {
      vi.unstubAllEnvs()
    })
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    it("todas las piezas presentes → objeto env", () => {
      vi.stubEnv("SEED_DISPATCH_TOKEN", "test-token")
      vi.stubEnv("SEED_GITHUB_OWNER", "test-owner")
      vi.stubEnv("SEED_GITHUB_REPO", "test-repo")
      expect(getSeedEnv()).toEqual({
        token: "test-token",
        owner: "test-owner",
        repo: "test-repo",
      })
    })

    it("falta token → null", () => {
      vi.stubEnv("SEED_GITHUB_OWNER", "test-owner")
      vi.stubEnv("SEED_GITHUB_REPO", "test-repo")
      expect(getSeedEnv()).toBeNull()
    })

    it("falta owner → null", () => {
      vi.stubEnv("SEED_DISPATCH_TOKEN", "test-token")
      vi.stubEnv("SEED_GITHUB_REPO", "test-repo")
      expect(getSeedEnv()).toBeNull()
    })

    it("falta repo → null", () => {
      vi.stubEnv("SEED_DISPATCH_TOKEN", "test-token")
      vi.stubEnv("SEED_GITHUB_OWNER", "test-owner")
      expect(getSeedEnv()).toBeNull()
    })

    it("token vacío → null", () => {
      vi.stubEnv("SEED_DISPATCH_TOKEN", "")
      vi.stubEnv("SEED_GITHUB_OWNER", "test-owner")
      vi.stubEnv("SEED_GITHUB_REPO", "test-repo")
      expect(getSeedEnv()).toBeNull()
    })

    it("owner vacío → null", () => {
      vi.stubEnv("SEED_DISPATCH_TOKEN", "test-token")
      vi.stubEnv("SEED_GITHUB_OWNER", "")
      vi.stubEnv("SEED_GITHUB_REPO", "test-repo")
      expect(getSeedEnv()).toBeNull()
    })

    it("repo vacío → null", () => {
      vi.stubEnv("SEED_DISPATCH_TOKEN", "test-token")
      vi.stubEnv("SEED_GITHUB_OWNER", "test-owner")
      vi.stubEnv("SEED_GITHUB_REPO", "")
      expect(getSeedEnv()).toBeNull()
    })
  })

  describe("seedApiBase", () => {
    it("construye la URL base con owner/repo/workflow", () => {
      expect(
        seedApiBase({ token: "t", owner: "o", repo: "r" })
      ).toBe("https://api.github.com/repos/o/r/actions/workflows/seed-content.yml")
    })
  })

  describe("seedHeaders", () => {
    it("incluye Accept, Api-Version y Authorization Bearer", () => {
      expect(seedHeaders("tok")).toEqual({
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: "Bearer tok",
      })
    })
  })

  describe("toSeedRun", () => {
    it("objeto completo → forma propia", () => {
      const raw = {
        id: 1,
        status: "completed",
        conclusion: "success",
        created_at: "2026-11-09T03:00:00.000Z",
        updated_at: "2026-11-09T03:05:00.000Z",
        inputs: { dry_run: true },
        html_url: "https://github.com/o/r/actions/runs/1",
      }
      expect(toSeedRun(raw)).toEqual({
        id: 1,
        status: "completed",
        conclusion: "success",
        createdAt: "2026-11-09T03:00:00.000Z",
        updatedAt: "2026-11-09T03:05:00.000Z",
        inputs: { dry_run: true },
        htmlUrl: "https://github.com/o/r/actions/runs/1",
      })
    })

    it("inputs ausente → {}", () => {
      const raw = {
        id: 2,
        status: "in_progress",
        conclusion: null,
        created_at: "c",
        updated_at: "u",
        html_url: "h",
      }
      expect(toSeedRun(raw).inputs).toEqual({})
    })

    it("inputs null → {}", () => {
      const raw = {
        id: 3,
        status: "s",
        conclusion: undefined,
        created_at: "c",
        updated_at: "u",
        inputs: null,
        html_url: "h",
      }
      const out = toSeedRun(raw)
      expect(out.inputs).toEqual({})
      expect(out.conclusion).toBeNull()
    })

    it("inputs primitivo (string) → {}", () => {
      const raw = {
        id: 4,
        status: "s",
        created_at: "c",
        updated_at: "u",
        inputs: "str",
        html_url: "h",
      }
      expect(toSeedRun(raw).inputs).toEqual({})
    })

    it("inputs primitivo (number) → {}", () => {
      const raw = {
        id: 5,
        status: "s",
        created_at: "c",
        updated_at: "u",
        inputs: 42,
        html_url: "h",
      }
      expect(toSeedRun(raw).inputs).toEqual({})
    })

    it("inputs objeto anidado → se conserva", () => {
      const raw = {
        id: 6,
        status: "s",
        created_at: "c",
        updated_at: "u",
        inputs: { a: { b: 2 } },
        html_url: "h",
      }
      expect(toSeedRun(raw).inputs).toEqual({ a: { b: 2 } })
    })

    it("inputs array → se conserva (typeof object)", () => {
      const raw = {
        id: 7,
        status: "s",
        created_at: "c",
        updated_at: "u",
        inputs: [1, 2, 3],
        html_url: "h",
      }
      expect(toSeedRun(raw).inputs).toEqual([1, 2, 3])
    })

    it("conclusion undefined → null", () => {
      const raw = {
        id: 8,
        status: "s",
        created_at: "c",
        updated_at: "u",
        html_url: "h",
      }
      expect(toSeedRun(raw).conclusion).toBeNull()
    })

    it("conclusion null explícito → null", () => {
      const raw = {
        id: 9,
        status: "s",
        conclusion: null,
        created_at: "c",
        updated_at: "u",
        html_url: "h",
      }
      expect(toSeedRun(raw).conclusion).toBeNull()
    })

    it("conclusion con valor → se conserva", () => {
      const raw = {
        id: 10,
        status: "s",
        conclusion: "failure",
        created_at: "c",
        updated_at: "u",
        html_url: "h",
      }
      expect(toSeedRun(raw).conclusion).toBe("failure")
    })
  })
})
