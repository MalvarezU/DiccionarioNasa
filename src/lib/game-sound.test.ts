import { describe, it, expect, vi, beforeEach } from "vitest"

function makeAudio() {
  const oscillator = {
    type: "sine" as OscillatorType,
    frequency: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }
  const gain = {
    gain: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
  }
  const ctx: any = {
    currentTime: 2,
    state: "running",
    destination: {},
    resume: vi.fn(),
    createOscillator: vi.fn(() => oscillator),
    createGain: vi.fn(() => gain),
  }
  const ctor = vi.fn(function () {
    return ctx
  })
  return { ctor, ctx, oscillator, gain }
}

describe("game-sound", () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it("isSoundMuted defaults to false and reads localStorage", async () => {
    const { isSoundMuted, setSoundMuted } = await import("./game-sound")
    expect(isSoundMuted()).toBe(false)
    setSoundMuted(true)
    expect(isSoundMuted()).toBe(true)
    setSoundMuted(false)
    expect(isSoundMuted()).toBe(false)
  })

  it("tolerates blocked storage", async () => {
    const spyGet = vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    const spySet = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    const spyRemove = vi.spyOn(localStorage, "removeItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    const { isSoundMuted, setSoundMuted } = await import("./game-sound")
    expect(isSoundMuted()).toBe(false)
    expect(() => setSoundMuted(true)).not.toThrow()
    expect(() => setSoundMuted(false)).not.toThrow()
    spyGet.mockRestore()
    spySet.mockRestore()
    spyRemove.mockRestore()
  })

  it("play* are no-ops when muted", async () => {
    const audio = makeAudio()
    ;(globalThis as any).AudioContext = audio.ctor
    ;(window as any).AudioContext = audio.ctor
    const { setSoundMuted, playCorrect, playWrong, playWin, playStreakTier, playGameSound } =
      await import("./game-sound")
    setSoundMuted(true)
    playCorrect()
    playWrong()
    playWin()
    playStreakTier(1)
    playStreakTier(2)
    playGameSound("correct")
    expect(audio.ctor).not.toHaveBeenCalled()
    expect(audio.ctx.createOscillator).not.toHaveBeenCalled()
  })

  it("play* are no-ops without AudioContext", async () => {
    delete (globalThis as any).AudioContext
    delete (window as any).AudioContext
    delete (window as any).webkitAudioContext
    const { playCorrect, playWrong, playWin } = await import("./game-sound")
    expect(() => {
      playCorrect()
      playWrong()
      playWin()
    }).not.toThrow()
  })

  it("uses webkitAudioContext fallback", async () => {
    const audio = makeAudio()
    delete (globalThis as any).AudioContext
    delete (window as any).AudioContext
    ;(window as any).webkitAudioContext = audio.ctor
    const { playCorrect } = await import("./game-sound")
    playCorrect()
    expect(audio.ctx.createOscillator).toHaveBeenCalled()
  })

  it("playCorrect calls oscillator once", async () => {
    const audio = makeAudio()
    ;(globalThis as any).AudioContext = audio.ctor
    ;(window as any).AudioContext = audio.ctor
    const { playCorrect } = await import("./game-sound")
    playCorrect()
    expect(audio.ctx.createOscillator).toHaveBeenCalledTimes(1)
    expect(audio.ctx.createGain).toHaveBeenCalledTimes(1)
    expect(audio.oscillator.start).toHaveBeenCalled()
    expect(audio.oscillator.stop).toHaveBeenCalled()
    expect(audio.gain.connect).toHaveBeenCalled()
  })

  it("playWrong calls oscillator once", async () => {
    const audio = makeAudio()
    ;(globalThis as any).AudioContext = audio.ctor
    ;(window as any).AudioContext = audio.ctor
    const { playWrong } = await import("./game-sound")
    playWrong()
    expect(audio.ctx.createOscillator).toHaveBeenCalledTimes(1)
  })

  it("playWin calls oscillator three times", async () => {
    const audio = makeAudio()
    ;(globalThis as any).AudioContext = audio.ctor
    ;(window as any).AudioContext = audio.ctor
    const { playWin } = await import("./game-sound")
    playWin()
    expect(audio.ctx.createOscillator).toHaveBeenCalledTimes(3)
  })

  it("playStreakTier tier 1 once, tier 2 twice", async () => {
    const audio = makeAudio()
    ;(globalThis as any).AudioContext = audio.ctor
    ;(window as any).AudioContext = audio.ctor
    const { playStreakTier } = await import("./game-sound")
    playStreakTier(1)
    expect(audio.ctx.createOscillator).toHaveBeenCalledTimes(1)
    playStreakTier(2)
    expect(audio.ctx.createOscillator).toHaveBeenCalledTimes(3)
  })

  it("playGameSound dispatches by kind", async () => {
    const audio = makeAudio()
    ;(globalThis as any).AudioContext = audio.ctor
    ;(window as any).AudioContext = audio.ctor
    const { playGameSound } = await import("./game-sound")
    playGameSound("correct")
    playGameSound("wrong")
    playGameSound("win")
    expect(audio.ctx.createOscillator).toHaveBeenCalledTimes(1 + 1 + 3)
  })

  it("resumes suspended context", async () => {
    const audio = makeAudio()
    audio.ctx.state = "suspended"
    ;(globalThis as any).AudioContext = audio.ctor
    ;(window as any).AudioContext = audio.ctor
    const { playCorrect } = await import("./game-sound")
    playCorrect()
    expect(audio.ctx.resume).toHaveBeenCalled()
  })

  it("swallows errors thrown during tone playback", async () => {
    const audio = makeAudio()
    audio.ctx.createOscillator.mockImplementation(() => {
      throw new Error("boom")
    })
    ;(globalThis as any).AudioContext = audio.ctor
    ;(window as any).AudioContext = audio.ctor
    const { playCorrect } = await import("./game-sound")
    expect(() => playCorrect()).not.toThrow()
  })

  it("getContext returns null when constructor throws", async () => {
    const ctor = vi.fn(function () {
      throw new Error("no audio")
    })
    ;(globalThis as any).AudioContext = ctor
    ;(window as any).AudioContext = ctor
    const { playCorrect } = await import("./game-sound")
    expect(() => playCorrect()).not.toThrow()
    expect(ctor).toHaveBeenCalled()
  })
})
