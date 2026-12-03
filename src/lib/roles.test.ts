import { describe, it, expect } from "vitest"
import { ROLES, isRole, canEdit, canAdminister, canAccessAdminPanel } from "./roles"

describe("roles", () => {
  it("ROLES contains the three known roles", () => {
    expect(ROLES).toEqual(["user", "editor", "admin"])
  })

  describe("isRole", () => {
    it("returns true for valid roles", () => {
      for (const r of ROLES) expect(isRole(r)).toBe(true)
    })
    it("returns false for invalid/empty/non-string values", () => {
      expect(isRole("")).toBe(false)
      expect(isRole("superadmin")).toBe(false)
      expect(isRole(null)).toBe(false)
      expect(isRole(undefined)).toBe(false)
      expect(isRole(42)).toBe(false)
      expect(isRole({})).toBe(false)
    })
  })

  describe("canEdit", () => {
    it("true for editor and admin", () => {
      expect(canEdit("editor")).toBe(true)
      expect(canEdit("admin")).toBe(true)
    })
    it("false for user, null, undefined, unknown", () => {
      expect(canEdit("user")).toBe(false)
      expect(canEdit(null)).toBe(false)
      expect(canEdit(undefined)).toBe(false)
      expect(canEdit("foo")).toBe(false)
    })
  })

  describe("canAdminister", () => {
    it("true only for admin", () => {
      expect(canAdminister("admin")).toBe(true)
      expect(canAdminister("editor")).toBe(false)
      expect(canAdminister("user")).toBe(false)
      expect(canAdminister(null)).toBe(false)
      expect(canAdminister(undefined)).toBe(false)
    })
  })

  describe("canAccessAdminPanel", () => {
    it("matches canEdit", () => {
      expect(canAccessAdminPanel("editor")).toBe(true)
      expect(canAccessAdminPanel("admin")).toBe(true)
      expect(canAccessAdminPanel("user")).toBe(false)
      expect(canAccessAdminPanel(null)).toBe(false)
    })
  })
})
