import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ControllerMappingModal from "../ControllerMappingModal";
import * as tauriLib from "../../lib/tauri";

const mockSyncStatus = {
  emulators: [
    { id: "retroarch", label: "RetroArch", available: true, synced: true },
    { id: "rpcs3", label: "RPCS3", available: true, synced: true },
    { id: "azahar", label: "Azahar", available: true, synced: true },
    { id: "eden", label: "Eden", available: false, synced: false },
  ],
};

vi.mock("../../lib/tauri", async () => {
  const actual = await vi.importActual<typeof import("../../lib/tauri")>("../../lib/tauri");
  const base = {
    btn_a: "1",
    btn_b: "0",
    btn_x: "3",
    btn_y: "2",
    btn_start: "9",
    btn_select: "8",
    btn_l: "4",
    btn_r: "5",
    btn_l2: "6",
    btn_r2: "7",
    btn_l3: "10",
    btn_r3: "11",
    dpad_up: "12",
    dpad_down: "13",
    dpad_left: "14",
    dpad_right: "15",
    l_stick_x_plus: "+0",
    l_stick_x_minus: "-0",
    l_stick_y_plus: "+1",
    l_stick_y_minus: "-1",
    r_stick_x_plus: "+2",
    r_stick_x_minus: "-2",
    r_stick_y_plus: "+3",
    r_stick_y_minus: "-3",
    analog_dpad_mode: "0",
    swap_ab_xy: false,
    deadzone_pct: 15,
  };
  const sync = {
    emulators: [
      { id: "retroarch", label: "RetroArch", available: true, synced: true },
      { id: "rpcs3", label: "RPCS3", available: true, synced: true },
      { id: "azahar", label: "Azahar", available: true, synced: true },
      { id: "eden", label: "Eden", available: false, synced: false },
    ],
  };
  return {
    ...actual,
    getAllControllerMappings: vi.fn().mockResolvedValue({
      players: { 1: { ...base }, 2: { ...base }, 3: { ...base }, 4: { ...base } },
      auto_console_mapping: true,
      platform_overrides: {},
    }),
    saveAllControllerMappings: vi.fn().mockResolvedValue(sync),
    getControllerSyncStatus: vi.fn().mockResolvedValue(sync),
  };
});

describe("ControllerMappingModal Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders nothing when isOpen is false", () => {
    const { container } = render(
      <ControllerMappingModal isOpen={false} onClose={vi.fn()} prefer2D />
    );
    expect(container.firstChild).toBeNull();
  });

  it("loads all players and emulator sync pills on open", async () => {
    render(<ControllerMappingModal isOpen={true} onClose={vi.fn()} prefer2D />);

    expect(screen.getByText("Mapeo de Mando & RetroPad")).toBeInTheDocument();
    expect(document.querySelector(".ctrl-map-modal")).toHaveAttribute("data-capture-gamepad", "true");

    await waitFor(() => {
      expect(tauriLib.getAllControllerMappings).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/RetroArch ✓/)).toBeInTheDocument();
    expect(screen.getByText(/RPCS3 ✓/)).toBeInTheDocument();
    expect(screen.getByText(/Azahar ✓/)).toBeInTheDocument();
  });

  it("persists all 4 players, auto_console_mapping, and calls onSaved", async () => {
    const onSaved = vi.fn();
    render(<ControllerMappingModal isOpen={true} onClose={vi.fn()} onSaved={onSaved} prefer2D />);
    await waitFor(() => expect(screen.getByRole("button", { name: "J2" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "J2" }));
    const nintendoToggle = screen.getByLabelText(/Layout Nintendo \(Invertir/i);
    fireEvent.click(nintendoToggle);

    fireEvent.click(screen.getByRole("button", { name: /Guardar Mapeo/i }));

    await waitFor(() => {
      expect(tauriLib.saveAllControllerMappings).toHaveBeenCalledTimes(1);
      expect(onSaved).toHaveBeenCalledTimes(1);
    });

    const savedBundle = vi.mocked(tauriLib.saveAllControllerMappings).mock.calls[0][0];
    expect(savedBundle.players[1].swap_ab_xy).toBe(false);
    expect(savedBundle.players[2].swap_ab_xy).toBe(true);
    expect(savedBundle.auto_console_mapping).toBe(true);
  });

  it("renders all spatial sections simultaneously without tabs", async () => {
    render(<ControllerMappingModal isOpen={true} onClose={vi.fn()} />);
    await waitFor(() => expect(tauriLib.getAllControllerMappings).toHaveBeenCalled());

    expect(screen.getByText("Palanca izquierda")).toBeInTheDocument();
    expect(screen.getByText("Cruceta")).toBeInTheDocument();
    expect(screen.getByText("Botones frontales")).toBeInTheDocument();
    expect(screen.getByText("Palanca derecha")).toBeInTheDocument();
    expect(screen.getByText("Presionado (L3)")).toBeInTheDocument();
    expect(screen.getByText("Presionado (R3)")).toBeInTheDocument();
  });

  it("runs and skips through the guided wizard", async () => {
    render(<ControllerMappingModal isOpen onClose={vi.fn()} prefer2D />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Asistente guiado/i })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: /Asistente guiado/i }));
    expect(screen.getByText(/\(1\/24\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Omitir" }));
    expect(screen.getByText(/\(2\/24\)/)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Cancelar" })[0]);
    expect(screen.queryByText(/\(2\/24\)/)).not.toBeInTheDocument();
  });

  it("warns before discarding unsaved changes", async () => {
    const onClose = vi.fn();
    render(<ControllerMappingModal isOpen onClose={onClose} prefer2D />);
    await waitFor(() => expect(tauriLib.getAllControllerMappings).toHaveBeenCalled());

    const profileSelect = screen.getByLabelText("Perfil de control");
    fireEvent.change(profileSelect, { target: { value: "Nintendo (Retro)" } });

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(/Descartar cambios sin guardar/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("creates custom controller profiles and switches console scope overrides", async () => {
    render(<ControllerMappingModal isOpen onClose={vi.fn()} prefer2D />);
    await waitFor(() => expect(tauriLib.getAllControllerMappings).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Acciones de perfil" }));
    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo perfil/i }));
    fireEvent.change(screen.getByPlaceholderText(/Nombre del perfil/i), {
      target: { value: "Lucha Arcade" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear" }));

    const profileSelect = screen.getByLabelText("Perfil de control") as HTMLSelectElement;
    expect(profileSelect.value).toBe("Lucha Arcade");

    const scopeSelect = screen.getByLabelText("Alcance por consola") as HTMLSelectElement;
    fireEvent.change(scopeSelect, { target: { value: "N64" } });
    expect(scopeSelect.value).toBe("N64");
  });

  it("does not persist localStorage drafts if backend save fails", async () => {
    vi.mocked(tauriLib.saveAllControllerMappings).mockRejectedValueOnce(new Error("offline"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ControllerMappingModal isOpen onClose={vi.fn()} prefer2D />);
    await waitFor(() => expect(tauriLib.getAllControllerMappings).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: /Guardar Mapeo/i }));
    await waitFor(() => expect(screen.getByText(/offline/)).toBeInTheDocument());
    expect(localStorage.getItem("newgameplus_player_mappings")).toBeNull();
    error.mockRestore();
  });
});

// Keep reference so TypeScript doesn't flag mockSyncStatus as unused
void mockSyncStatus;
