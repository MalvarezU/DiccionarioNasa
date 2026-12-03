import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, act } from "@testing-library/react"
import { reducer, useToast, toast } from "./use-toast"

describe("reducer", () => {
  it("ADD_TOAST adds a toast", () => {
    const t = { id: "1", title: "a", open: true } as never
    const next = reducer({ toasts: [] }, { type: "ADD_TOAST", toast: t } as never)
    expect(next.toasts).toEqual([t])
  })

  it("ADD_TOAST limits to TOAST_LIMIT (1)", () => {
    const t1 = { id: "1", title: "a", open: true } as never
    const t2 = { id: "2", title: "b", open: true } as never
    const s1 = reducer({ toasts: [] }, { type: "ADD_TOAST", toast: t1 } as never)
    const s2 = reducer(s1, { type: "ADD_TOAST", toast: t2 } as never)
    expect(s2.toasts).toHaveLength(1)
    expect(s2.toasts[0].id).toBe("2")
  })

  it("UPDATE_TOAST updates matching toast", () => {
    const t = { id: "1", title: "a", open: true } as never
    const s = reducer({ toasts: [t] }, { type: "UPDATE_TOAST", toast: { id: "1", title: "b" } } as never)
    expect(s.toasts[0].title).toBe("b")
  })

  it("UPDATE_TOAST leaves non-matching toasts", () => {
    const t = { id: "1", title: "a", open: true } as never
    const s = reducer({ toasts: [t] }, { type: "UPDATE_TOAST", toast: { id: "2", title: "b" } } as never)
    expect(s.toasts[0].title).toBe("a")
  })

  it("DISMISS_TOAST with toastId sets open false", () => {
    const t = { id: "1", title: "a", open: true } as never
    const s = reducer({ toasts: [t] }, { type: "DISMISS_TOAST", toastId: "1" } as never)
    expect(s.toasts[0].open).toBe(false)
  })

  it("DISMISS_TOAST without toastId dismisses all", () => {
    const t1 = { id: "1", title: "a", open: true } as never
    const t2 = { id: "2", title: "b", open: true } as never
    const s = reducer({ toasts: [t1, t2] }, { type: "DISMISS_TOAST", toastId: undefined } as never)
    expect(s.toasts.every((t: { open?: boolean }) => t.open === false)).toBe(true)
  })

  it("REMOVE_TOAST with toastId removes that toast", () => {
    const t1 = { id: "1", title: "a", open: true } as never
    const t2 = { id: "2", title: "b", open: true } as never
    const s = reducer({ toasts: [t1, t2] }, { type: "REMOVE_TOAST", toastId: "1" } as never)
    expect(s.toasts).toHaveLength(1)
    expect(s.toasts[0].id).toBe("2")
  })

  it("REMOVE_TOAST without toastId clears all", () => {
    const t = { id: "1", title: "a", open: true } as never
    const s = reducer({ toasts: [t] }, { type: "REMOVE_TOAST", toastId: undefined } as never)
    expect(s.toasts).toHaveLength(0)
  })
})

describe("useToast", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    const { result, unmount } = renderHook(() => useToast())
    act(() => {
      result.current.dismiss()
    })
    act(() => {
      vi.advanceTimersByTime(1000000)
    })
    unmount()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("starts with empty toasts", () => {
    const { result } = renderHook(() => useToast())
    expect(result.current.toasts).toEqual([])
  })

  it("toast() adds a toast", () => {
    const { result } = renderHook(() => useToast())
    act(() => {
      result.current.toast({ title: "hello" } as never)
    })
    expect(result.current.toasts).toHaveLength(1)
    expect(result.current.toasts[0].title).toBe("hello")
    expect(result.current.toasts[0].open).toBe(true)
  })

  it("toast() returns id, dismiss, update", () => {
    const { result } = renderHook(() => useToast())
    let returned: { id: string; dismiss: () => void; update: (p: unknown) => void }
    act(() => {
      returned = result.current.toast({ title: "t" } as never) as never
    })
    expect(returned!.id).toBeDefined()
    expect(typeof returned!.dismiss).toBe("function")
    expect(typeof returned!.update).toBe("function")
  })

  it("dismiss sets open false and removes after delay", () => {
    const { result } = renderHook(() => useToast())
    let id: string
    act(() => {
      const r = result.current.toast({ title: "t" } as never)
      id = r.id
    })
    act(() => {
      result.current.dismiss(id)
    })
    expect(result.current.toasts[0].open).toBe(false)
    act(() => {
      vi.advanceTimersByTime(1000000)
    })
    expect(result.current.toasts).toHaveLength(0)
  })

  it("toast().dismiss works", () => {
    const { result } = renderHook(() => useToast())
    let handle: { dismiss: () => void }
    act(() => {
      handle = result.current.toast({ title: "t" } as never) as never
    })
    act(() => {
      handle.dismiss()
    })
    expect(result.current.toasts[0].open).toBe(false)
  })

  it("toast().update changes the toast", () => {
    const { result } = renderHook(() => useToast())
    let handle: { id: string; update: (p: unknown) => void }
    act(() => {
      handle = result.current.toast({ title: "t" } as never) as never
    })
    act(() => {
      handle.update({ id: handle.id, title: "updated" })
    })
    expect(result.current.toasts[0].title).toBe("updated")
  })

  it("dismiss() without id dismisses all", () => {
    const { result } = renderHook(() => useToast())
    act(() => {
      result.current.toast({ title: "t" } as never)
    })
    act(() => {
      result.current.dismiss()
    })
    expect(result.current.toasts[0].open).toBe(false)
  })

  it("onOpenChange(false) dismisses the toast", () => {
    const { result } = renderHook(() => useToast())
    act(() => {
      result.current.toast({ title: "t" } as never)
    })
    act(() => {
      (result.current.toasts[0] as { onOpenChange: (o: boolean) => void }).onOpenChange(false)
    })
    expect(result.current.toasts[0].open).toBe(false)
  })

  it("onOpenChange(true) does nothing", () => {
    const { result } = renderHook(() => useToast())
    act(() => {
      result.current.toast({ title: "t" } as never)
    })
    act(() => {
      (result.current.toasts[0] as { onOpenChange: (o: boolean) => void }).onOpenChange(true)
    })
    expect(result.current.toasts[0].open).toBe(true)
  })

  it("cleans up listener on unmount", () => {
    const { unmount } = renderHook(() => useToast())
    unmount()
  })
})
