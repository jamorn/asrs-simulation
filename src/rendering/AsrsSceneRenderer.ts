// src/rendering/AsrsSceneRenderer.ts
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { AppTheme } from "../config/AppMode";
import type { IRenderable } from "../core/interfaces/IRenderable";
import type { StackerCrane } from "../domain/crane/StackerCrane";
import type { WarehouseGrid } from "../domain/warehouse/WarehouseGrid";
import type { AsrsSimulationEngine } from "../simulation/AsrsSimulationEngine";
import { AsrsAisleUnitBuilder } from "./builders/AsrsAisleUnitBuilder";
import {
  buildCargoGeometry,
  buildPalletGeometry,
} from "./builders/PalletBuilder";

export interface AsrsSceneRendererProps {
  readonly container: HTMLElement;
  readonly engine: AsrsSimulationEngine;
  readonly crane: StackerCrane;
  readonly grid: WarehouseGrid;
}

type CraneMaterials = {
  yellowSteel: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  railSteel: THREE.MeshStandardMaterial;
  chainMetal: THREE.MeshStandardMaterial;
  polyRoller: THREE.MeshStandardMaterial;
  bufferRubber: THREE.MeshStandardMaterial;
  orangeCarriage: THREE.MeshStandardMaterial;
  cargoBox: THREE.MeshStandardMaterial;
};

/**
 * ผังพิกัดตาม ref5.html / RackBank:
 *   X = ความลึกเข้าไปใน rack (LEFT −, RIGHT +) — fork ยื่น
 *   Y = ความสูง (0 = พื้น)
 *   Z = ทางเดินของเครน (bay) — travel + เสาคู่ + พาเลท 2 ตัวเรียงตาม Z
 */
export class AsrsSceneRenderer implements IRenderable {
  private readonly container: HTMLElement;
  private readonly engine: AsrsSimulationEngine;
  private readonly crane: StackerCrane;
  private readonly grid: WarehouseGrid;

  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly controls: OrbitControls;

  // ---- Crane visual groups (ตาม ref5 DoubleMastASRSCrane) ----
  private readonly craneGroup: THREE.Group;
  private readonly mobileAssemblyGroup: THREE.Group;
  private readonly carriageGroup: THREE.Group;
  private readonly forksGroup: THREE.Group;

  // ---- Crane dimension params (ตาม ref5) ----
  private readonly mastInnerSpanZ: number;
  private readonly mastRadius: number;
  private readonly mastTopY: number;
  private readonly bogieTopY: number;
  private readonly carriageDepthX: number;
  private readonly carriageLengthZ: number;
  private readonly carriageHeightY: number;
  private readonly forkThickness: number;
  private readonly palletCenterOffsetZ: number;
  private readonly lowestForkTopY: number;
  /** |X| ของกึ่งกลางพาเลทใน rack (halfAisle + rackDepth/2) */
  private readonly slotCenterDistanceXMeters: number;

  /** พาเลท (เขียว) + กล่องสินค้า (น้ำตาล) แยก InstancedMesh */
  private readonly palletInstancedMesh: THREE.InstancedMesh;
  private readonly cargoInstancedMesh: THREE.InstancedMesh;
  private aisleUnit: AsrsAisleUnitBuilder | null = null;

  // ---- Theme-aware lighting/env handles (three.js environment) ----
  private readonly ambientLight: THREE.AmbientLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly floorMat: THREE.MeshStandardMaterial;
  private envTexture: THREE.Texture | null = null;

  // ---- Camera follow / fit ----
  private cameraFollowEnabled = false;
  /** จุดโฟกัสของ follow (ตำแหน่ง carriage ปัจจุบัน — ปรับตาม travel/hoist) */
  private readonly followTarget = new THREE.Vector3();
  /**
   * offset ระยะใกล้ๆ จากจุดโฟกัส (close-up) — เงยเล็กน้อย เฉียงข้าม aisle
   * ระยะ ~8-11m ทำให้เห็นงา 4 แฉก + พาเลทใน slot ชัดเจน
   */
  private readonly followOffset = new THREE.Vector3(5.6, 3.4, 7.2);
  /** กำลัง ease (0..1) ต่อเฟรม */
  private readonly followEase = 0.12;

  private readonly dummyMatrix = new THREE.Matrix4();
  private readonly dummyPosition = new THREE.Vector3();
  private readonly dummyQuaternion = new THREE.Quaternion();
  private readonly dummyScale = new THREE.Vector3(1, 1, 1);

  private rafId: number | null = null;
  private lastFrameTimeMs = 0;

  constructor(props: AsrsSceneRendererProps) {
    this.container = props.container;
    this.engine = props.engine;
    this.crane = props.crane;
    this.grid = props.grid;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0f19);

    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 400);
    this.camera.position.set(34, 22, 38);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 6.5, 0);

    // ---- three.js environment: RoomEnvironment IBL + PMREM (ตาม ref HTML) ----
    this.setupEnvironmentTexture();

    const lights = this.setupLightingAndFloor();
    this.ambientLight = lights.ambient;
    this.hemiLight = lights.hemi;
    this.dirLight = lights.dir;
    this.fillLight = lights.fill;
    this.floorMat = lights.floorMat;

    this.buildRackStructure();

    // ---- Crane dimensions (ตาม ref5) ----
    const rackLayout = this.grid.getLayoutConfig().rack;
    const trackHeight = rackLayout.levels * rackLayout.levelHeightMeters + 0.8;
    this.mastTopY = trackHeight - 0.45;
    this.bogieTopY = 0.18;
    this.mastRadius = 0.18;
    // mastInnerSpanZ = carriageLengthZ(3.14) + rollerAssemblySpace(0.18)*2 = 3.50
    this.mastInnerSpanZ = 3.5;
    // carriage depth X = aisleWidth − 0.24 = 2.36 (gap 120mm จากหน้า rack)
    this.carriageDepthX = rackLayout.aisleWidthMeters - 0.24;
    this.carriageLengthZ = 3.14;
    this.carriageHeightY = 0.26;
    this.forkThickness = 0.055;
    // pallet 2 ตัว center ที่ z = ±0.74 (ตรง L-rail RackBank)
    this.palletCenterOffsetZ = 0.74;
    this.lowestForkTopY = 0.55;
    this.slotCenterDistanceXMeters =
      rackLayout.aisleWidthMeters / 2 + this.grid.getRackDepthMeters() / 2;

    const maxPallets = Math.max(64, this.grid.getTotalSlotCount() + 8);
    const palletDims = {
      widthMeters: rackLayout.palletWidthMeters,
      lengthMeters: rackLayout.palletDepthMeters,
      totalHeightMeters: 1.1,
    };
    const palletGeo = buildPalletGeometry({
      widthMeters: palletDims.widthMeters,
      lengthMeters: palletDims.lengthMeters,
      heightMeters: 0.15,
    });
    const palletMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      roughness: 0.6,
      metalness: 0.1,
    });
    this.palletInstancedMesh = new THREE.InstancedMesh(
      palletGeo,
      palletMat,
      maxPallets,
    );
    this.palletInstancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.palletInstancedMesh.castShadow = true;
    this.palletInstancedMesh.receiveShadow = true;
    this.scene.add(this.palletInstancedMesh);

    const cargoGeo = buildCargoGeometry(palletDims);
    const cargoMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a2b,
      roughness: 0.8,
      metalness: 0.05,
    });
    this.cargoInstancedMesh = new THREE.InstancedMesh(
      cargoGeo,
      cargoMat,
      maxPallets,
    );
    this.cargoInstancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cargoInstancedMesh.castShadow = true;
    this.cargoInstancedMesh.receiveShadow = true;
    this.scene.add(this.cargoInstancedMesh);

    // ---- Build crane groups (ref5 geometry) ----
    this.craneGroup = new THREE.Group();
    this.mobileAssemblyGroup = new THREE.Group();
    this.carriageGroup = new THREE.Group();
    this.forksGroup = new THREE.Group();

    const m = this.createCraneMaterials();
    this.buildLowerBogie(m);
    this.buildTwinCircularMasts(m);
    this.buildTopTieBeamAndRollers(m);
    this.buildOverheadMonorailGuide(m);
    this.buildOrangeCarriageAndForks(m);

    this.craneGroup.add(this.mobileAssemblyGroup);
    this.scene.add(this.craneGroup);

    window.addEventListener("resize", this.handleResize);
  }

  private createCraneMaterials(): CraneMaterials {
    return {
      yellowSteel: new THREE.MeshStandardMaterial({
        color: 0xeab308,
        metalness: 0.62,
        roughness: 0.34,
      }),
      darkSteel: new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.78,
        roughness: 0.28,
      }),
      railSteel: new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        metalness: 0.88,
        roughness: 0.22,
      }),
      chainMetal: new THREE.MeshStandardMaterial({
        color: 0x64748b,
        metalness: 0.85,
        roughness: 0.32,
      }),
      polyRoller: new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        metalness: 0.2,
        roughness: 0.45,
      }),
      bufferRubber: new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        metalness: 0.15,
        roughness: 0.8,
      }),
      orangeCarriage: new THREE.MeshStandardMaterial({
        color: 0xea580c,
        metalness: 0.5,
        roughness: 0.4,
      }),
      cargoBox: new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.4,
        metalness: 0.2,
      }),
    };
  }

  /** ล้อเหล็กทึบ + chassis + wheel blocks (ref5 buildLowerBogie) */
  private buildLowerBogie(m: CraneMaterials): void {
    const bogieGroup = new THREE.Group();
    const outerSpanZ = this.mastInnerSpanZ + this.mastRadius * 4 + 0.36;
    const railTopY = 0.22; // CenterCraneTrack floor rail top
    const bodyHeight = Math.min(0.14, this.bogieTopY);
    const bodyCenterY = railTopY + bodyHeight / 2;

    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, bodyHeight, outerSpanZ),
      m.yellowSteel,
    );
    chassis.position.set(0, bodyCenterY, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    bogieGroup.add(chassis);

    // ล้อเหล็กทึบ (solid steel wheels) วิ่งบนราง
    const wheelRadius = 0.09;
    const wheelWidth = 0.1;
    const mastCenterZ = this.mastInnerSpanZ / 2 + this.mastRadius;
    [-mastCenterZ, 0, mastCenterZ].forEach((wz) => {
      const wheelBlock = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, bodyHeight + 0.02, 0.3),
        m.darkSteel,
      );
      wheelBlock.position.set(0, bodyCenterY, wz);
      bogieGroup.add(wheelBlock);

      for (const xs of [-1, 1]) {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 24),
          m.railSteel,
        );
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(xs * 0.12, railTopY + wheelRadius, wz);
        wheel.castShadow = true;
        bogieGroup.add(wheel);
      }
    });

    this.mobileAssemblyGroup.add(bogieGroup);
  }

  /** เสาคู่กลม + chain + sprocket (ref5 buildTwinCircularMastsAndHoists) */
  private buildTwinCircularMasts(m: CraneMaterials): void {
    const bogieTopY = this.bogieTopY;
    const columnHeight = this.mastTopY - bogieTopY;
    const mastCenterOffsetZ = this.mastInnerSpanZ / 2 + this.mastRadius;

    [-1, 1].forEach((side) => {
      const mastUnit = new THREE.Group();
      const cz = side * mastCenterOffsetZ;
      const innerFaceZ = side * (this.mastInnerSpanZ / 2);

      const cylinder = new THREE.Mesh(
        new THREE.CylinderGeometry(
          this.mastRadius,
          this.mastRadius,
          columnHeight,
          28,
        ),
        m.yellowSteel,
      );
      cylinder.position.set(0, bogieTopY + columnHeight / 2, cz);
      cylinder.castShadow = true;
      cylinder.receiveShadow = true;
      mastUnit.add(cylinder);

      [-0.14, 0.14].forEach((rx) => {
        const vRail = new THREE.Mesh(
          new THREE.BoxGeometry(0.045, columnHeight, 0.035),
          m.railSteel,
        );
        vRail.position.set(
          rx,
          bogieTopY + columnHeight / 2,
          innerFaceZ + side * 0.0175,
        );
        vRail.castShadow = true;
        mastUnit.add(vRail);
      });

      const chainZ = innerFaceZ + side * 0.085;
      const topSprocketY = this.mastTopY - 0.16;
      const botSprocketY = bogieTopY + 0.18;
      [-0.1, 0.1].forEach((cx) => {
        [topSprocketY, botSprocketY].forEach((sy) => {
          const sprocket = new THREE.Mesh(
            new THREE.CylinderGeometry(0.065, 0.065, 0.04, 18),
            m.darkSteel,
          );
          sprocket.rotation.z = Math.PI / 2;
          sprocket.position.set(cx, sy, chainZ);
          mastUnit.add(sprocket);
        });
        const chainSpanH = topSprocketY - botSprocketY;
        const chainMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.025, chainSpanH, 0.03),
          m.chainMetal,
        );
        chainMesh.position.set(cx, botSprocketY + chainSpanH / 2, chainZ);
        chainMesh.castShadow = true;
        mastUnit.add(chainMesh);
      });

      this.mobileAssemblyGroup.add(mastUnit);
    });
  }

  /** top tie beam + buffer + guide rollers (ref5 buildTopTieBeamAndRollers) */
  private buildTopTieBeamAndRollers(m: CraneMaterials): void {
    const outerSpanZ = this.mastInnerSpanZ + this.mastRadius * 4;
    const beamH = 0.2;
    const beamY = this.mastTopY + beamH / 2;

    const tieBeam = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, beamH, outerSpanZ),
      m.yellowSteel,
    );
    tieBeam.position.set(0, beamY, 0);
    tieBeam.castShadow = true;
    this.mobileAssemblyGroup.add(tieBeam);

    const bufferLenZ = 0.12;
    [-1, 1].forEach((side) => {
      const buffer = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.14, bufferLenZ),
        m.bufferRubber,
      );
      buffer.position.set(0, beamY, side * (outerSpanZ / 2 + bufferLenZ / 2));
      this.mobileAssemblyGroup.add(buffer);
    });

    const monorailWebY = this.mastTopY + 0.42;
    [-1.15, 1.15].forEach((rz) => {
      const bracket = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.12, 0.24),
        m.darkSteel,
      );
      bracket.position.set(0, this.mastTopY + beamH + 0.06, rz);
      this.mobileAssemblyGroup.add(bracket);

      [-1, 1].forEach((xSide) => {
        const hRoller = new THREE.Mesh(
          new THREE.CylinderGeometry(0.055, 0.055, 0.045, 20),
          m.polyRoller,
        );
        hRoller.position.set(xSide * 0.055, monorailWebY, rz);
        hRoller.castShadow = true;
        this.mobileAssemblyGroup.add(hRoller);
      });
    });
  }

  /** overhead monorail guide rail (ref5 buildOverheadMonorailGuide) */
  private buildOverheadMonorailGuide(m: CraneMaterials): void {
    const rackLayout = this.grid.getLayoutConfig().rack;
    const bays = rackLayout.bays;
    const bayWidth = this.grid.getBayWidthMeters();
    const railLength = bays * bayWidth + 3.0;
    const webY = this.mastTopY + 0.42;
    const webH = 0.24;
    const webThick = 0.025;
    const flangeW = 0.2;
    const flangeH = 0.025;

    const web = new THREE.Mesh(
      new THREE.BoxGeometry(webThick, webH, railLength),
      m.railSteel,
    );
    web.position.set(0, webY, 0);
    web.castShadow = true;
    this.craneGroup.add(web);

    [-1, 1].forEach((fSide) => {
      const flange = new THREE.Mesh(
        new THREE.BoxGeometry(flangeW, flangeH, railLength),
        m.darkSteel,
      );
      flange.position.set(0, webY + fSide * (webH / 2 + flangeH / 2), 0);
      this.craneGroup.add(flange);
    });

    const spanAcrossAisle =
      rackLayout.aisleWidthMeters + this.grid.getRackDepthMeters() * 2;
    const crossBeamY = webY + webH / 2 + flangeH + 0.07;
    const totalLength = bays * bayWidth;
    const startZ = -totalLength / 2;

    for (let b = 0; b <= bays; b += 2) {
      const z = startZ + b * bayWidth;
      const crossBeam = new THREE.Mesh(
        new THREE.BoxGeometry(spanAcrossAisle, 0.14, 0.14),
        m.yellowSteel,
      );
      crossBeam.position.set(0, crossBeamY, z);
      this.craneGroup.add(crossBeam);
    }
  }

  /** orange carriage + 4 fork blades + guide rollers (ref5) */
  private buildOrangeCarriageAndForks(m: CraneMaterials): void {
    const forkTopLocalY = 0;
    const forkCenterLocalY = forkTopLocalY - this.forkThickness / 2;
    const carriageTopLocalY = -this.forkThickness - 0.015;
    const carriageCenterLocalY = carriageTopLocalY - this.carriageHeightY / 2;

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(
        this.carriageDepthX,
        this.carriageHeightY,
        this.carriageLengthZ,
      ),
      m.orangeCarriage,
    );
    body.position.set(0, carriageCenterLocalY, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    this.carriageGroup.add(body);

    [-1, 1].forEach((zSide) => {
      [-0.14, 0.14].forEach((rx) => {
        const roller = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 0.06, 16),
          m.polyRoller,
        );
        roller.rotation.z = Math.PI / 2;
        roller.position.set(
          rx,
          carriageCenterLocalY,
          zSide * (this.mastInnerSpanZ / 2 - 0.025),
        );
        this.carriageGroup.add(roller);
      });
    });

    // 4 fork blades: 2 คู่ center z = ±0.74
    const palletCentersZ = [
      -this.palletCenterOffsetZ,
      this.palletCenterOffsetZ,
    ];
    const forkPairGapZ = 0.68;
    const forkBladeWidthZ = 0.15;
    const rackDepth = this.grid.getRackDepthMeters();
    const forkBladeLengthX = Math.min(
      this.carriageDepthX - 0.1,
      rackDepth - 0.1,
    );

    palletCentersZ.forEach((pz) => {
      [-1, 1].forEach((bladeOffsetSign) => {
        const fz = pz + bladeOffsetSign * (forkPairGapZ / 2);

        const lowerTrack = new THREE.Mesh(
          new THREE.BoxGeometry(
            forkBladeLengthX + 0.14,
            0.035,
            forkBladeWidthZ + 0.03,
          ),
          m.darkSteel,
        );
        lowerTrack.position.set(
          0,
          forkCenterLocalY - this.forkThickness / 2 - 0.02,
          fz,
        );
        this.carriageGroup.add(lowerTrack);

        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(
            forkBladeLengthX,
            this.forkThickness,
            forkBladeWidthZ,
          ),
          m.darkSteel,
        );
        blade.position.set(0, forkCenterLocalY, fz);
        blade.castShadow = true;
        blade.receiveShadow = true;
        this.forksGroup.add(blade);
      });
    });

    this.carriageGroup.add(this.forksGroup);
    this.carriageGroup.position.set(0, this.lowestForkTopY, 0);
    this.mobileAssemblyGroup.add(this.carriageGroup);
  }

  public startLoop(): void {
    if (this.rafId !== null) {
      return;
    }
    this.lastFrameTimeMs = performance.now();
    const tick = (nowMs: number) => {
      const dtSec = (nowMs - this.lastFrameTimeMs) / 1000;
      this.lastFrameTimeMs = nowMs;
      this.engine.update(dtSec);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public render(): void {
    const pos = this.crane.getCarriageWorldPosition();
    const deflection = this.crane.mast.getDeflectionMetrics();

    // travel: ย้ายทั้ง mobile assembly ตาม Z (bogie position)
    const travelZ = this.crane.bogie.getPosition();
    this.mobileAssemblyGroup.position.z = travelZ;

    // hoist: carriage local y = ระดับผิวบนงา (fork top) = pos.y
    const hoistForkTopY = Math.max(this.lowestForkTopY, pos.y);
    this.carriageGroup.position.set(
      deflection.carriageDeflectionXMeters,
      hoistForkTopY,
      0,
    );

    // fork extension: ขยับ forksGroup ตาม signedExtension (LEFT −X / RIGHT +X)
    const arm1 = this.crane.forks.getArmBySlot(1);
    const arm2 = this.crane.forks.getArmBySlot(2);
    const signedExt =
      Math.abs(arm1.signedExtensionMeters) >=
      Math.abs(arm2.signedExtensionMeters)
        ? arm1.signedExtensionMeters
        : arm2.signedExtensionMeters;
    this.forksGroup.position.x = signedExt;

    this.syncPalletsToInstancedMesh();

    if (this.cameraFollowEnabled) {
      this.updateFollowTarget();
      // ease กล้องเข้าไปจ้องใกล้ๆ (close-up) เครนที่กำลังทำงาน → ตาใกล้ + มอง점เลื่อนตาม carriage
      const desiredPos = this.followTarget.clone().add(this.followOffset);
      this.camera.position.lerp(desiredPos, this.followEase);
      this.controls.target.lerp(this.followTarget, this.followEase);
      this.camera.lookAt(this.controls.target);
    } else {
      this.controls.update();
    }

    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.stopLoop();
    window.removeEventListener("resize", this.handleResize);
    this.controls.dispose();
    this.envTexture?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  /** สร้าง PMREM environment จาก RoomEnvironment (IBL — ให้โลหะดูสมจริง) */
  private setupEnvironmentTexture(): void {
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();
    this.envTexture = pmremGenerator.fromScene(envScene, 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.4;
    pmremGenerator.dispose();
  }

  private setupLightingAndFloor(): {
    ambient: THREE.AmbientLight;
    hemi: THREE.HemisphereLight;
    dir: THREE.DirectionalLight;
    fill: THREE.DirectionalLight;
    floor: THREE.Mesh;
    floorMat: THREE.MeshStandardMaterial;
  } {
    const ambient = new THREE.AmbientLight(0xffffff, 0.9);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 0.8);
    hemi.position.set(0, 40, 0);
    this.scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.75);
    dirLight.position.set(15, 32, 20);
    dirLight.castShadow = true;
    this.scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0xcfe3ff, 0.6);
    fillLight.position.set(-20, 18, -18);
    this.scene.add(fillLight);

    const floorGeo = new THREE.PlaneGeometry(110, 110);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.85,
      metalness: 0.1,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const gridHelper = new THREE.GridHelper(100, 100, 0x1e293b, 0x172033);
    gridHelper.position.y = 0.005;
    this.scene.add(gridHelper);

    return {
      ambient,
      hemi,
      dir: dirLight,
      fill: fillLight,
      floor,
      floorMat,
    };
  }

  /** ปรับ three.js environment / แสง / พื้น ตาม dark–light theme */
  public setTheme(theme: AppTheme): void {
    const isLight = theme === "light";
    const bgHex = isLight ? 0xcbd5e1 : 0x0b0f19;
    const floorHex = isLight ? 0xcbd5e1 : 0x0f172a;

    (this.scene.background as THREE.Color).setHex(bgHex);
    if (isLight) {
      // โหมดสว่าง: ไม่มี fog เข้ม, แสงสมดุล
      this.scene.fog = new THREE.Fog(bgHex, 90, 260);
    } else {
      this.scene.fog = null;
    }
    this.floorMat.color.setHex(floorHex);

    this.ambientLight.intensity = isLight ? 1.05 : 0.9;
    this.hemiLight.intensity = isLight ? 1.0 : 0.8;
    this.dirLight.intensity = isLight ? 2.0 : 1.75;
    this.fillLight.intensity = isLight ? 0.55 : 0.6;
    this.scene.environmentIntensity = isLight ? 0.55 : 0.4;
    this.renderer.toneMappingExposure = isLight ? 1.05 : 1.1;
  }

  /** แสดง/ซ่อนเฉพาะโครงสร้างrack (เสา/คาน) — L-rail ยังแสดงเสมอ */
  public setRackStructureVisible(visible: boolean): void {
    this.aisleUnit?.setStructureVisible(visible);
  }

  /** จัดกล้องให้มองเห็นทั้งฉาก (rack + เครน) */
  public fitToScene(): void {
    const layout = this.grid.getLayoutConfig().rack;
    const bayWidth = this.grid.getBayWidthMeters();
    const halfLength = (layout.bays * bayWidth) / 2;
    const halfHeight = (layout.levels * layout.levelHeightMeters) / 2 + 1;
    const halfWidth =
      layout.aisleWidthMeters / 2 + this.grid.getRackDepthMeters();

    const target = new THREE.Vector3(0, halfHeight, 0);
    // ระยะห่างที่ทำให้ทั้ง rack ยาว (Z) เห็นในกรอบกล้อง 45° FOV
    const fitZ = halfLength / Math.tan(THREE.MathUtils.degToRad(45 / 2));
    const fitY = halfHeight / Math.tan(THREE.MathUtils.degToRad(45 / 2));
    const distance = Math.max(fitZ, fitY, halfWidth * 2.6) * 1.15;

    const dir = new THREE.Vector3(0.72, 0.46, 0.8).normalize();
    this.camera.position.copy(target).addScaledVector(dir, distance);
    this.controls.target.copy(target);
    this.controls.update();
  }

  /** เปิด/ปิด กล้องติดตามเครน (follow) แบบ close-up */
  public setCameraFollow(enabled: boolean): void {
    this.cameraFollowEnabled = enabled;
    // ระหว่าง follow กล้องถูกคุมโดย renderer — ปิดการลาก/ซูมของ user ชั่วคราว
    this.controls.enabled = !enabled;
    if (enabled) {
      // snap จุดโฟกัสไปที่เครนทันที แล้วค่อย ease กล้องเข้าใกล้ในเฟรมถัดไป
      this.updateFollowTarget();
      this.controls.target.copy(this.followTarget);
    }
  }

  public isCameraFollowing(): boolean {
    return this.cameraFollowEnabled;
  }

  private updateFollowTarget(): void {
    // จุดโฟกัส = จุดทำงานของเครน (carriage/งา) — ขยับตาม travel(Z) + hoist(Y)
    // มี fork ยื่นออกไปทาง X ด้วย → โฟกัสกลางระหว่างแขนกับงา
    const travelZ = this.crane.bogie.getPosition();
    const hoistY = Math.max(
      this.lowestForkTopY,
      this.crane.carriage.getPosition(),
    );
    const arm1 = this.crane.forks.getArmBySlot(1);
    const arm2 = this.crane.forks.getArmBySlot(2);
    const signedExt =
      Math.abs(arm1.signedExtensionMeters) >=
      Math.abs(arm2.signedExtensionMeters)
        ? arm1.signedExtensionMeters
        : arm2.signedExtensionMeters;
    const focusX = signedExt * 0.5;
    this.followTarget.set(focusX, hoistY + 0.4, travelZ);
  }

  private buildRackStructure(): void {
    const layout = this.grid.getLayoutConfig();
    this.aisleUnit = new AsrsAisleUnitBuilder({ rack: layout.rack });
    this.scene.add(this.aisleUnit.group);
  }

  private syncPalletsToInstancedMesh(): void {
    let instanceIndex = 0;

    const writeInstance = (position: THREE.Vector3): void => {
      this.dummyMatrix.compose(position, this.dummyQuaternion, this.dummyScale);
      this.palletInstancedMesh.setMatrixAt(instanceIndex, this.dummyMatrix);
      this.cargoInstancedMesh.setMatrixAt(instanceIndex, this.dummyMatrix);
      instanceIndex += 1;
    };

    // พาเลทใน rack — base วางที่ระดับ hoistYMeters (pallet seat)
    for (const slot of this.grid.getAllSlots()) {
      const pallet = slot.getPallet();
      if (
        !pallet ||
        instanceIndex >= this.palletInstancedMesh.instanceMatrix.count
      ) {
        continue;
      }
      const coords = this.grid.getSlotWorldCoordinates(slot.location);
      this.dummyPosition.set(
        coords.forkXMeters,
        coords.hoistYMeters,
        coords.travelZMeters,
      );
      writeInstance(this.dummyPosition);
    }

    // พาเลทที่ถือบน carriage — วางบนงา z = ±0.74, x ตาม signed extension
    const pos = this.crane.getCarriageWorldPosition();
    const travelZ = this.crane.bogie.getPosition();
    const palletBaseY = Math.max(this.lowestForkTopY, pos.y);
    for (const slotId of [1, 2] as const) {
      const carriagePallet = this.crane.carriage.getPallet(slotId);
      if (!carriagePallet) {
        continue;
      }
      if (instanceIndex >= this.palletInstancedMesh.instanceMatrix.count) {
        continue;
      }
      const armZ =
        slotId === 1 ? -this.palletCenterOffsetZ : this.palletCenterOffsetZ;
      const signedExt =
        slotId === 1
          ? this.crane.forks.getArmBySlot(1).signedExtensionMeters
          : this.crane.forks.getArmBySlot(2).signedExtensionMeters;
      // พาเลทที่กอดอยู่บนงา: งาสอดลึกเกินกึ่งกลางพาเลท (forkInset) แต่ตัวพาเลท
      // ยังอยู่ที่ตำแหน่งเดิม → clamp ระยะ X ของพาเลทไว้ไม่ให้เลยตำแหน่งโซน slot
      const palletX =
        Math.sign(signedExt) *
        Math.min(Math.abs(signedExt), this.slotCenterDistanceXMeters);
      this.dummyPosition.set(palletX, palletBaseY, travelZ + armZ);
      writeInstance(this.dummyPosition);
    }

    this.palletInstancedMesh.count = instanceIndex;
    this.palletInstancedMesh.instanceMatrix.needsUpdate = true;
    this.cargoInstancedMesh.count = instanceIndex;
    this.cargoInstancedMesh.instanceMatrix.needsUpdate = true;
  }

  private handleResize = (): void => {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };
}
