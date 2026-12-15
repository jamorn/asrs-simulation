# ASRS Dual-Mast Stacker Crane Simulation

เว็บแอปจำลองการทำงานของ **ASRS Twin-Mast Stacker Crane** (เครนยกของเสาคู่ในคลังสินค้าอัตโนมัติ) แบบ 3D
รองรับการหยิบ–วางพาเลทได้ **2 พาเลทต่อรอบ** (dual-pallet) พร้อมการเคลื่อนที่แบบ trapezoidal profile,
state machine ของรอบการทำงาน และ HUD telemetry แบบเรียลไทม์

พัฒนาด้วย **Vite + TypeScript (strict) + Three.js**

---

## Features

- **Twin-Mast Crane 3D Model** — โครงเสาคู่ (twin circular masts), bogie วิ่งบนรางพื้น, carriage ยกขึ้นลง, ชุดงา 2 แฉก (slot 1 / slot 2)
- **Rack System** — ชั้นวาง 2 ฝั่ง (LEFT / RIGHT) × `levels` × `bays` × 2 slot/เบย์ พร้อม L-rail (รางรับพาเลท)
- **Dual-Pallet Transfer** — หยิบ–วาง 2 พาเลทพร้อมกันใน bay/level เดียวกัน (งาทั้งสองแฉกสอด–ยก–หด–วิ่ง–สอด–ลด)
- **Transfer State Machine** — `TRAVEL_TO_PICK → EXTEND_PICK → LIFT_PICK → RETRACT_PICK → TRAVEL_TO_PLACE → EXTEND_PLACE → LOWER_PLACE → RETRACT_PLACE → JOB_DONE`
- **Safety Interlock** — ห้าม travel ขณะงายังยื่นออก (กันชนเสา rack)
- **Telemetry HUD** — ตำแหน่ง travel Z / hoist Y, ระยะยื่นงาแต่ละแฉก, payload (kg / จำนวนพาเลท), CG balance, mast deflection, คิวงาน, occupancy
- **Viewer Controls**
  - ☀/🌙 สลับ **dark / light theme** (ปรับทั้ง HUD และ three.js environment/แสง/พื้น)
  - 🏗 **Show / Hide Rack Structure** — ซ่อนเฉพาะเสา/คาน (L-rail ยังแสดงอยู่) เพื่อดูกลไกงาได้ชัด
  - 🎯 **Camera Follow** — กล้องติดตามเครนแบบ close-up ขณะทำงาน
  - ⤢ **Fit Screen** — จัดกล้องให้เห็นทั้งฉาก
  - Sim Speed `1x / 2x / 5x / 10x`, Start / Pause / Reset

---

## Getting Started

ต้องมี **Node.js 18+** (แนะนำ 20+) และ npm

```bash
# 1. ติดตั้ง dependencies
npm install

# 2. เปิด dev server (http://localhost:5173)
npm run dev

# 3. build production (tsc --noEmit + vite build → dist/)
npm run build

# 4. preview production build
npm run preview
```

### URL options

| Query / param | ค่า | ผล |
|---|---|---|
| `?program=program_a` | ค่า default | dual-pallet: LEFT bay 1 ชั้นล่าง (L1) 2 slot ↔ RIGHT bay 10 ชั้นบนสุด (L5) 2 slot |
| `?program=program_b` | | single-pallet: LEFT bay 4 L3 S1 ↔ RIGHT bay 7 L2 S2 |
| `?mode=prod` / `?mode=production` | | โหมด production — ซ่อน panel แสดงเฉพาะปุ่มลอยมุมซ้ายบน |

---

## Scripts

| คำสั่ง | รายละเอียด |
|---|---|
| `npm run dev` | เปิด Vite dev server + hot reload |
| `npm run build` | typecheck (`tsc --noEmit`) แล้ว build ลง `dist/` |
| `npm run preview` | เสิร์ฟ production build |
| `npx tsx scripts/transfer-smoke.ts` | smoke test transfer แบบ single-pallet (ตรวจ pallet ไม่กระโดด/warp) |
| `npx tsx scripts/transfer-dual-smoke.ts` | smoke test transfer แบบ dual-pallet (program_a) |

> smoke tests รันใน Node ไม่ต้องเปิดเบราว์เซอร์ และ exit code ≠ 0 ถ้าพาเลทกระโดดเกิน 0.35 m ต่อ tick หรือ transfer ไม่ครบ

---

## Architecture

แยกชั้นชัดเจน: **config → core → domain → simulation → rendering/ui**

```text
src/
├── main.ts                         # Entry point: ประกอบ dependency graph, ผูก event, เริ่ม loop
├── config/
│   ├── AppMode.ts                  # development / production + theme (dark / light) จาก URL/env
│   ├── AxisKinematicsConfig.ts     # ความเร็ว/ความเร่ง/ลิมิตของแกน travel, hoist, fork + trapezoidal profile
│   ├── CraneSpecConfig.ts          # สเปกเครน: ขนาดเสาคู่, ระยะยื่นงา, payload, สี
│   └── WarehouseLayoutConfig.ts    # ผังคลัง: levels, bays, palletsPerBay, aisle, I/O stations
├── core/
│   ├── events/EventBus.ts          # Typed pub/sub (AsrsEventMap)
│   ├── interfaces/                 # IUpdatable, IRenderable, IMotionAxis
│   ├── math/                       # Vector3D, TrapezoidalProfile
│   └── state/StateMachine.ts       # Generic FSM (state + event → next state)
├── domain/
│   ├── crane/
│   │   ├── StackerCrane.ts         # Aggregate root: bogie + carriage + forks + mast
│   │   ├── BogieUnit.ts            # แกน travel (Z) บนราง
│   │   ├── HoistCarriage.ts        # แกน hoist (Y) + ยึด/ปล่อยพาเลทต่อ slot
│   │   ├── DualForkAssembly.ts     # งา 2 แฉก (slot 1 / 2) + signed extension
│   │   └── TwinMastFrame.ts        # โครงเสาคู่ + คำนวณ deflection
│   ├── warehouse/
│   │   ├── WarehouseGrid.ts        # คลัง: slots ทั้งหมด + แปลง StorageLocation → world coords
│   │   ├── StorageLocation.ts      # side / bay / level / slotIndex + addressCode
│   │   ├── RackSlot.ts             # 1 ช่องเก็บ (ว่าง / มีพาเลท)
│   │   └── PalletUnit.ts           # พาเลท (id, sku, weightKg, dimensions)
│   └── tasks/
│       ├── HandlingTask.ts         # งาน 1 พาเลท (pick → place) + status
│       └── DualCyclePlan.ts        # แผนงาน 1 รอบ (store + retrieve)
├── simulation/
│   ├── AsrsSimulationEngine.ts     # fixed/variable dt loop, time scale, start/pause/reset, metrics
│   ├── CraneCycleController.ts     # state machine ของการทำงาน (transfer + legacy dual-cycle)
│   └── TaskQueueScheduler.ts       # คิวงาน + telemetry (pending store/retrieve)
├── rendering/
│   ├── AsrsSceneRenderer.ts        # Three.js scene/camera/lights/env, sync เครน & พาเลทลง InstancedMesh
│   └── builders/
│       ├── AsrsAisleUnitBuilder.ts # ประกอบ aisle (rack ซ้าย + ขวา)
│       ├── RackBankBuilder.ts      # ชั้นวาง 1 ฝั่ง (structure + L-rail แยกกลุ่ม ซ่อนได้)
│       ├── CenterCraneTrackBuilder.ts # รางกลางทางเดินเครน
│       └── PalletBuilder.ts        # geometry ของพาเลท + กล่องสินค้า
└── ui/
    └── TelemetryHudOverlay.ts      # HUD panel + ปุ่มควบคุม + ปุ่ม tool มุมมอง/theme
```

### หลักการออกแบบ

- **Domain ไม่ผูกกับ rendering** — `simulation/` และ `rendering/` แค่ consume domain objects ทำให้ smoke test รันได้ใน Node
- **ส่ง motion ผ่าน axis profile** — ทุกแกน (`bogie`, `carriage`, `forks`) ใช้ `TrapezoidalProfile` → เคลื่อนที่ไม่กระตุก
- **State machine เดียว drives flow** — `CraneCycleController` กำหนดลำดับ state เอง (switch-case) และ `StateMachine` แค่ reflect state
- **InstancedMesh** — พาเลท + กล่องสินค้าทั้งหมด = 2 draw calls (pallet, cargo)

---

## Coordinate System

| แกน | ความหมาย |
|---|---|
| **X** | ความลึกเข้า rack (LEFT = −X, RIGHT = +X) — งายื่นออกไป |
| **Y** | ความสูง (0 = พื้น) — hoist |
| **Z** | ทางเดินของเครน (bay) — travel |

`StorageLocation.addressCode` = `{S}-B{bay}-L{level}-S{slot}` เช่น `L-B01-L01-S2`, `R-B10-L05-S1`
(`level` นับเริ่มที่ 1 จากชั้นล่าง)

---

## Notes

- พาเลทที่วางแล้ว **ไม่ถูกลบ** — อยู่ที่ปลายทางจนกว่า transfer รอบถัดไปจะมารับ (back-and-forth loop)
- `Camera Follow` ใช้ lerp ease (`followOffset ≈ (5.6, 3.4, 7.2)` m) และปิด OrbitControls ระหว่างติดตาม
- `ref-code/` เก็บ HTML prototype ต้นทางของงานออกแบบ (ไม่ถูก import ในโค้ด production)
- Smoke test scripts อยู่ใน `scripts/` ใช้ `tsx` รัน (ไม่ต้องเป็น dependency ของแอป)

---

## License

ยังไม่กำหนด — โปรดระบุ license ก่อนเผยแพร่สาธารณะ
