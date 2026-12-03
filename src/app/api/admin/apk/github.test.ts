import { vi, describe, it, expect, beforeEach, afterEach } from "vitest"

import {
  getApkEnv,
  apkApiBase,
  apkHeaders,
  toApkRun,
  APK_WORKFLOW,
  APK_REF,
  APK_UPSTREAM_ERROR,
  APK_RUNS_UPSTREAM_ERROR,
} from "./github"

describe("apk github helpers", () => {
  beforeEach(() => {
    vi.stubEnv("APK_DISPATCH_TOKEN", "test-token")
    vi.stubEnv("APK_GITHUB_OWNER", "test-owner")
    vi.stubEnv("APK_GITHUB_REPO", "test-repo")
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe("getApkEnv", () => {
    it("retorna env cuando todas las vars presentes", () => {
      const env = getApkEnv()
      expect(env).toEqual({
        token: "test-token",
        owner: "test-owner",
        repo: "test-repo",
      })
    })

    it("null si falta token", () => {
      vi.stubEnv("APK_DISPATCH_TOKEN", "")
      expect(getApkEnv()).toBeNull()
    })

    it("null si falta owner", () => {
      vi.stubEnv("APK_GITHUB_OWNER", "")
      expect(getApkEnv()).toBeNull()
    })

    it("null si falta repo", () => {
      vi.stubEnv("APK_GITHUB_REPO", "")
      expect(getApkEnv()).toBeNull()
    })

    it("null si una var es undefined", () => {
      delete process.env.APK_GITHUB_REPO
      expect(getApkEnv()).toBeNull()
    })
  })

  describe("apkApiBase", () => {
    it("construye la URL base del workflow", () => {
      const env = getApkEnv()!
      expect(apkApiBase(env)).toBe(
        "https://api.github.com/repos/test-owner/test-repo/actions/workflows/apk-release.yml"
      )
    })
  })

  describe("apkHeaders", () => {
    it("retorna headers exactos con Bearer", () => {
      expect(apkHeaders("secret")).toEqual({
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: "Bearer secret",
      })
    })
  })

  describe("toApkRun", () => {
    it("mapea campos y quita extras", () => {
      const raw = {
        id: 101,
        status: "completed",
        conclusion: "success",
        created_at: "2026-11-09T03:00:00.000Z",
        updated_at: "2026-11-09T03:05:00.000Z",
        html_url: "https://github.com/o/r/actions/runs/101",
        inputs: { dry_run: true },
        head_sha: "deadbeef",
        run_number: 7,
      } as never
      expect(toApkRun(raw)).toEqual({
        id: 101,
        status: "completed",
        conclusion: "success",
        createdAt: "2026-11-09T03:00:00.000Z",
        updatedAt: "2026-11-09T03:05:00.000Z",
        inputs: { dry_run: true },
        htmlUrl: "https://github.com/o/r/actions/runs/101",
      })
    })

    it("conclusion null/undefined → null", () => {
      const raw = {
        id: 1,
        status: "in_progress",
        conclusion: null,
        created_at: "a",
        updated_at: "b",
        html_url: "u",
      } as never
      expect(toApkRun(raw).conclusion).toBeNull()

      const raw2 = {
        id: 2,
        status: "in_progress",
        created_at: "a",
        updated_at: "b",
        html_url: "u",
      } as never
      expect(toApkRun(raw2).conclusion).toBeNull()
    })

    it("inputs ausente → {}", () => {
      const raw = {
        id: 1,
        status: "s",
        created_at: "a",
        updated_at: "b",
        html_url: "u",
      } as never
      expect(toApkRun(raw).inputs).toEqual({})
    })

    it("inputs no-objeto → {}", () => {
      for (const v of [null, "str", 42, true]) {
        const raw = {
          id: 1,
          status: "s",
          created_at: "a",
          updated_at: "b",
          html_url: "u",
          inputs: v,
        } as never
        expect(toApkRun(raw).inputs).toEqual({})
      }
    })

  })

  describe("constantes", () => {
    it("APK_WORKFLOW / APK_REF / errores", () => {
      expect(APK_WORKFLOW).toBe("apk-release.yml")
      expect(APK_REF).toBe("main")
      expect(APK_UPSTREAM_ERROR).toBe("No se pudo disparar la generación de la APK")
      expect(APK_RUNS_UPSTREAM_ERROR).toBe(
        "No se pudo obtener el estado de las ejecuciones de la APK"
      )
    })
  })
})
