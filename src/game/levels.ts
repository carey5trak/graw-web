import { MissionDef } from './types';

export const MISSIONS: MissionDef[] = [
  // =========================================================================
  // MISSION 01: CONTACT — Downtown Mexico City (Day)
  // =========================================================================
  {
    id: 'op01_contact',
    code: 'OP-01',
    title: 'CONTACT',
    location: 'Paseo de la Reforma — Downtown Mexico City',
    timeOfDay: 'day',
    description:
      'Aguila 7 rebels have ambushed the diplomatic convoy along Paseo de la Reforma. Push north through downtown barricades, neutralize two Rebel Mortar teams pinning down friendly units, and clear the extraction plaza.',
    tacticalTip:
      'Use [F] to bound Ghosts Allen, Brown & Kirkland from cover to cover. Deploy UAV [V] to tag rebels behind walls before pushing.',
    bounds: { minX: -58, maxX: 58, minZ: -64, maxZ: 64 },
    playerSpawn: [0, 0, 52],
    playerYaw: 0,
    ambientHex: 0xffe0b8,
    skyTopHex: 0x5c89b8,
    skyBottomHex: 0xe3b982,
    fogHex: 0xd9b382,
    fogNear: 38,
    fogFar: 135,
    sunHex: 0xfff0d4,
    sunIntensity: 2.3,
    sunDir: [45, 70, 35],
    roads: [
      { x: 0, z: 0, w: 22, d: 128 },
      { x: 0, z: -2, w: 116, d: 18 },
      { x: 0, z: -38, w: 116, d: 16 },
    ],
    buildings: [
      // West boulevard blocks
      { x: -34, z: 42, w: 26, d: 24, h: 16, style: 'ochre', hasArches: true, hasRoofParapet: true },
      { x: -35, z: 16, w: 24, d: 16, h: 12, style: 'terracotta', hasBalcony: true, hasAwning: true },
      { x: -34, z: -20, w: 24, d: 16, h: 18, style: 'colonial', hasArches: true, hasRoofParapet: true },
      { x: -38, z: -52, w: 28, d: 18, h: 15, style: 'concrete', hasRoofParapet: true },
      // East boulevard blocks
      { x: 34, z: 42, w: 26, d: 24, h: 14, style: 'colonial', hasBalcony: true, hasRoofParapet: true },
      { x: 36, z: 16, w: 26, d: 16, h: 19, style: 'concrete', hasAwning: true },
      { x: 35, z: -20, w: 24, d: 16, h: 14, style: 'ochre', hasArches: true, hasBalcony: true },
      { x: 38, z: -52, w: 28, d: 18, h: 16, style: 'terracotta', hasRoofParapet: true },
      // Central traffic island / kiosk & flanking ruins
      { x: -17, z: 26, w: 6, d: 10, h: 4.5, style: 'terracotta', hasAwning: true },
      { x: 17, z: -14, w: 6, d: 10, h: 4.5, style: 'ochre', hasAwning: true },
      // North perimeter backdrop
      { x: 0, z: -60, w: 40, d: 7, h: 14, style: 'colonial', hasArches: true },
    ],
    props: [
      // Starting cover
      { kind: 'barrier', x: -5, z: 44, rotY: 0.1 },
      { kind: 'barrier', x: 6, z: 42, rotY: -0.15 },
      { kind: 'car', x: -8, z: 33, rotY: 0.25 },
      { kind: 'sandbag', x: 7, z: 30, rotY: 0.1 },
      { kind: 'car', x: 9, z: 18, rotY: -0.4 },
      { kind: 'sandbag', x: -4, z: 16, rotY: 0 },
      { kind: 'crate', x: -13, z: 14 },
      { kind: 'barrel', x: -6, z: 12 },
      // Central Plaza Fountain & Ambush Cover
      { kind: 'fountain', x: 0, z: -2 },
      { kind: 'sandbag', x: -12, z: -2, rotY: Math.PI / 2 },
      { kind: 'sandbag', x: 12, z: -2, rotY: Math.PI / 2 },
      { kind: 'barrier', x: -18, z: 4, rotY: 0.3 },
      { kind: 'barrier', x: 18, z: -8, rotY: -0.25 },
      { kind: 'barrel', x: 14, z: -4 },
      { kind: 'barrel', x: -16, z: -7 },
      { kind: 'truck', x: -24, z: -2, rotY: Math.PI / 2 + 0.15 },
      { kind: 'car', x: 25, z: -3, rotY: Math.PI / 2 - 0.2 },
      // Mortar Position 1 (West Alley)
      { kind: 'sandbag', x: -16, z: -24, rotY: 0.2 },
      { kind: 'mortar', id: 'mortar_west', objectiveId: 'obj_mortars', x: -18, z: -28 },
      { kind: 'barrel', x: -15, z: -29 },
      { kind: 'crate', x: -21, z: -26 },
      // Mortar Position 2 (East Plaza)
      { kind: 'sandbag', x: 17, z: -28, rotY: -0.2 },
      { kind: 'mortar', id: 'mortar_east', objectiveId: 'obj_mortars', x: 20, z: -32 },
      { kind: 'barrel', x: 22, z: -30 },
      { kind: 'crate', x: 16, z: -33 },
      // North Extraction Courtyard
      { kind: 'barrier', x: -8, z: -36, rotY: 0.1 },
      { kind: 'barrier', x: 8, z: -36, rotY: -0.1 },
      { kind: 'truck', x: -12, z: -46, rotY: 0.3 },
      { kind: 'barrel', x: 5, z: -43 },
      { kind: 'helipad', x: 0, z: -48 },
      // Trees & Streetlamps
      { kind: 'tree', x: -14, z: 38 },
      { kind: 'tree', x: 14, z: 38 },
      { kind: 'tree', x: -14, z: -12 },
      { kind: 'tree', x: 14, z: 8 },
      { kind: 'lamp', x: -12, z: 22 },
      { kind: 'lamp', x: 12, z: 22 },
      { kind: 'lamp', x: -12, z: -18 },
      { kind: 'lamp', x: 12, z: -18 },
    ],
    enemies: [
      // First contact squad
      { id: 'e1_1', role: 'guerrillo', position: [-6, 0, 14], patrolPoints: [[-6, 0, 14], [4, 0, 16]] },
      { id: 'e1_2', role: 'guerrillo', position: [8, 0, 15] },
      { id: 'e1_3', role: 'guerrillo', position: [0, 0, 6] },
      // Central plaza defenders
      { id: 'e1_4', role: 'guerrillo', position: [-13, 0, -2] },
      { id: 'e1_5', role: 'elite', position: [13, 0, -4] },
      { id: 'e1_6', role: 'guerrillo', position: [22, 0, -1], patrolPoints: [[22, 0, -1], [10, 0, -8]] },
      { id: 'e1_7', role: 'sniper', position: [-24, 0, -6] },
      // West mortar crew
      { id: 'e1_8', role: 'guerrillo', position: [-17, 0, -25] },
      { id: 'e1_9', role: 'elite', position: [-22, 0, -30] },
      // East mortar crew
      { id: 'e1_10', role: 'guerrillo', position: [18, 0, -29] },
      { id: 'e1_11', role: 'elite', position: [23, 0, -34] },
      // North LZ Command Squad
      { id: 'e1_12', role: 'heavy', position: [0, 0, -40] },
      { id: 'e1_13', role: 'elite', position: [-9, 0, -44] },
      { id: 'e1_14', role: 'elite', position: [9, 0, -45] },
    ],
    objectives: [
      {
        id: 'obj_mortars',
        title: 'DESTROY REBEL MORTAR POSITIONS (2)',
        kind: 'destroy',
        position: [0, 1.5, -30],
        targetPropIds: ['mortar_west', 'mortar_east'],
      },
      {
        id: 'obj_lz',
        title: 'SECURE NORTH PLAZA EXTRACTION LZ',
        kind: 'extract',
        position: [0, 0.5, -48],
        radius: 10,
        requiresAllPrevious: true,
      },
    ],
  },

  // =========================================================================
  // MISSION 02: ZÓCALO SIEGE — Historical District (Golden Hour)
  // =========================================================================
  {
    id: 'op02_zocalo',
    code: 'OP-02',
    title: 'ZÓCALO SIEGE',
    location: 'Plaza de la Constitución — Historical Core',
    timeOfDay: 'golden',
    description:
      'Rebel armored technicals have fortified the grand colonial square outside the Embassy. Use the Barrett .50 cal, Frag Grenades, or Artillery Support to neutralize both Gun Technicals, then clear the Embassy courtyard.',
    tacticalTip:
      'Armored Gun Technicals resist small arms — hit them with the Barrett M99 [3], Frags [G], or call Artillery [X]!',
    bounds: { minX: -62, maxX: 62, minZ: -62, maxZ: 62 },
    playerSpawn: [0, 0, 52],
    playerYaw: 0,
    ambientHex: 0xffc68c,
    skyTopHex: 0x455a84,
    skyBottomHex: 0xe89352,
    fogHex: 0xcf8c5a,
    fogNear: 35,
    fogFar: 140,
    sunHex: 0xffb366,
    sunIntensity: 2.5,
    sunDir: [-60, 34, 25],
    roads: [
      { x: 0, z: 0, w: 68, d: 68 },
      { x: 0, z: 45, w: 20, d: 34 },
      { x: 0, z: -45, w: 24, d: 34 },
    ],
    buildings: [
      // South approach colonnade
      { x: -24, z: 46, w: 22, d: 24, h: 14, style: 'colonial', hasArches: true, hasRoofParapet: true },
      { x: 24, z: 46, w: 22, d: 24, h: 14, style: 'colonial', hasArches: true, hasRoofParapet: true },
      // West & East grand plaza palaces
      { x: -46, z: 0, w: 22, d: 62, h: 18, style: 'colonial', hasArches: true, hasBalcony: true, hasRoofParapet: true },
      { x: 46, z: 0, w: 22, d: 62, h: 18, style: 'terracotta', hasArches: true, hasBalcony: true, hasRoofParapet: true },
      // Embassy Palace North
      { x: -28, z: -48, w: 26, d: 22, h: 20, style: 'colonial', hasArches: true, hasRoofParapet: true },
      { x: 28, z: -48, w: 26, d: 22, h: 20, style: 'colonial', hasArches: true, hasRoofParapet: true },
      { x: 0, z: -58, w: 32, d: 8, h: 18, style: 'colonial', hasArches: true },
      // Plaza inner pavilions / statues
      { x: -18, z: 16, w: 7, d: 7, h: 5, style: 'ochre', hasRoofParapet: true },
      { x: 18, z: 16, w: 7, d: 7, h: 5, style: 'ochre', hasRoofParapet: true },
      { x: -18, z: -18, w: 7, d: 7, h: 5, style: 'ochre', hasRoofParapet: true },
      { x: 18, z: -18, w: 7, d: 7, h: 5, style: 'ochre', hasRoofParapet: true },
    ],
    props: [
      // Approach cover
      { kind: 'barrier', x: -5, z: 42, rotY: 0.1 },
      { kind: 'barrier', x: 5, z: 40, rotY: -0.1 },
      { kind: 'car', x: -7, z: 28, rotY: 0.4 },
      { kind: 'sandbag', x: 6, z: 26, rotY: -0.15 },
      // Monument Centerpiece
      { kind: 'fountain', x: 0, z: 0 },
      { kind: 'sandbag', x: -10, z: 8, rotY: 0.4 },
      { kind: 'sandbag', x: 10, z: 8, rotY: -0.4 },
      { kind: 'sandbag', x: -10, z: -8, rotY: -0.4 },
      { kind: 'sandbag', x: 10, z: -8, rotY: 0.4 },
      // Armored Gun Technicals (Objectives!)
      { kind: 'technical', id: 'tech_west', objectiveId: 'obj_technicals', x: -22, z: -2, rotY: 0.4 },
      { kind: 'technical', id: 'tech_east', objectiveId: 'obj_technicals', x: 22, z: -6, rotY: -0.5 },
      { kind: 'barrel', x: -18, z: -1 },
      { kind: 'barrel', x: 19, z: -9 },
      { kind: 'crate', x: -28, z: 8 },
      { kind: 'crate', x: 28, z: 6 },
      { kind: 'truck', x: 0, z: -24, rotY: Math.PI / 2 },
      { kind: 'barrel', x: 4, z: -25 },
      // Embassy Courtyard
      { kind: 'sandbag', x: -7, z: -38, rotY: 0.2 },
      { kind: 'sandbag', x: 7, z: -38, rotY: -0.2 },
      { kind: 'helipad', x: 0, z: -46 },
      { kind: 'tree', x: -30, z: 22 },
      { kind: 'tree', x: 30, z: 22 },
      { kind: 'tree', x: -30, z: -22 },
      { kind: 'tree', x: 30, z: -22 },
      { kind: 'lamp', x: -14, z: 32 },
      { kind: 'lamp', x: 14, z: 32 },
    ],
    enemies: [
      { id: 'e2_1', role: 'guerrillo', position: [-9, 0, 12] },
      { id: 'e2_2', role: 'guerrillo', position: [9, 0, 12] },
      { id: 'e2_3', role: 'sniper', position: [-28, 0, 18] },
      { id: 'e2_4', role: 'sniper', position: [28, 0, 18] },
      { id: 'e2_5', role: 'elite', position: [-14, 0, -4] },
      { id: 'e2_6', role: 'elite', position: [14, 0, -4] },
      { id: 'e2_7', role: 'guerrillo', position: [-28, 0, -10], patrolPoints: [[-28, 0, -10], [-24, 0, 6]] },
      { id: 'e2_8', role: 'guerrillo', position: [28, 0, -10], patrolPoints: [[28, 0, -10], [24, 0, 6]] },
      { id: 'e2_9', role: 'heavy', position: [-3, 0, -22] },
      { id: 'e2_10', role: 'elite', position: [6, 0, -28] },
      { id: 'e2_11', role: 'elite', position: [-8, 0, -40] },
      { id: 'e2_12', role: 'elite', position: [8, 0, -40] },
      { id: 'e2_13', role: 'heavy', position: [0, 0, -47] },
      { id: 'e2_14', role: 'sniper', position: [0, 0, -52] },
    ],
    objectives: [
      {
        id: 'obj_technicals',
        title: 'DESTROY ARMORED GUN TECHNICALS (2)',
        kind: 'destroy',
        position: [0, 2, -4],
        targetPropIds: ['tech_west', 'tech_east'],
      },
      {
        id: 'obj_embassy',
        title: 'CLEAR & SECURE EMBASSY COURTYARD',
        kind: 'extract',
        position: [0, 0.5, -46],
        radius: 11,
        requiresAllPrevious: true,
      },
    ],
  },

  // =========================================================================
  // MISSION 03: SHANTY RAID — Hillside Barrios (Morning Mist)
  // =========================================================================
  {
    id: 'op03_shanty',
    code: 'OP-03',
    title: 'SHANTY RAID',
    location: 'Santa Fe Hillside Barrios — Dawn',
    timeOfDay: 'morning',
    description:
      'Intel has pinpointed three Aguila 7 munitions caches and a rebel Comms Relay hidden inside the dense shanty town. Sweep through tight alleys, watch your flanks, and demolish every target.',
    tacticalTip:
      'Close-quarters alleys favor the suppressed MP5SD [2] and leaning around corners [Q/E]. Keep Ghosts covering your rear.',
    bounds: { minX: -54, maxX: 54, minZ: -58, maxZ: 58 },
    playerSpawn: [0, 0, 48],
    playerYaw: 0,
    ambientHex: 0xc9d7e0,
    skyTopHex: 0x6f8fa8,
    skyBottomHex: 0xc8c2b4,
    fogHex: 0xb5b3a8,
    fogNear: 24,
    fogFar: 105,
    sunHex: 0xffe8c6,
    sunIntensity: 1.9,
    sunDir: [55, 42, -20],
    roads: [
      { x: 0, z: 0, w: 12, d: 112 },
      { x: 0, z: 14, w: 96, d: 10 },
      { x: 0, z: -18, w: 96, d: 10 },
    ],
    buildings: [
      // Dense shanty maze blocks with narrow flanking passages
      { x: -22, z: 34, w: 18, d: 16, h: 6, style: 'shanty', hasAwning: true },
      { x: 22, z: 34, w: 18, d: 16, h: 7, style: 'shanty', hasAwning: true },
      { x: -38, z: 14, w: 14, d: 16, h: 8, style: 'terracotta' },
      { x: 38, z: 14, w: 14, d: 16, h: 7, style: 'ochre' },
      { x: -16, z: 0, w: 12, d: 12, h: 5.5, style: 'shanty', hasAwning: true },
      { x: 16, z: 0, w: 12, d: 12, h: 6.5, style: 'shanty' },
      { x: -36, z: -6, w: 12, d: 14, h: 7, style: 'shanty' },
      { x: 36, z: -6, w: 12, d: 14, h: 6, style: 'shanty' },
      { x: -22, z: -34, w: 16, d: 14, h: 8, style: 'terracotta', hasRoofParapet: true },
      { x: 22, z: -34, w: 16, d: 14, h: 8, style: 'ochre', hasRoofParapet: true },
      { x: 0, z: -50, w: 28, d: 8, h: 9, style: 'concrete' },
    ],
    props: [
      { kind: 'crate', x: -5, z: 38 },
      { kind: 'sandbag', x: 5, z: 36, rotY: -0.2 },
      { kind: 'car', x: -8, z: 22, rotY: 0.3 },
      { kind: 'barrel', x: 4, z: 20 },
      // Cache 1 (West Courtyard)
      { kind: 'cache', id: 'cache_west', objectiveId: 'obj_caches', x: -28, z: 14 },
      { kind: 'barrel', x: -26, z: 12 },
      { kind: 'sandbag', x: -24, z: 18, rotY: 0.2 },
      // Cache 2 (East Alley)
      { kind: 'cache', id: 'cache_east', objectiveId: 'obj_caches', x: 28, z: 12 },
      { kind: 'barrel', x: 26, z: 14 },
      { kind: 'crate', x: 24, z: 8 },
      // Center market barricade
      { kind: 'barrier', x: -4, z: -4, rotY: 0.1 },
      { kind: 'barrier', x: 4, z: -8, rotY: -0.15 },
      { kind: 'truck', x: 0, z: -18, rotY: Math.PI / 2 },
      // Cache 3 (North-West Yard)
      { kind: 'cache', id: 'cache_north', objectiveId: 'obj_caches', x: -26, z: -20 },
      { kind: 'barrel', x: -24, z: -22 },
      // Comms Relay (North Hilltop)
      { kind: 'radar', id: 'shanty_radar', objectiveId: 'obj_radar', x: 0, z: -38 },
      { kind: 'sandbag', x: -6, z: -32, rotY: 0.2 },
      { kind: 'sandbag', x: 6, z: -32, rotY: -0.2 },
      { kind: 'barrel', x: 4, z: -38 },
      { kind: 'tree', x: -12, z: 26 },
      { kind: 'tree', x: 12, z: -26 },
    ],
    enemies: [
      { id: 'e3_1', role: 'guerrillo', position: [-5, 0, 20] },
      { id: 'e3_2', role: 'guerrillo', position: [7, 0, 18] },
      { id: 'e3_3', role: 'guerrillo', position: [-25, 0, 18] },
      { id: 'e3_4', role: 'elite', position: [-29, 0, 9] },
      { id: 'e3_5', role: 'guerrillo', position: [25, 0, 16] },
      { id: 'e3_6', role: 'elite', position: [29, 0, 8] },
      { id: 'e3_7', role: 'guerrillo', position: [-4, 0, -6], patrolPoints: [[-4, 0, -6], [6, 0, -2]] },
      { id: 'e3_8', role: 'elite', position: [5, 0, -12] },
      { id: 'e3_9', role: 'guerrillo', position: [-24, 0, -16] },
      { id: 'e3_10', role: 'elite', position: [-29, 0, -23] },
      { id: 'e3_11', role: 'sniper', position: [28, 0, -20] },
      { id: 'e3_12', role: 'heavy', position: [0, 0, -30] },
      { id: 'e3_13', role: 'elite', position: [-8, 0, -38] },
      { id: 'e3_14', role: 'elite', position: [8, 0, -38] },
    ],
    objectives: [
      {
        id: 'obj_caches',
        title: 'DESTROY REBEL WEAPONS CACHES (3)',
        kind: 'destroy',
        position: [0, 1.5, 10],
        targetPropIds: ['cache_west', 'cache_east', 'cache_north'],
      },
      {
        id: 'obj_radar',
        title: 'DESTROY HILLTOP COMMS RELAY',
        kind: 'destroy',
        position: [0, 2.5, -38],
        targetPropIds: ['shanty_radar'],
        requiresAllPrevious: true,
      },
    ],
  },

  // =========================================================================
  // MISSION 04: NIGHTFALL REFINERY — Industrial Complex (Night / NVG)
  // =========================================================================
  {
    id: 'op04_nightfall',
    code: 'OP-04',
    title: 'NIGHTFALL REFINERY',
    location: 'Pemex Industrial Sector — 02:15 HRS',
    timeOfDay: 'night',
    description:
      'Under cover of darkness, infiltrate the rebel-held refinery. Activate AN/PVS-14 Night Vision [N], destroy two Power Generators and the AA Defense Radar, neutralize the armored patrol, and extract at the North Helipad.',
    tacticalTip:
      'Press [N] to activate Night Vision Goggles! Shoot red fuel barrels to trigger chain explosions across the refinery.',
    bounds: { minX: -60, maxX: 60, minZ: -64, maxZ: 64 },
    playerSpawn: [0, 0, 54],
    playerYaw: 0,
    ambientHex: 0x2b3e5c,
    skyTopHex: 0x050a14,
    skyBottomHex: 0x101d30,
    fogHex: 0x0b1524,
    fogNear: 22,
    fogFar: 115,
    sunHex: 0x6f96cf,
    sunIntensity: 0.75,
    sunDir: [-30, 55, -25],
    roads: [
      { x: 0, z: 0, w: 18, d: 126 },
      { x: 0, z: 8, w: 112, d: 14 },
      { x: 0, z: -26, w: 112, d: 14 },
    ],
    buildings: [
      { x: -34, z: 36, w: 24, d: 22, h: 12, style: 'industrial' },
      { x: 34, z: 36, w: 24, d: 22, h: 12, style: 'industrial' },
      { x: -36, z: -10, w: 24, d: 18, h: 14, style: 'industrial' },
      { x: 36, z: -10, w: 24, d: 18, h: 14, style: 'industrial' },
      { x: -34, z: -48, w: 24, d: 20, h: 13, style: 'industrial' },
      { x: 34, z: -48, w: 24, d: 20, h: 13, style: 'industrial' },
    ],
    props: [
      // Storage Silos
      { kind: 'tank_silo', x: -18, z: 22 },
      { kind: 'tank_silo', x: 18, z: 22 },
      { kind: 'tank_silo', x: -20, z: -22 },
      { kind: 'tank_silo', x: 20, z: -22 },
      // Entry cover
      { kind: 'barrier', x: -5, z: 44, rotY: 0 },
      { kind: 'barrier', x: 5, z: 44, rotY: 0 },
      { kind: 'crate', x: -8, z: 32 },
      { kind: 'crate', x: 8, z: 30 },
      { kind: 'barrel', x: -4, z: 26 },
      // Power Generators (Objective 1)
      { kind: 'generator', id: 'gen_west', objectiveId: 'obj_generators', x: -22, z: 6 },
      { kind: 'barrel', x: -19, z: 7 },
      { kind: 'sandbag', x: -16, z: 11, rotY: 0.3 },
      { kind: 'generator', id: 'gen_east', objectiveId: 'obj_generators', x: 22, z: 6 },
      { kind: 'barrel', x: 19, z: 7 },
      { kind: 'sandbag', x: 16, z: 11, rotY: -0.3 },
      // Center Armored Technical + Refinery Barrels
      { kind: 'technical', id: 'tech_refinery', x: 0, z: -8, rotY: 0.1 },
      { kind: 'barrel', x: -5, z: -8 },
      { kind: 'barrel', x: 5, z: -8 },
      { kind: 'truck', x: -14, z: -10, rotY: 0.2 },
      { kind: 'truck', x: 14, z: -12, rotY: -0.2 },
      // AA Radar (Objective 2)
      { kind: 'radar', id: 'aa_radar', objectiveId: 'obj_aa_radar', x: 0, z: -30 },
      { kind: 'sandbag', x: -8, z: -24, rotY: 0.2 },
      { kind: 'sandbag', x: 8, z: -24, rotY: -0.2 },
      { kind: 'barrel', x: 4, z: -31 },
      // Extraction Helipad
      { kind: 'helipad', x: 0, z: -50 },
      { kind: 'lamp', x: -11, z: 36 },
      { kind: 'lamp', x: 11, z: 36 },
      { kind: 'lamp', x: -11, z: 0 },
      { kind: 'lamp', x: 11, z: 0 },
      { kind: 'lamp', x: -11, z: -36 },
      { kind: 'lamp', x: 11, z: -36 },
    ],
    enemies: [
      { id: 'e4_1', role: 'guerrillo', position: [-6, 0, 26] },
      { id: 'e4_2', role: 'guerrillo', position: [6, 0, 24] },
      { id: 'e4_3', role: 'elite', position: [-20, 0, 12] },
      { id: 'e4_4', role: 'elite', position: [-26, 0, 2] },
      { id: 'e4_5', role: 'elite', position: [20, 0, 12] },
      { id: 'e4_6', role: 'elite', position: [26, 0, 2] },
      { id: 'e4_7', role: 'heavy', position: [-6, 0, -6] },
      { id: 'e4_8', role: 'elite', position: [7, 0, -6] },
      { id: 'e4_9', role: 'sniper', position: [-14, 0, -24] },
      { id: 'e4_10', role: 'sniper', position: [14, 0, -24] },
      { id: 'e4_11', role: 'heavy', position: [0, 0, -35] },
      { id: 'e4_12', role: 'elite', position: [-10, 0, -44] },
      { id: 'e4_13', role: 'elite', position: [10, 0, -44] },
      { id: 'e4_14', role: 'elite', position: [0, 0, -52] },
    ],
    objectives: [
      {
        id: 'obj_generators',
        title: 'DESTROY REFINERY POWER GENERATORS (2)',
        kind: 'destroy',
        position: [0, 2, 6],
        targetPropIds: ['gen_west', 'gen_east'],
      },
      {
        id: 'obj_aa_radar',
        title: 'DESTROY AA DEFENSE RADAR',
        kind: 'destroy',
        position: [0, 2.5, -30],
        targetPropIds: ['aa_radar'],
        requiresAllPrevious: true,
      },
      {
        id: 'obj_extract_night',
        title: 'EXTRACT AT NORTH HELIPAD',
        kind: 'extract',
        position: [0, 0.5, -50],
        radius: 10,
        requiresAllPrevious: true,
      },
    ],
  },
];
