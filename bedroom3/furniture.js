import * as THREE from "three";

export const CATALOG_PRESETS = {
  chair: {
    name: "Cadeira de Escritório",
    kind: "chair",
    w: 0.60,
    d: 0.60,
    h: 0.95,
    color: "#2b303b",
  },
  nightstand: {
    name: "Criado-Mudo",
    kind: "cabinet",
    w: 0.45,
    d: 0.40,
    h: 0.55,
    color: "#d4b48c",
  },
  shelf: {
    name: "Estante",
    kind: "shelf",
    w: 0.80,
    d: 0.32,
    h: 1.80,
    color: "#e5e7eb",
  },
  rug: {
    name: "Tapete",
    kind: "rug",
    w: 2.00,
    d: 1.50,
    h: 0.02,
    color: "#64748b",
  },
  puff: {
    name: "Puff / Poltrona",
    kind: "puff",
    w: 0.75,
    d: 0.75,
    h: 0.70,
    color: "#475569",
  },
  rack: {
    name: "Rack / Cômoda",
    kind: "cabinet",
    w: 1.20,
    d: 0.45,
    h: 0.80,
    color: "#cbd5e1",
  },
};

export function getOriginalLayoutItems(roomMetrics) {
  const m = roomMetrics;
  // Note: local front of every item faces -Z.
  // rotDeg: 0 => faces -Z (into room from bottom wall)
  // rotDeg: 180 => faces +Z (into room from top wall)
  // rotDeg: 90 => faces -X (into room from right wall)
  // rotDeg: 270 => faces +X (into room from left wall)
  return [
    {
      id: "cama",
      name: "Cama",
      kind: "bed",
      w: 1.45,
      d: 2.00,
      h: 0.60,
      x: 0.35 + 1.45 / 2,
      z: m.rightWall - 1.00,
      y: 0,
      rotDeg: 0,
      color: "#4b6b8a",
      locked: false,
    },
    {
      id: "ropeiro_normal",
      name: "Ropeiro Normal",
      kind: "wardrobe",
      w: 2.14,
      d: 0.55,
      h: 2.30,
      x: m.totalWidth - 0.96 - 2.14 / 2,
      z: m.rightWall - 0.55 / 2,
      y: 0,
      rotDeg: 0,
      color: "#b98e63",
      locked: false,
    },
    {
      id: "ropeiro_canto",
      name: "Ropeiro do Canto (L)",
      kind: "corner_wardrobe",
      w: 0.96,
      d: 0.60,
      h: 2.30,
      x: m.totalWidth - 0.96 / 2,
      z: m.rightWall - 0.60 / 2,
      y: 0,
      rotDeg: 0,
      color: "#c7a37a",
      locked: false,
    },
    {
      id: "ropeiro_branco",
      name: "Ropeiro Branco",
      kind: "wardrobe_white",
      w: 1.20,
      d: 0.35,
      h: 2.30,
      x: m.totalWidth - 0.35 / 2,
      z: m.rightWall - 0.60 - 1.20 / 2,
      y: 0,
      rotDeg: 90,
      color: "#f3f4f6",
      locked: false,
    },
    {
      id: "mesa_branca",
      name: "Mesa Branca",
      kind: "desk",
      w: 2.00,
      d: 0.60,
      h: 0.82,
      x: m.tvWall + Math.min(m.mesaWall / 2, 1.25),
      z: 0.60 / 2 + 0.01,
      y: 0,
      rotDeg: 180,
      color: "#f8fafc",
      locked: false,
    },
    {
      id: "cadeira",
      name: "Cadeira",
      kind: "chair",
      w: 0.60,
      d: 0.60,
      h: 0.95,
      x: m.tvWall + Math.min(m.mesaWall / 2, 1.25),
      z: 0.92,
      y: 0,
      rotDeg: 0,
      color: "#2b303b",
      locked: false,
    },
    {
      id: "tv_painel",
      name: "Painel + TV",
      kind: "tv_panel",
      w: 1.30,
      d: 0.30,
      h: 1.00,
      x: 0.66,
      z: m.recuo + 0.30 / 2,
      y: 1.00,
      rotDeg: 180,
      color: "#3f2e21",
      locked: false,
    },
    {
      id: "ar_condicionado",
      name: "Ar-Condicionado Velho",
      kind: "ac",
      w: 0.82,
      d: 0.02,
      h: 0.34,
      x: 0.01,
      z: m.recuo + m.leftWall / 2,
      y: 0.42,
      rotDeg: 270,
      color: "#dcd5be",
      locked: true,
    },
  ];
}

function addPart(parent, w, h, d, x, y, z, color, roughness = 0.65, metalness = 0.05) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function buildFurnitureMesh(item) {
  const g = new THREE.Group();
  const { w, d, h, kind, color } = item;

  if (kind === "bed") {
    const baseH = h * 0.45;
    const matH = h * 0.45;
    // Wooden base
    addPart(g, w, baseH, d, 0, baseH / 2, 0, "#8d6e52", 0.75);
    // Mattress
    addPart(g, w - 0.04, matH, d - 0.04, 0, baseH + matH / 2, 0, "#f8fafc", 0.85);
    // Blanket covering 65% from head/front (-Z)
    addPart(g, w - 0.02, matH * 0.35, d * 0.62, 0, baseH + matH + 0.015, -d * 0.16, color, 0.9);
    // Pillows against +Z (wall side)
    const pW = (w - 0.20) / 2;
    addPart(g, pW, 0.12, 0.40, -w * 0.24, baseH + matH + 0.06, d / 2 - 0.26, "#ffffff", 0.9);
    addPart(g, pW, 0.12, 0.40, w * 0.24, baseH + matH + 0.06, d / 2 - 0.26, "#ffffff", 0.9);
    // Subtle headboard bar
    addPart(g, w, h + 0.18, 0.05, 0, (h + 0.18) / 2, d / 2 - 0.025, "#6f543d", 0.7);
  } else if (kind === "wardrobe" || kind === "wardrobe_white") {
    addPart(g, w, h, d, 0, h / 2, 0, color, 0.55);
    // Plinth
    addPart(g, w - 0.02, 0.07, d - 0.02, 0, 0.035, 0, "#4b5563", 0.8);
    // Door seams & handles on front (-Z)
    const numDoors = Math.max(2, Math.round(w / 0.45));
    const doorW = (w - 0.04) / numDoors;
    for (let i = 0; i < numDoors; i++) {
      const dx = -w / 2 + 0.02 + doorW * (i + 0.5);
      addPart(g, doorW - 0.01, h - 0.12, 0.018, dx, h / 2 + 0.03, -d / 2 - 0.005, color, 0.45);
      const handleX = dx + (i % 2 === 0 ? doorW * 0.34 : -doorW * 0.34);
      addPart(g, 0.018, 0.22, 0.025, handleX, 1.15, -d / 2 - 0.02, "#94a3b8", 0.3, 0.8);
    }
  } else if (kind === "corner_wardrobe") {
    // Corner wardrobe body + angled chamfer/L-look detail
    addPart(g, w, h, d, 0, h / 2, 0, color, 0.55);
    // Front doors (-Z)
    const doorW = (w - 0.06) / 2;
    addPart(g, doorW, h - 0.12, 0.018, -doorW / 2 - 0.01, h / 2 + 0.03, -d / 2 - 0.005, color, 0.45);
    addPart(g, doorW, h - 0.12, 0.018, doorW / 2 + 0.01, h / 2 + 0.03, -d / 2 - 0.005, color, 0.45);
    addPart(g, 0.018, 0.22, 0.025, -0.05, 1.15, -d / 2 - 0.02, "#94a3b8", 0.3, 0.8);
    addPart(g, 0.018, 0.22, 0.025, 0.05, 1.15, -d / 2 - 0.02, "#94a3b8", 0.3, 0.8);
  } else if (kind === "desk") {
    const topT = 0.04;
    // Tabletop
    addPart(g, w, topT, d, 0, h - topT / 2, 0, color, 0.4);
    // Side panels / legs
    const legT = 0.04;
    addPart(g, legT, h - topT, d - 0.04, -w / 2 + legT / 2 + 0.02, (h - topT) / 2, 0, color, 0.5);
    addPart(g, legT, h - topT, d - 0.04, w / 2 - legT / 2 - 0.02, (h - topT) / 2, 0, color, 0.5);
    // Back modesty panel (+Z side)
    addPart(g, w - 0.12, h * 0.45, 0.025, 0, h - topT - (h * 0.45) / 2, d / 2 - 0.04, "#e2e8f0", 0.55);
    // Monitor & keyboard props on top
    addPart(g, 0.62, 0.36, 0.03, 0, h + 0.26, 0.12, "#111827", 0.3, 0.2);
    addPart(g, 0.06, 0.12, 0.06, 0, h + 0.06, 0.14, "#334155", 0.4, 0.6);
    addPart(g, 0.42, 0.015, 0.14, -0.05, h + 0.008, -0.08, "#1e293b", 0.4);
    addPart(g, 0.07, 0.025, 0.11, 0.28, h + 0.012, -0.08, "#1e293b", 0.4);
  } else if (kind === "chair") {
    // Base star + pole + seat + backrest (facing -Z)
    addPart(g, w * 0.72, 0.04, d * 0.72, 0, 0.04, 0, "#1f2937", 0.4, 0.7);
    addPart(g, 0.06, 0.38, 0.06, 0, 0.23, 0, "#4b5563", 0.3, 0.8);
    addPart(g, w * 0.82, 0.08, d * 0.82, 0, 0.44, 0, color, 0.8);
    addPart(g, w * 0.76, h - 0.46, 0.08, 0, 0.46 + (h - 0.46) / 2, d * 0.36, color, 0.8);
  } else if (kind === "tv_panel") {
    // Wall panel (back at +Z, shelf + TV protruding to -Z)
    addPart(g, w, h, 0.04, 0, h / 2, d / 2 - 0.02, color, 0.6);
    // 30cm lower shelf ("negócio de 30cm")
    addPart(g, w, 0.05, d, 0, 0.025, 0, color, 0.55);
    // TV Screen mounted on panel
    const tvW = Math.min(w * 0.86, 1.15);
    const tvH = Math.min(h * 0.64, 0.65);
    addPart(g, tvW, tvH, 0.04, 0, h * 0.55, d / 2 - 0.07, "#0f172a", 0.2, 0.3);
    addPart(g, tvW - 0.03, tvH - 0.03, 0.01, 0, h * 0.55, d / 2 - 0.092, "#1e293b", 0.1, 0.5);
  } else if (kind === "ac") {
    // Old wall AC unit (protruding max ~2cm into the room)
    addPart(g, w, h, d * 0.7, 0, h / 2, d * 0.15, color, 0.7);
    // Front grille (-Z) staying within d
    addPart(g, w - 0.08, h * 0.45, d * 0.3, -0.02, h * 0.58, -d * 0.35, "#b8b098", 0.8);
    addPart(g, w * 0.55, 0.05, d * 0.3, -0.05, h * 0.22, -d * 0.35, "#4b5563", 0.8);
  } else if (kind === "shelf") {
    addPart(g, 0.03, h, d, -w / 2 + 0.015, h / 2, 0, color, 0.6);
    addPart(g, 0.03, h, d, w / 2 - 0.015, h / 2, 0, color, 0.6);
    addPart(g, w, h, 0.02, 0, h / 2, d / 2 - 0.01, color, 0.7);
    const levels = 5;
    for (let i = 0; i < levels; i++) {
      const sy = 0.05 + (i / (levels - 1)) * (h - 0.08);
      addPart(g, w - 0.06, 0.025, d - 0.02, 0, sy, 0, color, 0.6);
    }
  } else if (kind === "rug") {
    addPart(g, w, h, d, 0, h / 2, 0, color, 0.95, 0.0);
  } else if (kind === "puff") {
    addPart(g, w, h * 0.65, d, 0, (h * 0.65) / 2, 0, color, 0.88);
    addPart(g, w, h * 0.35, d * 0.25, 0, h * 0.65 + (h * 0.35) / 2, d * 0.37, color, 0.88);
  } else {
    // Generic cabinet / custom box
    addPart(g, w, h, d, 0, h / 2, 0, color, 0.6);
    addPart(g, w - 0.04, h - 0.08, 0.015, 0, h / 2, -d / 2 - 0.004, color, 0.5);
  }

  g.userData.itemId = item.id;
  return g;
}
