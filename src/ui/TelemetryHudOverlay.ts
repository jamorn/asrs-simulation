// src/ui/TelemetryHudOverlay.ts
import type { AppMode, AppTheme } from "../config/AppMode";
import type { IRenderable } from "../core/interfaces/IRenderable";
import type { StackerCrane } from "../domain/crane/StackerCrane";
import type { WarehouseGrid } from "../domain/warehouse/WarehouseGrid";
import type { AsrsSimulationEngine } from "../simulation/AsrsSimulationEngine";
import type { TaskQueueScheduler } from "../simulation/TaskQueueScheduler";

export interface TelemetryHudOverlayProps {
  readonly container: HTMLElement;
  readonly engine: AsrsSimulationEngine;
  readonly crane: StackerCrane;
  readonly grid: WarehouseGrid;
  readonly scheduler: TaskQueueScheduler;
  /** development = แสดง panel เต็ม ; production = แสดงแค่ปุ่ม theme มุมซ้ายบน */
  readonly mode?: AppMode;
  readonly theme?: AppTheme;
  readonly onToggleTheme?: () => void;
  readonly onStart?: () => void;
  readonly onPause?: () => void;
  readonly onReset?: () => void;
  readonly onTimeScaleChange?: (scale: number) => void;
  readonly onInjectSampleDualCycle?: () => void;
  readonly onToggleRackStructure?: (visible: boolean) => void;
  readonly onToggleCameraFollow?: (enabled: boolean) => void;
  readonly onFitScreen?: () => void;
}

interface ThemePalette {
  readonly panelBg: string;
  readonly panelBorder: string;
  readonly panelShadow: string;
  readonly text: string;
  readonly label: string;
  readonly value: string;
  readonly title: string;
  readonly speedLabel: string;
  readonly themeBtnBg: string;
  readonly themeBtnBorder: string;
  readonly themeBtnColor: string;
  readonly badgeIdleBg: string;
  readonly badgeIdleColor: string;
  readonly badgeRunningBg: string;
  readonly badgeRunningColor: string;
  readonly badgeFaultBg: string;
  readonly badgeFaultColor: string;
}

const PALETTES: Record<AppTheme, ThemePalette> = {
  dark: {
    panelBg: "rgba(15,23,42,0.88)",
    panelBorder: "1px solid rgba(148,163,184,0.25)",
    panelShadow: "0 10px 25px rgba(0,0,0,0.45)",
    text: "#f8fafc",
    label: "#94a3b8",
    value: "#f1f5f9",
    title: "#facc15",
    speedLabel: "#94a3b8",
    themeBtnBg: "rgba(15,23,42,0.88)",
    themeBtnBorder: "1px solid rgba(148,163,184,0.35)",
    themeBtnColor: "#f8fafc",
    badgeIdleBg: "#1e293b",
    badgeIdleColor: "#38bdf8",
    badgeRunningBg: "#064e3b",
    badgeRunningColor: "#6ee7b7",
    badgeFaultBg: "#7f1d1d",
    badgeFaultColor: "#fca5a5",
  },
  light: {
    panelBg: "rgba(248,250,252,0.94)",
    panelBorder: "1px solid rgba(15,23,42,0.18)",
    panelShadow: "0 10px 25px rgba(15,23,42,0.18)",
    text: "#0f172a",
    label: "#475569",
    value: "#0f172a",
    title: "#b45309",
    speedLabel: "#475569",
    themeBtnBg: "rgba(248,250,252,0.94)",
    themeBtnBorder: "1px solid rgba(15,23,42,0.2)",
    themeBtnColor: "#0f172a",
    badgeIdleBg: "#e2e8f0",
    badgeIdleColor: "#0369a1",
    badgeRunningBg: "#dcfce7",
    badgeRunningColor: "#166534",
    badgeFaultBg: "#fee2e2",
    badgeFaultColor: "#b91c1c",
  },
};

export class TelemetryHudOverlay implements IRenderable {
  private readonly container: HTMLElement;
  private readonly engine: AsrsSimulationEngine;
  private readonly crane: StackerCrane;
  private readonly grid: WarehouseGrid;
  private readonly scheduler: TaskQueueScheduler;

  private readonly mode: AppMode;
  private theme: AppTheme;
  private readonly onToggleTheme?: () => void;

  private readonly rootEl: HTMLDivElement;
  private readonly statusBadgeEl: HTMLSpanElement;
  private readonly metricsGridEl: HTMLDivElement;
  private readonly themeToggleBtn: HTMLButtonElement;

  private readonly onStart?: () => void;
  private readonly onPause?: () => void;
  private readonly onReset?: () => void;
  private readonly onTimeScaleChange?: (scale: number) => void;
  private readonly onInjectSampleDualCycle?: () => void;
  private readonly onToggleRackStructure?: (visible: boolean) => void;
  private readonly onToggleCameraFollow?: (enabled: boolean) => void;
  private readonly onFitScreen?: () => void;

  private rackStructureVisible = true;
  /** default = ON ให้ตรงกับ AsrsSceneRenderer (camera follow เปิดไว้ตั้งแต่เริ่ม) */
  private isCameraFollowing = true;
  private rackToggleBtn: HTMLButtonElement | null = null;
  private cameraFollowBtn: HTMLButtonElement | null = null;
  private fitScreenBtn: HTMLButtonElement | null = null;
  private productionFloatingBar: HTMLDivElement | null = null;

  constructor(props: TelemetryHudOverlayProps) {
    this.container = props.container;
    this.engine = props.engine;
    this.crane = props.crane;
    this.grid = props.grid;
    this.scheduler = props.scheduler;
    this.mode = props.mode ?? "development";
    this.theme = props.theme ?? "dark";
    this.onToggleTheme = props.onToggleTheme;
    this.onStart = props.onStart;
    this.onPause = props.onPause;
    this.onReset = props.onReset;
    this.onTimeScaleChange = props.onTimeScaleChange;
    this.onInjectSampleDualCycle = props.onInjectSampleDualCycle;
    this.onToggleRackStructure = props.onToggleRackStructure;
    this.onToggleCameraFollow = props.onToggleCameraFollow;
    this.onFitScreen = props.onFitScreen;

    this.rootEl = document.createElement("div");
    this.rootEl.style.cssText = [
      "position:absolute",
      "top:16px",
      "left:16px",
      "z-index:20",
      "width:330px",
      "border-radius:10px",
      "padding:14px",
      "font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace",
      "font-size:12px",
      "backdrop-filter:blur(6px)",
    ].join(";");

    const headerEl = document.createElement("div");
    headerEl.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;";

    const titleEl = document.createElement("strong");
    titleEl.textContent = `ASRS CRANE · ${this.crane.id}`;
    titleEl.style.cssText = "font-size:13px;letter-spacing:0.04em;";

    this.statusBadgeEl = document.createElement("span");
    this.statusBadgeEl.style.cssText =
      "padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;";
    this.statusBadgeEl.textContent = "IDLE";

    headerEl.appendChild(titleEl);
    headerEl.appendChild(this.statusBadgeEl);
    this.rootEl.appendChild(headerEl);

    this.metricsGridEl = document.createElement("div");
    this.metricsGridEl.style.cssText =
      "display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;margin-bottom:12px;line-height:1.4;";
    this.rootEl.appendChild(this.metricsGridEl);

    this.rootEl.appendChild(this.buildControlsRow());
    this.rootEl.appendChild(this.buildSpeedRow());
    this.rootEl.appendChild(this.buildViewToolsRow());

    // ---- Theme toggle button ----
    // production : ปุ่ม theme + view tools (rack/follow/fit) เป็นแถบลอยมุมซ้ายบน (panel ถูกซ่อน)
    // development: ปุ่ม theme อยู่ใน footer ของ panel (ไม่ซ้อน panel)
    this.themeToggleBtn = document.createElement("button");
    this.themeToggleBtn.type = "button";
    this.themeToggleBtn.style.cssText = [
      "padding:6px 10px",
      "border-radius:8px",
      "font-size:12px",
      "font-weight:600",
      "cursor:pointer",
      "font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace",
    ].join(";");
    this.themeToggleBtn.addEventListener("click", () => this.onToggleTheme?.());

    if (this.mode === "production") {
      this.rootEl.style.display = "none";
      this.container.appendChild(this.rootEl);

      // แถบลอยมุมซ้ายบน: theme + rack + follow + fit (แสดงใน production ด้วย)
      const bar = document.createElement("div");
      bar.style.cssText = [
        "position:absolute",
        "top:16px",
        "left:16px",
        "z-index:30",
        "display:flex",
        "flex-direction:column",
        "gap:6px",
      ].join(";");
      this.productionFloatingBar = bar;

      const rackBtn = this.makeFloatingButton(() => {
        this.rackStructureVisible = !this.rackStructureVisible;
        this.onToggleRackStructure?.(this.rackStructureVisible);
        this.refreshViewToolLabels();
      });
      this.rackToggleBtn = rackBtn;

      const followBtn = this.makeFloatingButton(() => {
        this.isCameraFollowing = !this.isCameraFollowing;
        this.onToggleCameraFollow?.(this.isCameraFollowing);
        this.refreshViewToolLabels();
      });
      this.cameraFollowBtn = followBtn;

      const fitBtn = this.makeFloatingButton(() => {
        this.isCameraFollowing = false;
        this.onFitScreen?.();
        this.refreshViewToolLabels();
      });
      this.fitScreenBtn = fitBtn;
      fitBtn.textContent = "⤢ Fit Screen";

      bar.append(this.themeToggleBtn, rackBtn, followBtn, fitBtn);
      this.container.appendChild(bar);
      this.refreshViewToolLabels();
      this.applyTheme();
    } else {
      const footer = this.buildFooterRow();
      footer.appendChild(this.themeToggleBtn);
      this.rootEl.appendChild(footer);
      this.container.appendChild(this.rootEl);
      this.refreshViewToolLabels();
    }
  }

  /** ปุ่มลอย (มุมซ้ายบน) สำหรับ production mode */
  private makeFloatingButton(onClick: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.style.cssText = [
      "padding:6px 10px",
      "border-radius:8px",
      "font-size:12px",
      "font-weight:600",
      "cursor:pointer",
      "text-align:left",
      "font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace",
    ].join(";");
    btn.addEventListener("click", onClick);
    return btn;
  }

  private refreshViewToolLabels(): void {
    const isProd = this.mode === "production";
    if (this.rackToggleBtn) {
      this.rackToggleBtn.textContent = this.rackStructureVisible
        ? isProd
          ? "🏗 Hide Rack Structure"
          : "Hide Rack"
        : isProd
          ? "🏗 Show Rack Structure"
          : "Show Rack";
    }
    if (this.cameraFollowBtn) {
      this.cameraFollowBtn.textContent = this.isCameraFollowing
        ? isProd
          ? "🎯 Camera Follow: ON"
          : "Follow ON"
        : isProd
          ? "🎯 Camera Follow: OFF"
          : "Follow OFF";
    }
  }

  /** เรียกจาก main เมื่อสลับ theme */
  public setTheme(theme: AppTheme): void {
    this.theme = theme;
    this.applyTheme();
    this.render();
  }

  private get palette(): ThemePalette {
    return PALETTES[this.theme];
  }

  private applyTheme(): void {
    const p = this.palette;

    this.rootEl.style.background = p.panelBg;
    this.rootEl.style.color = p.text;
    this.rootEl.style.border = p.panelBorder;
    this.rootEl.style.boxShadow = p.panelShadow;

    const titleEl = this.rootEl.querySelector("strong") as HTMLElement | null;
    if (titleEl) {
      titleEl.style.color = p.title;
    }

    this.themeToggleBtn.textContent =
      this.theme === "dark" ? "☀ Light mode" : "🌙 Dark mode";
    this.themeToggleBtn.style.background = p.themeBtnBg;
    this.themeToggleBtn.style.color = p.themeBtnColor;
    this.themeToggleBtn.style.border = p.themeBtnBorder;
    this.themeToggleBtn.style.boxShadow =
      this.mode === "production" ? p.panelShadow : "none";

    // production: ปุ่มลอยทุกตัวใช้ palette เดียวกัน
    if (this.mode === "production") {
      for (const btn of [
        this.themeToggleBtn,
        this.rackToggleBtn,
        this.cameraFollowBtn,
        this.fitScreenBtn,
      ]) {
        if (!btn) continue;
        btn.style.background = p.themeBtnBg;
        btn.style.color = p.themeBtnColor;
        btn.style.border = p.themeBtnBorder;
        btn.style.boxShadow = p.panelShadow;
      }
    }
  }

  public render(): void {
    const p = this.palette;
    const sim = this.engine.getMetrics();
    const queue = this.scheduler.getTelemetry();
    const balance = this.crane.carriage.getLoadBalanceSummary();
    const deflection = this.crane.mast.getDeflectionMetrics();
    const occupancyRatio = (this.grid.getOccupancyRate() * 100).toFixed(1);

    this.statusBadgeEl.textContent = sim.controllerState;
    this.statusBadgeEl.style.background =
      sim.controllerState === "FAULT"
        ? p.badgeFaultBg
        : sim.isRunning
          ? p.badgeRunningBg
          : p.badgeIdleBg;
    this.statusBadgeEl.style.color =
      sim.controllerState === "FAULT"
        ? p.badgeFaultColor
        : sim.isRunning
          ? p.badgeRunningColor
          : p.badgeIdleColor;

    const rows: ReadonlyArray<readonly [string, string]> = [
      ["Cycle State", sim.controllerState],
      ["Active Cycle", sim.activeCycleId ?? "NONE"],
      ["Completed Cycles", `${sim.completedCycles}`],
      ["Faulted Cycles", `${sim.faultedCycles}`],
      ["Travel Z", `${this.crane.bogie.getPosition().toFixed(2)} m`],
      ["Hoist Y", `${this.crane.carriage.getPosition().toFixed(2)} m`],
      [
        "Fork S1 / S2",
        `${this.crane.forks.getArmBySlot(1).extensionMeters.toFixed(2)} / ${this.crane.forks.getArmBySlot(2).extensionMeters.toFixed(2)} m`,
      ],
      [
        "Payload",
        `${balance.totalPayloadKg.toFixed(0)} kg (${balance.palletCount}/2)`,
      ],
      [
        "CG Balance",
        balance.isBalanced
          ? "BALANCED"
          : `OFFSET ${balance.netCgOffsetRatio.toFixed(2)}`,
      ],
      [
        "Mast Tip Defl.",
        `${(deflection.tipDeflectionXMeters * 1000).toFixed(2)} mm`,
      ],
      [
        "Queue (S / R)",
        `${queue.pendingStoreCount} / ${queue.pendingRetrieveCount}`,
      ],
      ["Rack Occupancy", `${occupancyRatio}%`],
    ];

    this.metricsGridEl.innerHTML = rows
      .map(
        ([label, value]) =>
          `<div style="color:${p.label};">${label}</div><div style="text-align:right;color:${p.value};font-weight:600;">${value}</div>`,
      )
      .join("");
  }

  public dispose(): void {
    if (this.rootEl.parentElement === this.container) {
      this.container.removeChild(this.rootEl);
    }
    if (this.themeToggleBtn.parentElement === this.container) {
      this.container.removeChild(this.themeToggleBtn);
    }
    if (this.productionFloatingBar) {
      this.productionFloatingBar.remove();
    }
  }

  private buildControlsRow(): HTMLDivElement {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:6px;margin-bottom:8px;";

    const startBtn = this.makeButton("Start", "#16a34a", () => {
      this.engine.start();
      this.onStart?.();
      this.render();
    });

    const pauseBtn = this.makeButton("Pause", "#d97706", () => {
      this.engine.pause();
      this.onPause?.();
      this.render();
    });

    const resetBtn = this.makeButton("Reset", "#475569", () => {
      this.engine.reset();
      this.onReset?.();
      this.render();
    });

    const addDualBtn = this.makeButton("+Dual", "#2563eb", () => {
      this.onInjectSampleDualCycle?.();
      this.render();
    });

    row.append(startBtn, pauseBtn, resetBtn, addDualBtn);
    return row;
  }

  private buildSpeedRow(): HTMLDivElement {
    const row = document.createElement("div");
    row.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:6px;";

    const label = document.createElement("span");
    label.textContent = "Sim Speed:";
    label.style.color = this.palette.speedLabel;
    row.appendChild(label);

    for (const scale of [1, 2, 5, 10]) {
      const btn = this.makeButton(`${scale}x`, "#334155", () => {
        this.engine.setTimeScale(scale);
        this.onTimeScaleChange?.(scale);
        this.render();
      });
      row.appendChild(btn);
    }

    return row;
  }

  /** แถวปุ่มมุมมอง (rack structure / camera follow / fit screen) — เฉพาะ dev panel */
  private buildViewToolsRow(): HTMLDivElement {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:6px;margin-top:8px;";

    const rackBtn = this.makeButton("Hide Rack", "#7c3aed", () => {
      this.rackStructureVisible = !this.rackStructureVisible;
      this.onToggleRackStructure?.(this.rackStructureVisible);
      this.refreshViewToolLabels();
    });
    rackBtn.title = "Show/Hide Rack Structure (remaining L-rails only)";
    this.rackToggleBtn = rackBtn;

    const followBtn = this.makeButton("Follow ON", "#0891b2", () => {
      this.isCameraFollowing = !this.isCameraFollowing;
      this.onToggleCameraFollow?.(this.isCameraFollowing);
      followBtn.textContent = this.isCameraFollowing
        ? "Follow ON"
        : "Follow OFF";
      this.refreshViewToolLabels();
    });
    followBtn.title = "Camera follows the crane";
    this.cameraFollowBtn = followBtn;

    const fitBtn = this.makeButton("Fit Screen", "#0d9488", () => {
      this.isCameraFollowing = false;
      this.onFitScreen?.();
      this.refreshViewToolLabels();
    });
    fitBtn.title = "Fit the whole scene in the view";
    this.fitScreenBtn = fitBtn;

    row.append(rackBtn, followBtn, fitBtn);
    return row;
  }

  private buildFooterRow(): HTMLDivElement {
    const row = document.createElement("div");
    row.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:8px;";

    const modeLabel = document.createElement("span");
    modeLabel.textContent = `MODE: ${this.mode.toUpperCase()}`;
    modeLabel.style.cssText =
      "font-size:10px;letter-spacing:0.08em;opacity:0.7;";
    modeLabel.style.color = this.palette.label;
    row.appendChild(modeLabel);

    return row;
  }

  private makeButton(
    text: string,
    bgColor: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = text;
    btn.style.cssText = [
      "flex:1",
      `background:${bgColor}`,
      "color:#ffffff",
      "border:none",
      "border-radius:6px",
      "padding:5px 6px",
      "font-size:11px",
      "font-weight:600",
      "cursor:pointer",
    ].join(";");
    btn.addEventListener("click", onClick);
    return btn;
  }
}
