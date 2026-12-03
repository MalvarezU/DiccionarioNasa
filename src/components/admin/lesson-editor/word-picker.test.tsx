import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { WordPicker } from "./word-picker"

const RESULTADO = {
  id: "w1",
  spanish: "Casa",
  nasaYuwe: "Yat",
  pronunciation: "yat",
  category: "sustantivo",
}

describe("WordPicker", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    global.fetch = vi.fn()
  })

  it("renderiza el título por defecto y el input de búsqueda", () => {
    render(<WordPicker onElegir={vi.fn()} />)
    expect(screen.getByText("Buscar palabra")).toBeDefined()
    expect(screen.getByLabelText("Buscar palabra en el diccionario")).toBeDefined()
  })

  it("acepta etiquetaTitulo personalizado", () => {
    render(<WordPicker onElegir={vi.fn()} etiquetaTitulo="Elegir palabra" />)
    expect(screen.getByText("Elegir palabra")).toBeDefined()
  })

  it("no muestra el botón cerrar si no se pasa onCerrar", () => {
    render(<WordPicker onElegir={vi.fn()} />)
    expect(screen.queryByRole("button", { name: "Cerrar selector" })).toBeNull()
  })

  it("llama onCerrar al clickear el botón cerrar", async () => {
    const user = userEvent.setup()
    const onCerrar = vi.fn()
    render(<WordPicker onElegir={vi.fn()} onCerrar={onCerrar} />)
    await user.click(screen.getByRole("button", { name: "Cerrar selector" }))
    expect(onCerrar).toHaveBeenCalled()
  })

  it("no busca con menos de 2 caracteres y no muestra 'Sin resultados'", async () => {
    const fetchMock = vi.fn()
    global.fetch = fetchMock
    render(<WordPicker onElegir={vi.fn()} />)

    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "c" },
    })

    await new Promise((r) => setTimeout(r, 400))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByText(/Sin resultados/)).toBeNull()
  })

  it("busca tras el debounce y muestra los resultados", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({ results: [RESULTADO] }) as never
    )
    global.fetch = fetchMock

    render(<WordPicker onElegir={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "ca" },
    })

    // estado de carga inmediato
    expect(screen.getByText("Buscando…")).toBeDefined()

    await waitFor(() => expect(screen.getByText("Yat")).toBeDefined(), { timeout: 2000 })
    expect(fetchMock).toHaveBeenCalledWith("/api/dictionary/search?q=ca")
    expect(screen.getByText("⇄ Casa")).toBeDefined()
    expect(screen.getByText("sustantivo")).toBeDefined()
  })

  it("muestra 'Sin resultados' cuando la búsqueda devuelve vacío", async () => {
    global.fetch = vi.fn().mockResolvedValue(Response.json({ results: [] }) as never)

    render(<WordPicker onElegir={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "zz" },
    })

    await waitFor(
      () => expect(screen.getByText(/Sin resultados para “zz”/)).toBeDefined(),
      { timeout: 2000 }
    )
  })

  it("trata body.results no-array como lista vacía", async () => {
    global.fetch = vi.fn().mockResolvedValue(Response.json({}) as never)

    render(<WordPicker onElegir={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "zz" },
    })

    await waitFor(
      () => expect(screen.getByText(/Sin resultados para “zz”/)).toBeDefined(),
      { timeout: 2000 }
    )
  })

  it("muestra el mensaje de error cuando la búsqueda falla (status)", async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 500 }))

    render(<WordPicker onElegir={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "ca" },
    })

    await waitFor(
      () => expect(screen.getByText("No se pudo buscar. Intenta de nuevo.")).toBeDefined(),
      { timeout: 2000 }
    )
  })

  it("muestra el mensaje de error cuando fetch rechaza", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("net"))

    render(<WordPicker onElegir={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "ca" },
    })

    await waitFor(
      () => expect(screen.getByText("No se pudo buscar. Intenta de nuevo.")).toBeDefined(),
      { timeout: 2000 }
    )
  })

  it("al elegir un resultado llama onElegir con la palabra", async () => {
    const user = userEvent.setup()
    const onElegir = vi.fn()
    global.fetch = vi.fn().mockResolvedValue(Response.json({ results: [RESULTADO] }) as never)

    render(<WordPicker onElegir={onElegir} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "ca" },
    })

    await waitFor(() => expect(screen.getByRole("button", { name: /Yat/ })).toBeDefined(), {
      timeout: 2000,
    })
    await user.click(screen.getByRole("button", { name: /Yat/ }))
    expect(onElegir).toHaveBeenCalledWith(expect.objectContaining({ id: "w1", nasaYuwe: "Yat" }))
  })

  it("limpia el timeout anterior al cambiar el query rápidamente", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ results: [] }) as never)
    global.fetch = fetchMock

    render(<WordPicker onElegir={vi.fn()} />)
    const input = screen.getByLabelText("Buscar palabra en el diccionario")
    fireEvent.change(input, { target: { value: "ca" } })
    // segundo cambio antes del debounce: dispara el cleanup (clearTimeout)
    fireEvent.change(input, { target: { value: "cas" } })

    await waitFor(() => expect(fetchMock).toHaveBeenCalled(), { timeout: 2000 })
    // solo la última búsqueda se ejecuta
    expect(fetchMock).toHaveBeenCalledWith("/api/dictionary/search?q=cas")
  })

  it("limpia el timeout al desmontar antes del debounce", () => {
    const { unmount } = render(<WordPicker onElegir={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "ca" },
    })
    unmount()
  })

  it("desmontar sin haber buscado no explota (cleanup con timeout null)", () => {
    const { unmount } = render(<WordPicker onElegir={vi.fn()} />)
    unmount()
  })

  it("no renderiza el badge cuando la palabra no tiene categoría", async () => {
    const sinCat = { ...RESULTADO, id: "w2", category: null }
    global.fetch = vi.fn().mockResolvedValue(Response.json({ results: [sinCat] }) as never)

    render(<WordPicker onElegir={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "ca" },
    })

    await waitFor(() => expect(screen.getByText("Yat")).toBeDefined(), { timeout: 2000 })
    expect(screen.queryByText("sustantivo")).toBeNull()
  })

  it("cleanup sin timeout pendiente (rama falsa de clearTimeout)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ results: [] }) as never)
    global.fetch = fetchMock

    render(<WordPicker onElegir={vi.fn()} />)
    const input = screen.getByLabelText("Buscar palabra en el diccionario")
    // primer cambio corto: no se programa timeout → debounced.current queda null
    fireEvent.change(input, { target: { value: "x" } })
    // segundo cambio: el cleanup del efecto anterior corre con debounced.current null
    fireEvent.change(input, { target: { value: "xy" } })

    await waitFor(() => expect(fetchMock).toHaveBeenCalled(), { timeout: 2000 })
  })

  it("recorta el query antes de buscar (trim)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ results: [] }) as never)
    global.fetch = fetchMock

    render(<WordPicker onElegir={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Buscar palabra en el diccionario"), {
      target: { value: "  ca  " },
    })

    await waitFor(() => expect(fetchMock).toHaveBeenCalled(), { timeout: 2000 })
    expect(fetchMock).toHaveBeenCalledWith("/api/dictionary/search?q=ca")
  })
})