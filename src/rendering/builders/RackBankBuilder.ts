// src/rendering/builders/RackBankBuilder.ts
import * as THREE from "three";
import type { RackDimensionsConfig } from "../../config/WarehouseLayoutConfig";
import {
  resolveBayWidthMeters,
  resolveRackDepthMeters,
} from "../../config/WarehouseLayoutConfig";

/**
 * พอร์ตตรงจาก ref-code/rack.html — คลาส RackBank
 * สร้างชั้นวาง 1 ฝั่ง (levels × bays) รองรับ mirror ซ้าย-ขวา
 * ปรับสเกลรองรับพาเลท Heavy-Duty + L-rail ปากแตรนำร่อง
 */
export interface RackBankOptions {
  readonly rack: RackDimensionsConfig;
  readonly mirrorX: 1 | -1;
}

export class RackBankBuilder {
  public readonly group: THREE.Group;
  private readonly palletWidth: number;
  private readonly sideClearance: number;
  private readonly levels: number;
  private readonly bays: number;
  private readonly palletsPerBay: number;
  private readonly bayWidth: number;
  private readonly levelHeight: number;
  private readonly rackDepth: number;
  private readonly mirrorX: 1 | -1;

  /** กลุ่มโครงสร้าง (เสา upright + คาน beam + baseplate + brace) — ซ่อนได้ */
  private readonly structureGroup: THREE.Group;
  /** กลุ่มราง L (L-rail) — แสดงเสมอ (ไม่ถูกซ่อนด้วย structure) */
  private readonly railGroup: THREE.Group;

  private readonly materials: {
    upright: THREE.MeshStandardMaterial;
    beam: THREE.MeshStandardMaterial;
    lRail: THREE.MeshStandardMaterial;
    bracing: THREE.MeshStandardMaterial;
  };
  private readonly geometries: {
    post: THREE.BoxGeometry;
    baseplate: THREE.BoxGeometry;
    brace: THREE.BoxGeometry;
    beam: THREE.BoxGeometry;
  };

  constructor(options: RackBankOptions) {
    const rack = options.rack;
    this.palletWidth = rack.palletWidthMeters;
    this.sideClearance = rack.sideClearanceMeters;
    this.levels = rack.levels;
    this.bays = rack.bays;
    this.palletsPerBay = rack.palletsPerBay;
    this.bayWidth = resolveBayWidthMeters(rack);
    this.levelHeight = rack.levelHeightMeters;
    this.rackDepth = resolveRackDepthMeters(rack);
    this.mirrorX = options.mirrorX;

    this.group = new THREE.Group();
    this.structureGroup = new THREE.Group();
    this.railGroup = new THREE.Group();
    this.group.add(this.structureGroup, this.railGroup);
    this.materials = this.createMaterials();
    this.geometries = this.createSharedGeometries();
    this.build();
  }

  /** แสดง/ซ่อนเฉพาะโครงสร้างrack (เสา/คาน/baseplate/brace) — L-rail ยังแสดงเสมอ */
  public setStructureVisible(visible: boolean): void {
    this.structureGroup.visible = visible;
  }

  public getTotalHeight(): number {
    return this.levels * this.levelHeight + 0.8;
  }

  public getTotalLength(): number {
    return this.bays * this.bayWidth;
  }

  private createMaterials() {
    return {
      upright: new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        metalness: 0.6,
        roughness: 0.4,
      }),
      beam: new THREE.MeshStandardMaterial({
        color: 0xea580c,
        metalness: 0.5,
        roughness: 0.4,
      }),
      lRail: new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.65,
        roughness: 0.35,
      }),
      bracing: new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.7,
        roughness: 0.3,
      }),
    };
  }

  private createSharedGeometries() {
    const totalHeight = this.getTotalHeight();
    const postSize = 0.16;
    const beamHeight = 0.16;
    const beamThick = 0.1;
    const spanZ = this.bayWidth - 0.16;
    const stepY = 1.275;
    const diagLen = Math.hypot(this.rackDepth, stepY);

    return {
      post: new THREE.BoxGeometry(postSize, totalHeight, postSize),
      baseplate: new THREE.BoxGeometry(0.32, 0.05, 0.32),
      brace: new THREE.BoxGeometry(diagLen, 0.05, 0.05),
      beam: new THREE.BoxGeometry(beamThick, beamHeight, spanZ),
    };
  }

  private build(): void {
    const totalLength = this.getTotalLength();
    const totalHeight = this.getTotalHeight();
    const startZ = -totalLength / 2;

    for (let b = 0; b <= this.bays; b++) {
      const z = startZ + b * this.bayWidth;
      const frame = this.createUprightFrame(totalHeight);
      frame.position.set(0, 0, z);
      this.structureGroup.add(frame);
    }

    for (let lvl = 0; lvl < this.levels; lvl++) {
      const y = 0.45 + lvl * this.levelHeight;
      for (let b = 0; b < this.bays; b++) {
        const zCenter = startZ + b * this.bayWidth + this.bayWidth / 2;
        const bayLevel = this.createBayLevel();
        // แยกส่วนโครงสร้าง (beam) และราง L (rail) คนละกลุ่ม
        bayLevel.structure.position.set(0, y, zCenter);
        bayLevel.rails.position.set(0, y, zCenter);
        this.structureGroup.add(bayLevel.structure);
        this.railGroup.add(bayLevel.rails);
      }
    }

    this.group.scale.x = this.mirrorX;
  }

  private createUprightFrame(height: number): THREE.Group {
    const frameGroup = new THREE.Group();
    const frontX = 0;
    const backX = this.rackDepth;

    const frontPost = new THREE.Mesh(
      this.geometries.post,
      this.materials.upright,
    );
    frontPost.position.set(frontX, height / 2, 0);
    frontPost.castShadow = true;

    const backPost = new THREE.Mesh(
      this.geometries.post,
      this.materials.upright,
    );
    backPost.position.set(backX, height / 2, 0);
    backPost.castShadow = true;

    const baseFront = new THREE.Mesh(
      this.geometries.baseplate,
      this.materials.bracing,
    );
    baseFront.position.set(frontX, 0.025, 0);
    const baseBack = new THREE.Mesh(
      this.geometries.baseplate,
      this.materials.bracing,
    );
    baseBack.position.set(backX, 0.025, 0);

    frameGroup.add(frontPost, backPost, baseFront, baseBack);

    const stepY = 1.275;
    const diagAngle = Math.atan2(stepY, this.rackDepth);
    const steps = Math.floor((height - 0.5) / stepY);

    for (let i = 0; i < steps; i++) {
      const brace = new THREE.Mesh(
        this.geometries.brace,
        this.materials.bracing,
      );
      const dir = i % 2 === 0 ? 1 : -1;
      brace.position.set(this.rackDepth / 2, 0.4 + i * stepY + stepY / 2, 0);
      brace.rotation.z = dir * diagAngle;
      frameGroup.add(brace);
    }

    return frameGroup;
  }

  private createLShapedRail(
    length: number,
    lipHeight = 0.16,
    flangeWidth = 0.18,
    thickness = 0.032,
  ): THREE.Group {
    const railGroup = new THREE.Group();

    const horizGeo = new THREE.BoxGeometry(length, thickness, flangeWidth);
    const horizMesh = new THREE.Mesh(horizGeo, this.materials.lRail);
    horizMesh.position.set(length / 2, thickness / 2, 0);
    horizMesh.castShadow = true;
    horizMesh.receiveShadow = true;
    railGroup.add(horizMesh);

    const innerZ = -flangeWidth / 2 + thickness / 2;
    const flareLength = 0.28;
    const flareOutZ = innerZ - 0.06;

    const wallShape = new THREE.Shape();
    wallShape.moveTo(0, flareOutZ - thickness / 2);
    wallShape.lineTo(flareLength, innerZ - thickness / 2);
    wallShape.lineTo(length, innerZ - thickness / 2);
    wallShape.lineTo(length, innerZ + thickness / 2);
    wallShape.lineTo(flareLength, innerZ + thickness / 2);
    wallShape.lineTo(0, flareOutZ + thickness / 2);
    wallShape.closePath();

    const extrudeGeo = new THREE.ExtrudeGeometry(wallShape, {
      depth: lipHeight - thickness,
      bevelEnabled: false,
    });
    extrudeGeo.rotateX(-Math.PI / 2);

    const wallMesh = new THREE.Mesh(extrudeGeo, this.materials.lRail);
    wallMesh.position.set(0, thickness, 0);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    railGroup.add(wallMesh);

    return railGroup;
  }

  private createBayLevel(): { structure: THREE.Group; rails: THREE.Group } {
    const structureGroup = new THREE.Group();
    const railGroup = new THREE.Group();
    const beamHeight = 0.16;
    const spanZ = this.bayWidth - 0.16;

    const frontBeam = new THREE.Mesh(this.geometries.beam, this.materials.beam);
    frontBeam.position.set(0, 0, 0);
    frontBeam.castShadow = true;

    const backBeam = new THREE.Mesh(this.geometries.beam, this.materials.beam);
    backBeam.position.set(this.rackDepth, 0, 0);
    backBeam.castShadow = true;

    structureGroup.add(frontBeam, backBeam);

    const slotZ = spanZ / this.palletsPerBay;
    const railPairSpan = Math.min(
      this.palletWidth + this.sideClearance,
      slotZ - 0.28,
    );
    const flangeW = 0.16;
    const railThick = 0.032;

    for (let p = 0; p < this.palletsPerBay; p++) {
      const slotCenterZ = -spanZ / 2 + (p + 0.5) * slotZ;

      const leftLRail = this.createLShapedRail(
        this.rackDepth,
        0.16,
        flangeW,
        railThick,
      );
      leftLRail.scale.z = -1;
      leftLRail.position.set(0, beamHeight / 2, slotCenterZ - railPairSpan / 2);
      railGroup.add(leftLRail);

      const rightLRail = this.createLShapedRail(
        this.rackDepth,
        0.16,
        flangeW,
        railThick,
      );
      rightLRail.position.set(
        0,
        beamHeight / 2,
        slotCenterZ + railPairSpan / 2,
      );
      railGroup.add(rightLRail);
    }

    return { structure: structureGroup, rails: railGroup };
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    for (const mat of Object.values(this.materials)) {
      mat.dispose();
    }
  }
}
