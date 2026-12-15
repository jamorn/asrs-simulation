Create or update the Three.js OOP class `DoubleMastASRSCrane` for a heavy-duty 2-ton twin-pallet AS/RS stacker crane, strictly matching our `RackBank` coordinate system (`Z` = aisle travel, `X` = fork extension into racks, `Y` = vertical elevation):

1. **Overall Dimensions & "Inside-Out" Clearance (Z-axis):**
   - Match `RackBank` parameters: `palletWidth = 1.25`, `sideClearance = 0.14`, `bayWidth = 3.12`, `spanZ = 2.96`, `aisleWidth = 2.60`, `levelHeight = 2.55`, `levels = 5`.
   - Follow this exact inner Z-axis layout from left to right:
     `[Left Circular Mast] -> [Vertical Guide Rail & Hoist Chain] -> [Pallet 1] -> [Center Gap] -> [Pallet 2] -> [Hoist Chain & Vertical Guide Rail] -> [Right Circular Mast]`
   - Set `palletCenterOffsetZ = 0.74` (pallets centered at `z = -0.74m` and `z = +0.74m`).
   - Set `carriageLengthZ = 3.14` and `mastInnerSpanZ = 3.55` so the twin masts visibly straddle wider than the `3.12m` rack bay width.

2. **Twin Large Circular Masts, Vertical Rails & Exposed Chains (Yellow Steel):**
   - Build two heavy-duty large cylindrical yellow columns (`radius ~ 0.18m`) positioned at `z = -(mastInnerSpanZ/2 + radius)` and `z = +(mastInnerSpanZ/2 + radius)`.
   - Attach vertical guide rails along the inner faces of both circular masts so the carriage rollers ride smoothly up and down.
   - Add exposed heavy-duty hoist chains and top/bottom sprockets mounted on the inner side of each mast (between the mast column and the orange carriage), visually connecting the top tie beam to the lifting carriage.

3. **Top Monorail Guide System & Lower Bogie (Anti-Tipping):**
   - **Lower Bogie:** A low-profile yellow steel chassis (`height <= 0.18m`) riding on the floor travel rail along the Z-axis, keeping low clearance so the carriage can reach Level 0.
   - **Top Tie Beam & End Buffers:** Connect the tops of both circular masts with a heavy yellow box beam (`Top Tie Beam`) fitted with rubber/hydraulic end buffers at both Z-ends.
   - **Overhead Monorail Guide Rail & Horizontal Rollers:** Place a continuous overhead I-beam guide rail running along the Z-axis directly above the crane centerline (`x = 0`), supported by cross-beams tied to the top of the left and right racks. Mount two sets of horizontal polyurethane bearing rollers on top of the `Top Tie Beam` that clamp onto both sides of the overhead I-beam web (monorail style) to prevent tipping.

4. **Orange Twin-Pallet Carriage, 4 Telescopic Forks & Bottom Level Alignment:**
   - **1-Hand-Width Rack Clearance:** Set the orange carriage depth along the X-axis to `aisleWidth - 0.24` (`2.36m`), leaving a `0.12m` safety gap from both left and right racks.
   - **4-Fork Assembly:** Mount 2 independent pairs of dark steel telescopic forks (4 fork blades total) centered at `z = -0.74m` and `z = +0.74m` that extend left (`-X`) and right (`+X`).
   - **Lowest Elevation Entry:** Set the minimum carriage travel limit so the top surface of the 4 forks sits at `Y = 0.55m` (just under the pallet underside at `Y = 0.562m` on Level 0's L-rails) for clean entry without colliding with the floor rail or bottom rack beam (`Y = 0.45m`).

Provide clean, modular ES6/TypeScript code with methods `setElevation(levelIndex)` and `extendForks(direction, ratio)` so I can integrate it directly with `RackBank` and `CenterCraneTrack`.
