import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { EscuchaInteractivo } from "./block-listening"

const block = {
  id: "b1",
  media: { source: "upload" as const, url: "https://x/a.mp3" },
  question: "¿Qué escuchaste?",
  options: [
    { text: "yu", correct: true },
    { text: "kwe", correct: false },
  ],
}

describe("EscuchaInteractivo", () => {
  it("renderiza la pregunta, las opciones y el audio cuando hay fuente", () => {
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    expect(screen.getByText("¿Qué escuchaste?")).toBeDefined()
    expect(screen.getByRole("radio", { name: "Opción 1 de la pregunta 1" })).toBeDefined()
    expect(screen.getByRole("radio", { name: "Opción 2 de la pregunta 1" })).toBeDefined()
    const audio = screen.getByLabelText("Audio del ejercicio") as HTMLAudioElement
    expect(audio.src).toContain("a.mp3")
    // ayuda para revisar cuando no hay selección
    expect(screen.getByText("Elige una opción para revisar")).toBeDefined()
  })

  it("muestra el aviso cuando el audio no tiene fuente", () => {
    const onAprobado = vi.fn()
    const sinAudio = { ...block, media: { source: "upload" as const } }
    render(<EscuchaInteractivo block={sinAudio} onAprobado={onAprobado} />)
    expect(screen.getByText("El audio del ejercicio no tiene fuente.")).toBeDefined()
    expect(screen.queryByLabelText("Audio del ejercicio")).toBeNull()
  })

  it("seleccionar una opción la marca como elegida (aria-checked)", async () => {
    const user = userEvent.setup()
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    await user.click(screen.getByLabelText("Opción 2 de la pregunta 1"))
    expect(screen.getByLabelText("Opción 2 de la pregunta 1")).toHaveAttribute("aria-checked", "true")
    expect(screen.getByLabelText("Opción 1 de la pregunta 1")).toHaveAttribute("aria-checked", "false")
    // la ayuda desaparece al haber selección
    expect(screen.queryByText("Elige una opción para revisar")).toBeNull()
  })

  it("responder bien aprueba, muestra ¡Correcto! y llama onAprobado(100)", async () => {
    const user = userEvent.setup()
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    await user.click(screen.getByLabelText("Opción 1 de la pregunta 1"))
    await user.click(screen.getByRole("button", { name: "Revisar" }))

    expect(screen.getByText("¡Correcto!")).toBeDefined()
    expect(screen.getByRole("status")).toBeDefined()
    expect(onAprobado).toHaveBeenCalledWith(100)
    // las opciones quedan deshabilitadas tras aprobar
    expect(screen.getByLabelText("Opción 1 de la pregunta 1")).toBeDisabled()
  })

  it("responder mal muestra el error y el botón 'Intentar de nuevo', sin notificar", async () => {
    const user = userEvent.setup()
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    await user.click(screen.getByLabelText("Opción 2 de la pregunta 1"))
    await user.click(screen.getByRole("button", { name: "Revisar" }))

    expect(screen.getByRole("alert")).toHaveTextContent("No era esa. Escuchá de nuevo.")
    expect(screen.getByRole("button", { name: /Intentar de nuevo/ })).toBeDefined()
    expect(onAprobado).not.toHaveBeenCalled()
  })

  it("intentar de nuevo: elegir otra opción resetea el error y vuelve a 'Revisar'", async () => {
    const user = userEvent.setup()
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    await user.click(screen.getByLabelText("Opción 2 de la pregunta 1"))
    await user.click(screen.getByRole("button", { name: "Revisar" }))
    expect(screen.getByRole("button", { name: /Intentar de nuevo/ })).toBeDefined()

    await user.click(screen.getByLabelText("Opción 1 de la pregunta 1"))
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByRole("button", { name: "Revisar" })).toBeDefined()
  })

  it("no revisa si no hay opción elegida (botón deshabilitado)", () => {
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)
    const btn = screen.getByRole("button", { name: "Revisar" })
    expect(btn).toBeDisabled()
    // Forzar enabled en el DOM para que React ejecute el handler con elegida null
    Object.defineProperty(btn, "disabled", { value: false, writable: true })
    btn.removeAttribute("disabled")
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    expect(onAprobado).not.toHaveBeenCalled()
  })

  it("navegación por teclado: ArrowDown avanza la selección", () => {
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    // elegir la primera para tener un punto de partida
    fireEvent.click(screen.getByLabelText("Opción 1 de la pregunta 1"))
    const first = screen.getByLabelText("Opción 1 de la pregunta 1")
    fireEvent.keyDown(first, { key: "ArrowDown" })

    expect(screen.getByLabelText("Opción 2 de la pregunta 1")).toHaveAttribute("aria-checked", "true")
  })

  it("navegación por teclado: ArrowUp/ArrowLeft retroceden (circular)", () => {
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    fireEvent.click(screen.getByLabelText("Opción 1 de la pregunta 1"))
    const first = screen.getByLabelText("Opción 1 de la pregunta 1")
    fireEvent.keyDown(first, { key: "ArrowUp" })

    // circular: de la primera a la última
    expect(screen.getByLabelText("Opción 2 de la pregunta 1")).toHaveAttribute("aria-checked", "true")
  })

  it("navegación por teclado: ArrowRight/ArrowLeft funcionan y wrap circular", () => {
    const onAprobado = vi.fn()
    const three = {
      ...block,
      options: [
        { text: "a", correct: true },
        { text: "b", correct: false },
        { text: "c", correct: false },
      ],
    }
    render(<EscuchaInteractivo block={three} onAprobado={onAprobado} />)

    fireEvent.click(screen.getByLabelText("Opción 3 de la pregunta 1"))
    const third = screen.getByLabelText("Opción 3 de la pregunta 1")
    fireEvent.keyDown(third, { key: "ArrowRight" })
    // wrap: de la última a la primera
    expect(screen.getByLabelText("Opción 1 de la pregunta 1")).toHaveAttribute("aria-checked", "true")

    const first = screen.getByLabelText("Opción 1 de la pregunta 1")
    fireEvent.keyDown(first, { key: "ArrowLeft" })
    // wrap: de la primera a la última
    expect(screen.getByLabelText("Opción 3 de la pregunta 1")).toHaveAttribute("aria-checked", "true")
  })

  it("tecla no de navegación no cambia la selección", () => {
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    fireEvent.click(screen.getByLabelText("Opción 1 de la pregunta 1"))
    const first = screen.getByLabelText("Opción 1 de la pregunta 1")
    fireEvent.keyDown(first, { key: "Enter" })
    expect(screen.getByLabelText("Opción 1 de la pregunta 1")).toHaveAttribute("aria-checked", "true")
  })

  it("la navegación por teclado mueve el foco al radio vecino", async () => {
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    fireEvent.click(screen.getByLabelText("Opción 1 de la pregunta 1"))
    const first = screen.getByLabelText("Opción 1 de la pregunta 1") as HTMLButtonElement
    first.focus()
    fireEvent.keyDown(first, { key: "ArrowDown" })

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText("Opción 2 de la pregunta 1"))
    })
  })

  it("moverOpcion resetea el estado de error a jugando", async () => {
    const user = userEvent.setup()
    const onAprobado = vi.fn()
    render(<EscuchaInteractivo block={block} onAprobado={onAprobado} />)

    await user.click(screen.getByLabelText("Opción 2 de la pregunta 1"))
    await user.click(screen.getByRole("button", { name: "Revisar" }))
    expect(screen.getByRole("alert")).toBeDefined()

    const wrong = screen.getByLabelText("Opción 2 de la pregunta 1") as HTMLButtonElement
    fireEvent.keyDown(wrong, { key: "ArrowDown" })
    expect(screen.queryByRole("alert")).toBeNull()
  })
})