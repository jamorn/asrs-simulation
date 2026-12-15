// src/rendering/builders/PalletBuilder.ts
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * พอร์ตจาก ref-code/polimaxx_pallet.js → คืน geometry เดียว (merged)
 * ให้ใช้กับ InstancedMesh ได้ (เร็ว) ยังเห็นสัน runner + ช่อง fork pocket
 *
 * แกนที่ใช้ในระบบนี้:
 *   X = ความกว้างพาเลท (widthMeters) — ทิศที่งารถสอดเข้า (fork pocket ตาม X)
 *   Z = ความลึกพาเลท (lengthMeters)
 *   Y = ความสูง (heightMeters จากพื้นถึงผิวบน deck)
 */
export interface PalletGeometryParams {
  readonly widthMeters: number;
  readonly lengthMeters: number;
  readonly heightMeters: number;
}

export function buildPalletGeometry(
  params: PalletGeometryParams,
): THREE.BufferGeometry {
  const w = params.widthMeters; // X
  const d = params.lengthMeters; // Z
  const h = params.heightMeters; // Y
  const topH = 0.035;
  const botH = 0.025;
  const legH = Math.max(0.02, h - topH - botH);
  const EPS = 0.002;

  const parts: THREE.BufferGeometry[] = [];

  const push = (
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
  ): void => {
    const clone = geo.clone();
    clone.translate(x, y, z);
    parts.push(clone);
  };

  // 1) top deck (แผ่นบน)
  const topDeckGeo = new THREE.BoxGeometry(w, topH, d);
  push(topDeckGeo, 0, h - topH / 2, 0);

  // 2) long runners (ท่อนล่างวิ่งตาม X) ที่ z = 0, ±cornerZ — เว้นช่อง fork pocket
  const longRunnerGeo = new THREE.BoxGeometry(w, botH, 0.235);
  const runnerY = botH / 2;
  const cornerZ = d / 2 - 0.235 / 2;

  // 3) legs (ขา) รองรับ deck — ระหว่าง runner กับ deck
  const legGeo = new THREE.BoxGeometry(0.145, legH + 2 * EPS, 0.235);
  const legY = botH + legH / 2;
  const cornerX = w / 2 - 0.145 / 2;

  // long runners ยาวตาม X ที่ z = 0, ±cornerZ
  for (const zc of [0, -cornerZ, cornerZ]) {
    push(longRunnerGeo, 0, runnerY, zc);
  }

  // legs 4 มุม + กลาง (ตามแนว Z ที่ z = 0, ±cornerZ และ X = 0, ±cornerX)
  for (const zc of [0, -cornerZ, cornerZ]) {
    for (const xc of [0, -cornerX, cornerX]) {
      push(legGeo, xc, legY, zc);
    }
  }

  const merged = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
  // คืน memory ของ template
  topDeckGeo.dispose();
  longRunnerGeo.dispose();
  legGeo.dispose();
  parts.forEach((g) => g.dispose());

  // วางให้ base (y=0) อยู่ที่พื้น → geometry นี้ base อยู่ที่ y=0 แล้ว (runner ที่ 0..botH)
  return merged;
}

/**
 * Pallet + cargo รวมเป็น geometry เดียว — pallet base (0.15) + กล่องสินค้าด้านบน
 * สูงรวม = heightMeters (cargo), ใช้กับ InstancedMesh
 */
export function buildPalletWithCargoGeometry(params: {
  readonly widthMeters: number;
  readonly lengthMeters: number;
  readonly totalHeightMeters: number;
}): THREE.BufferGeometry {
  const base = buildPalletGeometry({
    widthMeters: params.widthMeters,
    lengthMeters: params.lengthMeters,
    heightMeters: 0.15,
  });
  const cargo = buildCargoGeometry(params);
  const merged =
    mergeGeometries([base, cargo], false) ?? new THREE.BufferGeometry();
  base.dispose();
  cargo.dispose();
  return merged;
}

/**
 * กล่องสินค้า (cargo) อย่างเดียว — วางบน pallet base (เริ่มที่ y=0.15)
 * ใช้แยก mesh เพื่อให้ tint เป็นสีน้ำตาลได้ต่างจาก pallet (เขียว)
 */
export function buildCargoGeometry(params: {
  readonly widthMeters: number;
  readonly lengthMeters: number;
  readonly totalHeightMeters: number;
}): THREE.BufferGeometry {
  const cargoH = Math.max(0.05, params.totalHeightMeters - 0.15);
  const cargoW = params.widthMeters - 0.06;
  const cargoD = params.lengthMeters - 0.06;
  const cargoGeo = new THREE.BoxGeometry(cargoW, cargoH, cargoD);
  cargoGeo.translate(0, 0.15 + cargoH / 2, 0);
  return cargoGeo;
}
