import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { GraphicsSettings, StandaloneGraphicsSettings } from "../../lib/tauri";
import type { GraphicsConsole } from "../../types";
import { ConsoleIcon } from "../ConsoleIcon";
import { TitleTooltip } from "../TitleTooltip";
import { ImageIcon } from "../icons";

export interface GraphicsTabProps {
  graphics: GraphicsSettings;
  activeGraphicsConsole: GraphicsConsole;
  setActiveGraphicsConsole: (c: GraphicsConsole) => void;
  updateGlobalGraphic: <K extends keyof GraphicsSettings>(
    key: K,
    value: GraphicsSettings[K]
  ) => void;
  updateCoreOption: (key: string, value: string) => void;
  ownedPlatforms?: string[];
  standaloneGraphics?: StandaloneGraphicsSettings | null;
  updateStandaloneGraphic?: <
    E extends keyof StandaloneGraphicsSettings,
    K extends keyof StandaloneGraphicsSettings[E]
  >(
    emulator: E,
    key: K,
    value: StandaloneGraphicsSettings[E][K]
  ) => void;
}

interface ConsolePillItem {
  id: GraphicsConsole;
  label: string;
  platformKey: string;
  matches: string[];
}

export default function GraphicsTab({
  graphics,
  activeGraphicsConsole,
  setActiveGraphicsConsole,
  updateGlobalGraphic,
  updateCoreOption,
  ownedPlatforms = [],
  standaloneGraphics,
  updateStandaloneGraphic,
}: GraphicsTabProps) {
  const { t } = useTranslation();

  const azaharActive = Boolean(standaloneGraphics?.azahar.available);
  const rpcs3 = standaloneGraphics?.rpcs3;
  const eden = standaloneGraphics?.eden;
  const azahar = standaloneGraphics?.azahar;

  const consolePills: ConsolePillItem[] = useMemo(
    () => [
      { id: "eden", label: "Switch (Eden)", platformKey: "SWITCH", matches: ["SWITCH"] },
      { id: "rpcs3", label: "PS3 (RPCS3)", platformKey: "PS3", matches: ["PS3"] },
      {
        id: "citra",
        label: azaharActive ? "3DS (Azahar)" : "3DS (Citra)",
        platformKey: "3DS",
        matches: ["3DS"],
      },
      { id: "pcsx2", label: "PS2 (PCSX2)", platformKey: "PS2", matches: ["PS2"] },
      {
        id: "dolphin",
        label: "GameCube / Wii",
        platformKey: "GAMECUBE",
        matches: ["GAMECUBE", "WII"],
      },
      { id: "ppsspp", label: "PSP (PPSSPP)", platformKey: "PSP", matches: ["PSP"] },
      { id: "ps1", label: "PS1", platformKey: "PS1", matches: ["PS1"] },
      { id: "n64", label: "N64", platformKey: "N64", matches: ["N64"] },
      { id: "nds", label: "NDS (MelonDS)", platformKey: "NDS", matches: ["NDS"] },
    ],
    [azaharActive]
  );

  const orderedConsoles = useMemo(() => {
    const owned = new Set(ownedPlatforms.map((p) => p.toUpperCase()));
    return [...consolePills].sort((a, b) => {
      const aOwned = a.matches.some((m) => owned.has(m)) ? 1 : 0;
      const bOwned = b.matches.some((m) => owned.has(m)) ? 1 : 0;
      return bOwned - aOwned;
    });
  }, [consolePills, ownedPlatforms]);

  return (
    <div className="settings-tab-panel">
      <div className="settings-panel-header">
        <h2 className="title-with-tooltip">
          <span>{t("settings.graphics.panelTitle")}</span>
          <TitleTooltip text={t("settings.graphics.panelDesc")} />
        </h2>
      </div>

      {/* Sub-selector de consolas: Globales primero, luego consolas */}
      <div
        className="settings-console-tabs settings-card--wide"
        role="tablist"
        aria-label={t("settings.graphics.panelTitle")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeGraphicsConsole === "global"}
          className={`settings-console-pill ${activeGraphicsConsole === "global" ? "active" : ""}`}
          onClick={() => setActiveGraphicsConsole("global")}
        >
          <span className="settings-console-pill-icon">
            <ImageIcon />
          </span>
          <span>{t("settings.graphics.globalPill")}</span>
        </button>

        {orderedConsoles.map((item) => {
          const isOwned = item.matches.some((m) =>
            ownedPlatforms.some((p) => p.toUpperCase() === m)
          );
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeGraphicsConsole === item.id}
              className={`settings-console-pill ${activeGraphicsConsole === item.id ? "active" : ""}`}
              onClick={() => setActiveGraphicsConsole(item.id)}
            >
              <span className="settings-console-pill-icon">
                <ConsoleIcon platform={item.platformKey} size={16} />
              </span>
              <span>{item.label}</span>
              {isOwned && <span className="settings-console-owned-dot" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      {/* --- GLOBALES --- */}
      {activeGraphicsConsole === "global" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-global">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.globalTitle")}</h3>
              <p>{t("settings.graphics.globalDesc")}</p>
            </div>
          </div>

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.bilinear")}</span>
              <p className="settings-option-desc">{t("settings.graphics.bilinearDesc")}</p>
            </div>
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={graphics.video_smooth}
                onChange={(e) => updateGlobalGraphic("video_smooth", e.target.checked)}
                aria-label={t("settings.graphics.bilinear")}
              />
              <span className="settings-toggle-slider" />
            </label>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.intScale")}</span>
              <p className="settings-option-desc">{t("settings.graphics.intScaleDesc")}</p>
            </div>
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={graphics.video_scale_integer}
                onChange={(e) => updateGlobalGraphic("video_scale_integer", e.target.checked)}
                aria-label={t("settings.graphics.intScale")}
              />
              <span className="settings-toggle-slider" />
            </label>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.aspectGlobal")}</span>
              <p className="settings-option-desc">{t("settings.graphics.aspectGlobalDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.aspectGlobal")}
              value={graphics.aspect_ratio || "auto"}
              onChange={(e) => updateGlobalGraphic("aspect_ratio", e.target.value)}
            >
              <option value="auto">{t("settings.graphics.aspectAuto")}</option>
              <option value="4:3">{t("settings.graphics.aspect43")}</option>
              <option value="16:9">{t("settings.graphics.aspect169")}</option>
              <option value="16:10">{t("settings.graphics.aspect1610")}</option>
            </select>
          </div>

          <div className="settings-divider" />

          <p className="settings-hint">
            {t(
              "settings.graphics.global2dNote",
              "Las consolas 2D retro (NES, SNES, GBA, GBC, GB, Mega Drive, Arcade, etc.) utilizan automáticamente estas opciones globales."
            )}
          </p>
        </section>
      )}

      {/* --- SWITCH (EDEN) --- */}
      {activeGraphicsConsole === "eden" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-eden">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.edenTitle", "Nintendo Switch (Eden)")}</h3>
              <p>
                {t(
                  "settings.graphics.edenDesc",
                  "Sincronización directa con qt-config.ini de Eden (resolución, escalado, modo Docked y API gráfica)."
                )}
              </p>
            </div>
            {eden?.available ? (
              <span className="settings-badge-ok">
                {t("settings.graphics.syncedBadge", "Sincronizado")}
              </span>
            ) : (
              <span className="settings-badge-warn">
                {t("settings.graphics.configNotFound", "Config no encontrada")}
              </span>
            )}
          </div>

          {!eden?.available ? (
            <p className="settings-hint">
              {t(
                "settings.graphics.edenMissingHint",
                "Abre Eden al menos una vez para que genere su archivo qt-config.ini y puedas gestionarlo desde aquí."
              )}
            </p>
          ) : (
            <>
              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">
                    {t("settings.graphics.graphicsApi", "API Gráfica (Backend)")}
                  </span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.vulkanRecDesc",
                      "Vulkan ofrece el mejor rendimiento y compatibilidad en GPUs modernas."
                    )}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.graphicsApi", "API Gráfica (Backend)")}
                  value={eden.backend}
                  onChange={(e) => updateStandaloneGraphic?.("eden", "backend", e.target.value)}
                >
                  <option value="3">Vulkan / Auto (Recomendado)</option>
                  <option value="1">Vulkan</option>
                  <option value="0">OpenGL</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.resolution")}</span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.edenResDesc",
                      "Multiplica la resolución interna de Switch (1x = 720p/1080p, 2x = 1440p/4K)."
                    )}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.resolution")}
                  value={eden.resolution_setup}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("eden", "resolution_setup", e.target.value)
                  }
                >
                  <option value="1">0.75x (Rendimiento)</option>
                  <option value="2">1x (Nativa 720p/1080p)</option>
                  <option value="3">1.5x (Alta)</option>
                  <option value="4">2x (1440p / 4K)</option>
                  <option value="5">3x (Ultra)</option>
                  <option value="6">4x (Extremo)</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">
                    {t("settings.graphics.edenDocked", "Modo Docked (TV)")}
                  </span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.edenDockedDesc",
                      "Activado emula Switch en base (1080p); desactivado usa modo portátil (720p, menor consumo)."
                    )}
                  </p>
                </div>
                <label className="settings-toggle">
                  <input
                    type="checkbox"
                    checked={eden.docked_mode}
                    onChange={(e) =>
                      updateStandaloneGraphic?.("eden", "docked_mode", e.target.checked)
                    }
                    aria-label={t("settings.graphics.edenDocked", "Modo Docked (TV)")}
                  />
                  <span className="settings-toggle-slider" />
                </label>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">
                    {t("settings.graphics.scalingFilter", "Filtro de Escalado")}
                  </span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.scalingFilterDesc",
                      "Algoritmo usado para reescalar la imagen a tu pantalla."
                    )}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.scalingFilter", "Filtro de Escalado")}
                  value={eden.scaling_filter}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("eden", "scaling_filter", e.target.value)
                  }
                >
                  <option value="0">Nearest (Pixelado)</option>
                  <option value="1">Bilinear</option>
                  <option value="2">{t("settings.graphics.bicubic")}</option>
                  <option value="3">Gaussian</option>
                  <option value="4">ScaleForce</option>
                  <option value="5">AMD FidelityFX FSR</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">Anti-Aliasing</span>
                  <p className="settings-option-desc">
                    {t("settings.graphics.shaderDesc")}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label="Anti-Aliasing"
                  value={eden.anti_aliasing}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("eden", "anti_aliasing", e.target.value)
                  }
                >
                  <option value="0">{t("settings.graphics.filterNone")}</option>
                  <option value="1">FXAA</option>
                  <option value="2">SMAA</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">
                    {t("settings.graphics.aspectGlobal")}
                  </span>
                  <p className="settings-option-desc">{t("settings.graphics.aspectGlobalDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.aspectGlobal")}
                  value={eden.aspect_ratio}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("eden", "aspect_ratio", e.target.value)
                  }
                >
                  <option value="0">16:9 (Estándar)</option>
                  <option value="1">4:3</option>
                  <option value="2">21:9 (Ultrawide)</option>
                  <option value="3">16:10</option>
                  <option value="4">Estirar a pantalla</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">VSync</span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.vsyncDesc",
                      "Sincronización vertical para evitar cortes de imagen (screen tearing)."
                    )}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label="VSync"
                  value={eden.use_vsync}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("eden", "use_vsync", e.target.value)
                  }
                >
                  <option value="0">{t("settings.graphics.filterDisabled")}</option>
                  <option value="1">Mailbox (Baja latencia)</option>
                  <option value="2">FIFO (Activado / Estándar)</option>
                </select>
              </div>
            </>
          )}
        </section>
      )}

      {/* --- PS3 (RPCS3) --- */}
      {activeGraphicsConsole === "rpcs3" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-rpcs3">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.rpcs3Title", "PlayStation 3 (RPCS3)")}</h3>
              <p>
                {t(
                  "settings.graphics.rpcs3Desc",
                  "Sincronización directa con config.yml de RPCS3 (resolución, Vulkan/OpenGL, anisotrópico y FPS)."
                )}
              </p>
            </div>
            {rpcs3?.available ? (
              <span className="settings-badge-ok">
                {t("settings.graphics.syncedBadge", "Sincronizado")}
              </span>
            ) : (
              <span className="settings-badge-warn">
                {t("settings.graphics.configNotFound", "Config no encontrada")}
              </span>
            )}
          </div>

          {!rpcs3?.available ? (
            <p className="settings-hint">
              {t(
                "settings.graphics.rpcs3MissingHint",
                "Abre RPCS3 al menos una vez para que genere config.yml y puedas gestionarlo desde aquí."
              )}
            </p>
          ) : (
            <>
              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">
                    {t("settings.graphics.graphicsApi", "API Gráfica (Renderer)")}
                  </span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.vulkanRecDesc",
                      "Vulkan ofrece el mejor rendimiento y compatibilidad en GPUs modernas."
                    )}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.graphicsApi", "API Gráfica (Renderer)")}
                  value={rpcs3.renderer}
                  onChange={(e) => updateStandaloneGraphic?.("rpcs3", "renderer", e.target.value)}
                >
                  <option value="Vulkan">Vulkan (Recomendado)</option>
                  <option value="OpenGL">OpenGL</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.resolution")}</span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.rpcs3ResDesc",
                      "Escala de resolución interna sobre la base de 720p de PS3."
                    )}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.resolution")}
                  value={rpcs3.resolution_scale}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("rpcs3", "resolution_scale", e.target.value)
                  }
                >
                  <option value="100">100% (720p Nativa)</option>
                  <option value="150">150% (1080p Full HD)</option>
                  <option value="200">200% (1440p 2K)</option>
                  <option value="300">300% (4K Ultra HD)</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.aniso")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.anisoDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.aniso")}
                  value={rpcs3.anisotropic_filter}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("rpcs3", "anisotropic_filter", e.target.value)
                  }
                >
                  <option value="0">Auto (Juego)</option>
                  <option value="2">2x</option>
                  <option value="4">4x</option>
                  <option value="8">8x</option>
                  <option value="16">{t("settings.graphics.maxQuality")}</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">
                    {t("settings.graphics.frameLimit", "Límite de FPS")}
                  </span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.frameLimitDesc",
                      "Auto respeta la tasa nativa de cada juego para evitar aceleraciones."
                    )}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.frameLimit", "Límite de FPS")}
                  value={rpcs3.frame_limit}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("rpcs3", "frame_limit", e.target.value)
                  }
                >
                  <option value="Auto">Auto (Recomendado)</option>
                  <option value="30">30 FPS</option>
                  <option value="60">60 FPS</option>
                  <option value="Off">Sin límite (Off)</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">VSync</span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.vsyncDesc",
                      "Sincronización vertical para evitar cortes de imagen (screen tearing)."
                    )}
                  </p>
                </div>
                <label className="settings-toggle">
                  <input
                    type="checkbox"
                    checked={rpcs3.vsync}
                    onChange={(e) =>
                      updateStandaloneGraphic?.("rpcs3", "vsync", e.target.checked)
                    }
                    aria-label="VSync"
                  />
                  <span className="settings-toggle-slider" />
                </label>
              </div>
            </>
          )}
        </section>
      )}

      {/* --- 3DS (AZAHAR STANDALONE o CITRA RETROARCH) --- */}
      {activeGraphicsConsole === "citra" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-citra">
          <div className="settings-card-header">
            <div>
              <h3>
                {azaharActive
                  ? t("settings.graphics.azaharTitle", "Nintendo 3DS (Azahar)")
                  : t("settings.graphics.citraTitle")}
              </h3>
              <p>{t("settings.graphics.citraDesc")}</p>
            </div>
            {azaharActive && (
              <span className="settings-badge-ok">
                {t("settings.graphics.syncedBadge", "Sincronizado")}
              </span>
            )}
          </div>

          {azaharActive && azahar ? (
            <>
              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">
                    {t("settings.graphics.graphicsApi", "API Gráfica")}
                  </span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.vulkanRecDesc",
                      "Vulkan ofrece el mejor rendimiento y compatibilidad en GPUs modernas."
                    )}
                  </p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.graphicsApi", "API Gráfica")}
                  value={azahar.graphics_api}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("azahar", "graphics_api", e.target.value)
                  }
                >
                  <option value="2">Vulkan</option>
                  <option value="1">OpenGL</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.resolution")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.citraResolutionDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.resolution")}
                  value={azahar.resolution_factor}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("azahar", "resolution_factor", e.target.value)
                  }
                >
                  <option value="0">Auto (Tamaño de ventana)</option>
                  <option value="1">1x (Nativa - 400x240)</option>
                  <option value="2">2x (800x480 - HD)</option>
                  <option value="3">3x (1200x720 - 720p HD)</option>
                  <option value="4">4x (1600x960 - 1080p Full HD)</option>
                  <option value="5">5x (2000x1200 - 1440p 2K)</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.screenLayout")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.screenLayoutDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.screenLayout")}
                  value={azahar.layout_option}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("azahar", "layout_option", e.target.value)
                  }
                >
                  <option value="0">{t("settings.graphics.layoutTopBottom")}</option>
                  <option value="1">{t("settings.graphics.layoutSingle")}</option>
                  <option value="2">{t("settings.graphics.layoutLarge")}</option>
                  <option value="3">{t("settings.graphics.layoutSide")}</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.textureFilter")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.textureFilterDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.textureFilter")}
                  value={azahar.texture_filter_name}
                  onChange={(e) =>
                    updateStandaloneGraphic?.("azahar", "texture_filter_name", e.target.value)
                  }
                >
                  <option value="none">{t("settings.graphics.filterOff")}</option>
                  <option value="Anime4K Ultrafast">Anime4K Ultrafast</option>
                  <option value="Bicubic">{t("settings.graphics.bicubic")}</option>
                  <option value="ScaleForce">ScaleForce</option>
                  <option value="xBRZ freescale">xBRZ HD</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.linearFilter")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.linearFilterDesc")}</p>
                </div>
                <label className="settings-toggle">
                  <input
                    type="checkbox"
                    checked={azahar.linear_filter}
                    onChange={(e) =>
                      updateStandaloneGraphic?.("azahar", "linear_filter", e.target.checked)
                    }
                    aria-label={t("settings.graphics.linearFilter")}
                  />
                  <span className="settings-toggle-slider" />
                </label>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">VSync</span>
                  <p className="settings-option-desc">
                    {t(
                      "settings.graphics.vsyncDesc",
                      "Sincronización vertical para evitar cortes de imagen (screen tearing)."
                    )}
                  </p>
                </div>
                <label className="settings-toggle">
                  <input
                    type="checkbox"
                    checked={azahar.vsync}
                    onChange={(e) =>
                      updateStandaloneGraphic?.("azahar", "vsync", e.target.checked)
                    }
                    aria-label="VSync"
                  />
                  <span className="settings-toggle-slider" />
                </label>
              </div>
            </>
          ) : (
            <>
              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.resolution")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.citraResolutionDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.resolution")}
                  value={graphics.core_options["citra_resolution_factor"] || "1x (Native)"}
                  onChange={(e) => updateCoreOption("citra_resolution_factor", e.target.value)}
                >
                  <option value="1x (Native)">1x (Nativa - 400x240)</option>
                  <option value="2x">2x (800x480 - HD)</option>
                  <option value="3x">3x (1200x720 - 720p HD)</option>
                  <option value="4x">4x (1600x960 - 1080p Full HD)</option>
                  <option value="5x">5x (2000x1200 - 1440p 2K)</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.screenLayout")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.screenLayoutDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.screenLayout")}
                  value={graphics.core_options["citra_layout_option"] || "Default Top-Bottom Screen"}
                  onChange={(e) => updateCoreOption("citra_layout_option", e.target.value)}
                >
                  <option value="Default Top-Bottom Screen">{t("settings.graphics.layoutTopBottom")}</option>
                  <option value="Side by Side">{t("settings.graphics.layoutSide")}</option>
                  <option value="Single Screen Only">{t("settings.graphics.layoutSingle")}</option>
                  <option value="Large Screen, Small Screen">{t("settings.graphics.layoutLarge")}</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.textureFilter")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.textureFilterDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.textureFilter")}
                  value={graphics.core_options["citra_texture_filter"] || "none"}
                  onChange={(e) => updateCoreOption("citra_texture_filter", e.target.value)}
                >
                  <option value="none">{t("settings.graphics.filterOff")}</option>
                  <option value="Anime4K Ultrafast">Anime4K Ultrafast</option>
                  <option value="Bicubic">{t("settings.graphics.bicubic")}</option>
                  <option value="ScaleForce">ScaleForce</option>
                  <option value="xBRZ">xBRZ HD</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.shaderTitle")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.shaderDesc")}</p>
                </div>
                <select
                  className="settings-select"
                  aria-label={t("settings.graphics.shaderTitle")}
                  value={graphics.core_options["citra_post_processing_shader"] || "none"}
                  onChange={(e) => updateCoreOption("citra_post_processing_shader", e.target.value)}
                >
                  <option value="none">{t("settings.graphics.filterNone")}</option>
                  <option value="fxaa">{t("settings.graphics.fxaa")}</option>
                  <option value="hq4x">HQ4x</option>
                </select>
              </div>

              <div className="settings-divider" />

              <div className="settings-row-option">
                <div>
                  <span className="settings-option-title">{t("settings.graphics.linearFilter")}</span>
                  <p className="settings-option-desc">{t("settings.graphics.linearFilterDesc")}</p>
                </div>
                <label className="settings-toggle">
                  <input
                    type="checkbox"
                    checked={graphics.core_options["citra_linear_filter"] !== "disabled"}
                    onChange={(e) =>
                      updateCoreOption(
                        "citra_linear_filter",
                        e.target.checked ? "enabled" : "disabled"
                      )
                    }
                    aria-label={t("settings.graphics.linearFilter")}
                  />
                  <span className="settings-toggle-slider" />
                </label>
              </div>
            </>
          )}
        </section>
      )}

      {/* --- PCSX2 (PS2) --- */}
      {activeGraphicsConsole === "pcsx2" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-pcsx2">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.pcsx2Title")}</h3>
              <p>{t("settings.graphics.pcsx2Desc")}</p>
            </div>
          </div>

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.resolution")}</span>
              <p className="settings-option-desc">{t("settings.graphics.pcsx2ResolutionDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.resolution")}
              value={
                ({
                  "1": "1x Native (PS2)",
                  "2": "2x Native (~720p)",
                  "3": "3x Native (~1080p)",
                  "4": "4x Native (~1440p/2K)",
                  "6": "6x Native (~2160p/4K)",
                }[graphics.core_options["pcsx2_upscale_multiplier"] || ""] ||
                  graphics.core_options["pcsx2_upscale_multiplier"] ||
                  "1x Native (PS2)")
              }
              onChange={(e) => updateCoreOption("pcsx2_upscale_multiplier", e.target.value)}
            >
              <option value="1x Native (PS2)">{t("settings.graphics.resNative")}</option>
              <option value="2x Native (~720p)">2x (720p HD)</option>
              <option value="3x Native (~1080p)">3x (1080p Full HD)</option>
              <option value="4x Native (~1440p/2K)">4x (1440p 2K)</option>
              <option value="6x Native (~2160p/4K)">6x (4K Ultra HD)</option>
            </select>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.aniso")}</span>
              <p className="settings-option-desc">{t("settings.graphics.anisoDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.aniso")}
              value={
                ({
                  "0": "disabled",
                  "2": "2x",
                  "4": "4x",
                  "8": "8x",
                  "16": "16x",
                }[graphics.core_options["pcsx2_anisotropic_filtering"] || ""] ||
                  graphics.core_options["pcsx2_anisotropic_filtering"] ||
                  "disabled")
              }
              onChange={(e) => updateCoreOption("pcsx2_anisotropic_filtering", e.target.value)}
            >
              <option value="disabled">{t("settings.graphics.filterDisabled")}</option>
              <option value="2x">2x</option>
              <option value="4x">4x</option>
              <option value="8x">8x</option>
              <option value="16x">{t("settings.graphics.maxQuality")}</option>
            </select>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.widescreenPatches")}</span>
              <p className="settings-option-desc">{t("settings.graphics.widescreenPatchesDesc")}</p>
            </div>
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={
                  graphics.core_options["pcsx2_widescreen_hint"] !== undefined
                    ? graphics.core_options["pcsx2_widescreen_hint"].startsWith("enabled")
                    : graphics.core_options["pcsx2_widescreen_patches"] === "enabled"
                }
                onChange={(e) =>
                  updateCoreOption(
                    "pcsx2_widescreen_hint",
                    e.target.checked ? "enabled (16:9)" : "disabled"
                  )
                }
                aria-label={t("settings.graphics.widescreenPatches")}
              />
              <span className="settings-toggle-slider" />
            </label>
          </div>
        </section>
      )}

      {/* --- DOLPHIN (GameCube / Wii) --- */}
      {activeGraphicsConsole === "dolphin" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-dolphin">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.dolphinTitle")}</h3>
              <p>{t("settings.graphics.dolphinDesc")}</p>
            </div>
          </div>

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.efbScale")}</span>
              <p className="settings-option-desc">{t("settings.graphics.efbScaleDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.efbScale")}
              value={
                ({
                  "x1 (640x528)": "1",
                  "x2 (1280x1056)": "2",
                  "x3 (1920x1584)": "3",
                  "x4 (2560x2112)": "4",
                }[graphics.core_options["dolphin_efb_scale"] || ""] ||
                  graphics.core_options["dolphin_efb_scale"] ||
                  "1")
              }
              onChange={(e) => updateCoreOption("dolphin_efb_scale", e.target.value)}
            >
              <option value="1">1x (640x528 - Nativa 480p)</option>
              <option value="2">2x (1280x1056 - 720p HD)</option>
              <option value="3">3x (1920x1584 - 1080p FHD)</option>
              <option value="4">4x (2560x2112 - 1440p 2K)</option>
            </select>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.msaa")}</span>
              <p className="settings-option-desc">{t("settings.graphics.msaaDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.msaa")}
              value={
                ({
                  None: "0",
                  "2x MSAA": "1",
                  "4x MSAA": "2",
                  "8x MSAA": "3",
                }[graphics.core_options["dolphin_anti_aliasing"] || ""] ||
                  graphics.core_options["dolphin_anti_aliasing"] ||
                  "0")
              }
              onChange={(e) => updateCoreOption("dolphin_anti_aliasing", e.target.value)}
            >
              <option value="0">{t("settings.graphics.msaaNone")}</option>
              <option value="1">2x MSAA</option>
              <option value="2">4x MSAA</option>
              <option value="3">8x MSAA</option>
            </select>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.widescreenHack")}</span>
              <p className="settings-option-desc">{t("settings.graphics.widescreenHackDesc")}</p>
            </div>
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={graphics.core_options["dolphin_widescreen_hack"] === "enabled"}
                onChange={(e) =>
                  updateCoreOption(
                    "dolphin_widescreen_hack",
                    e.target.checked ? "enabled" : "disabled"
                  )
                }
                aria-label={t("settings.graphics.widescreenHack")}
              />
              <span className="settings-toggle-slider" />
            </label>
          </div>
        </section>
      )}

      {/* --- PPSSPP (PSP) --- */}
      {activeGraphicsConsole === "ppsspp" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-ppsspp">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.ppssppTitle")}</h3>
              <p>{t("settings.graphics.ppssppDesc")}</p>
            </div>
          </div>

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.renderResolution")}</span>
              <p className="settings-option-desc">{t("settings.graphics.ppssppResolutionDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.renderResolution")}
              value={graphics.core_options["ppsspp_internal_resolution"] || "480x272"}
              onChange={(e) => updateCoreOption("ppsspp_internal_resolution", e.target.value)}
            >
              <option value="480x272">{t("settings.graphics.resPspNative")}</option>
              <option value="960x544">2x (960x544 - 2x PSP / PS Vita)</option>
              <option value="1440x816">3x (1440x816 - 720p HD)</option>
              <option value="1920x1088">4x (1920x1088 - 1080p Full HD)</option>
              <option value="2400x1360">5x (2400x1360 - 2K)</option>
            </select>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.hdTextureScale")}</span>
              <p className="settings-option-desc">{t("settings.graphics.hdTextureScaleDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.hdTextureScale")}
              value={graphics.core_options["ppsspp_texture_scaling_type"] || "off"}
              onChange={(e) => updateCoreOption("ppsspp_texture_scaling_type", e.target.value)}
            >
              <option value="off">{t("settings.graphics.filterDisabled")}</option>
              <option value="xbrz">xBRZ HD</option>
              <option value="hybrid">{t("settings.graphics.hybrid")}</option>
              <option value="bicubic">{t("settings.graphics.bicubic")}</option>
            </select>
          </div>
        </section>
      )}

      {/* --- PS1 --- */}
      {activeGraphicsConsole === "ps1" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-ps1">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.ps1Title")}</h3>
              <p>{t("settings.graphics.ps1Desc")}</p>
            </div>
          </div>

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.neonMode")}</span>
              <p className="settings-option-desc">{t("settings.graphics.neonModeDesc")}</p>
            </div>
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={graphics.core_options["pcsx_rearmed_neon_enhancement_enable"] === "enabled"}
                onChange={(e) =>
                  updateCoreOption(
                    "pcsx_rearmed_neon_enhancement_enable",
                    e.target.checked ? "enabled" : "disabled"
                  )
                }
                aria-label={t("settings.graphics.neonMode")}
              />
              <span className="settings-toggle-slider" />
            </label>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.neonSmooth")}</span>
              <p className="settings-option-desc">{t("settings.graphics.neonSmoothDesc")}</p>
            </div>
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={graphics.core_options["pcsx_rearmed_neon_enhancement_no_main"] === "enabled"}
                onChange={(e) =>
                  updateCoreOption(
                    "pcsx_rearmed_neon_enhancement_no_main",
                    e.target.checked ? "enabled" : "disabled"
                  )
                }
                aria-label={t("settings.graphics.neonSmooth")}
              />
              <span className="settings-toggle-slider" />
            </label>
          </div>
        </section>
      )}

      {/* --- N64 --- */}
      {activeGraphicsConsole === "n64" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-n64">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.n64Title")}</h3>
              <p>{t("settings.graphics.n64Desc")}</p>
            </div>
          </div>

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.renderResolution")}</span>
              <p className="settings-option-desc">{t("settings.graphics.n64ResolutionDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.renderResolution")}
              value={
                graphics.core_options["mupen64plus-43screensize"] ||
                graphics.core_options["mupen64plus-next-43screensize"] ||
                "640x480"
              }
              onChange={(e) => updateCoreOption("mupen64plus-43screensize", e.target.value)}
            >
              <option value="640x480">{t("settings.graphics.resN64Native")}</option>
              <option value="960x720">960x720 (HD)</option>
              <option value="1440x1080">1440x1080 (Full HD)</option>
              <option value="1920x1440">1920x1440 (2K)</option>
            </select>
          </div>
        </section>
      )}

      {/* --- NDS --- */}
      {activeGraphicsConsole === "nds" && (
        <section className="settings-card settings-card--wide" id="settings-graphics-nds">
          <div className="settings-card-header">
            <div>
              <h3>{t("settings.graphics.ndsTitle")}</h3>
              <p>{t("settings.graphics.ndsDesc")}</p>
            </div>
          </div>

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.ndsLayout")}</span>
              <p className="settings-option-desc">{t("settings.graphics.ndsLayoutDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.ndsLayout")}
              value={graphics.core_options["melonds_screen_layout"] || "Top/Bottom"}
              onChange={(e) => updateCoreOption("melonds_screen_layout", e.target.value)}
            >
              <option value="Top/Bottom">{t("settings.graphics.ndsTopBottom")}</option>
              <option value="Left/Right">{t("settings.graphics.ndsLeftRight")}</option>
              <option value="Top Only">{t("settings.graphics.ndsTopOnly")}</option>
              <option value="Bottom Only">{t("settings.graphics.ndsBottomOnly")}</option>
            </select>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.ndsTouchMode")}</span>
              <p className="settings-option-desc">{t("settings.graphics.ndsTouchModeDesc")}</p>
            </div>
            <select
              className="settings-select"
              aria-label={t("settings.graphics.ndsTouchMode")}
              value={
                graphics.core_options["melonds_touch_mode"] === "Disabled"
                  ? "disabled"
                  : graphics.core_options["melonds_touch_mode"] || "Mouse"
              }
              onChange={(e) => updateCoreOption("melonds_touch_mode", e.target.value)}
            >
              <option value="Mouse">{t("settings.graphics.ndsTouchMouse")}</option>
              <option value="Joystick">{t("settings.graphics.ndsTouchJoystick")}</option>
              <option value="Touch">{t("settings.graphics.ndsTouchTouch")}</option>
              <option value="disabled">{t("settings.graphics.ndsTouchDisabled")}</option>
            </select>
          </div>

          <div className="settings-divider" />

          <div className="settings-row-option">
            <div>
              <span className="settings-option-title">{t("settings.graphics.ndsCursor")}</span>
              <p className="settings-option-desc">{t("settings.graphics.ndsCursorDesc")}</p>
            </div>
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={graphics.core_options["melonds_cursor"] !== "disabled"}
                onChange={(e) =>
                  updateCoreOption("melonds_cursor", e.target.checked ? "enabled" : "disabled")
                }
                aria-label={t("settings.graphics.ndsCursor")}
              />
              <span className="settings-toggle-slider" />
            </label>
          </div>
        </section>
      )}
    </div>
  );
}
