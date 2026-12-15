// src/rendering/builders/CenterCraneTrackBuilder.ts
import * as THREE from "three";

/**
 * พอร์ตตรงจาก ref-code/rack.html — คลาส CenterCraneTrack
 * รางวิ่งเครนตรงกลางทางเดิน (sleeper + floor rail + top guide + buffer)
 */
export interface CenterCraneTrackOptions {
  readonly length: number;
  readonly height: number;
  readonly aisleWidth: number;
}

export class CenterCraneTrackBuilder {
  public readonly group: THREE.Group;
  private readonly length: number;
  private readonly height: number;
  private readonly aisleWidth: number;

  constructor(options: CenterCraneTrackOptions) {
    this.length = options.length;
    this.height = options.height;
    this.aisleWidth = options.aisleWidth;
    this.group = new THREE.Group();
    this.build();
  }

  private build(): void {
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.9,
      roughness: 0.2,
    });
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.6,
      roughness: 0.6,
    });
    const topBeamMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      metalness: 0.4,
      roughness: 0.5,
    });

    const sleeperCount = Math.floor(this.length / 0.75);
    const sleeperGeo = new THREE.BoxGeometry(0.75, 0.06, 0.24);
    for (let i = 0; i < sleeperCount; i++) {
      const z = -this.length / 2 + i * 0.75 + 0.375;
      const sleeper = new THREE.Mesh(sleeperGeo, baseMat);
      sleeper.position.set(0, 0.03, z);
      this.group.add(sleeper);
    }

    const floorRailGeo = new THREE.BoxGeometry(0.12, 0.16, this.length);
    const floorRail = new THREE.Mesh(floorRailGeo, railMat);
    floorRail.position.set(0, 0.14, 0);
    this.group.add(floorRail);

    const tieInterval = 6.0;
    const tieCount = Math.floor(this.length / tieInterval) + 1;
    const tieGeo = new THREE.BoxGeometry(this.aisleWidth + 0.5, 0.2, 0.2);

    for (let i = 0; i < tieCount; i++) {
      const z = -this.length / 2 + i * tieInterval;
      const tieBeam = new THREE.Mesh(tieGeo, topBeamMat);
      tieBeam.position.set(0, this.height, z);
      this.group.add(tieBeam);
    }

    const topGuideGeo = new THREE.BoxGeometry(0.16, 0.2, this.length);
    const topGuideRail = new THREE.Mesh(topGuideGeo, railMat);
    topGuideRail.position.set(0, this.height - 0.18, 0);
    this.group.add(topGuideRail);

    const bufferGeo = new THREE.BoxGeometry(0.5, 0.55, 0.42);
    const frontBuffer = new THREE.Mesh(bufferGeo, topBeamMat);
    frontBuffer.position.set(0, 0.3, this.length / 2 - 0.25);
    const backBuffer = new THREE.Mesh(bufferGeo, topBeamMat);
    backBuffer.position.set(0, 0.3, -this.length / 2 + 0.25);
    this.group.add(frontBuffer, backBuffer);
  }
}
