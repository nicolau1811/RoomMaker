import * as THREE from "three";

export const ROOM_DEFAULTS = {
  leftWall: 2.83,
  tvWall: 1.00,
  recuo: 0.17,
  mesaWall: 2.90,
  doorWidth: 1.00,
  doorHeight: 2.05,
  ceilingHeight: 2.65,
  baseboardHeight: 0.09,
  baseboardDepth: 0.01,
  windowSill: 0.85,
  windowTopMargin: 0.45,
};

function createWoodFloorTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#c9a87c";
  ctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  for (let y = 0; y < 512; y += plankH) {
    const shade = (Math.random() - 0.5) * 18;
    ctx.fillStyle = `rgb(${201 + shade}, ${168 + shade}, ${124 + shade})`;
    ctx.fillRect(0, y, 512, plankH - 2);

    ctx.strokeStyle = "rgba(90, 60, 30, 0.18)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y + plankH - 1);
    ctx.lineTo(512, y + plankH - 1);
    ctx.stroke();

    const offset = ((y / plankH) % 2) * 220 + 60;
    ctx.beginPath();
    ctx.moveTo(offset, y);
    ctx.lineTo(offset, y + plankH);
    ctx.stroke();

    // subtle wood grain
    ctx.strokeStyle = "rgba(120, 82, 42, 0.08)";
    ctx.lineWidth = 1;
    for (let g = 0; g < 6; g++) {
      const gy = y + 8 + g * 9;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(170, gy + 3, 340, gy - 3, 512, gy);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function getRoomMetrics(cfg) {
  const totalWidth = cfg.tvWall + cfg.mesaWall + cfg.doorWidth;
  const rightWall = cfg.leftWall + cfg.recuo;
  return {
    ...cfg,
    totalWidth,
    rightWall,
    bottomWall: totalWidth,
  };
}

export function buildRoom(cfg) {
  const m = getRoomMetrics(cfg);
  const group = new THREE.Group();
  group.name = "RoomGroup";

  const wallThickness = 0.12;
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xe9e6df,
    roughness: 0.9,
    metalness: 0.02,
  });
  const wallEdgeMat = new THREE.LineBasicMaterial({ color: 0x9ca3af, transparent: true, opacity: 0.35 });
  const baseboardMat = new THREE.MeshStandardMaterial({
    color: 0xf4f4f2,
    roughness: 0.55,
  });

  // Helper to create wall box + subtle top edge
  function addBox(w, h, d, x, y, z, mat = wallMat, castShadow = true) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  // 1. Floor (L-shaped polygon matching the room interior)
  const floorShape = new THREE.Shape();
  floorShape.moveTo(0, m.recuo);
  floorShape.lineTo(m.tvWall, m.recuo);
  floorShape.lineTo(m.tvWall, 0);
  floorShape.lineTo(m.totalWidth, 0);
  floorShape.lineTo(m.totalWidth, m.rightWall);
  floorShape.lineTo(0, m.rightWall);
  floorShape.closePath();

  const floorGeo = new THREE.ShapeGeometry(floorShape);
  floorGeo.rotateX(Math.PI / 2);
  // Compute clean UVs in meters
  const pos = floorGeo.attributes.position;
  const uvs = [];
  for (let i = 0; i < pos.count; i++) {
    uvs.push(pos.getX(i) / 1.5, pos.getZ(i) / 1.5);
  }
  floorGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));

  const floorMat = new THREE.MeshStandardMaterial({
    map: createWoodFloorTexture(),
    roughness: 0.72,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.receiveShadow = true;
  floorMesh.name = "Floor";
  group.add(floorMesh);

  // Subtle floor grid (every 0.5m, with 0.1m subdivisions)
  const grid = new THREE.GridHelper(6, 60, 0x3b82f6, 0x1e293b);
  grid.position.set(m.totalWidth / 2, 0.002, m.rightWall / 2);
  grid.material.transparent = true;
  grid.material.opacity = 0.18;
  group.add(grid);

  // 2. Ceiling (optional, toggled via UI)
  const ceilingGeo = floorGeo.clone();
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0xf5f5f4,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const ceilingMesh = new THREE.Mesh(ceilingGeo, ceilingMat);
  ceilingMesh.position.y = m.ceilingHeight;
  ceilingMesh.visible = false;
  ceilingMesh.name = "Ceiling";
  group.add(ceilingMesh);

  // 3. Left Wall (Janela wall, x = -wallThickness/2, z from recuo to rightWall)
  const winMarginSide = 0.12;
  const winHeight = Math.max(0.4, m.ceilingHeight - m.windowSill - m.windowTopMargin);
  const winWidth = Math.max(0.5, m.leftWall - winMarginSide * 2);
  const winStartZ = m.recuo + winMarginSide;

  // Left wall bottom (under window)
  addBox(wallThickness, m.windowSill, m.leftWall, -wallThickness / 2, m.windowSill / 2, m.recuo + m.leftWall / 2);
  // Left wall top (above window)
  if (m.windowTopMargin > 0.01) {
    addBox(
      wallThickness,
      m.windowTopMargin,
      m.leftWall,
      -wallThickness / 2,
      m.ceilingHeight - m.windowTopMargin / 2,
      m.recuo + m.leftWall / 2
    );
  }
  // Left wall side pillars
  addBox(
    wallThickness,
    winHeight,
    winMarginSide,
    -wallThickness / 2,
    m.windowSill + winHeight / 2,
    m.recuo + winMarginSide / 2
  );
  addBox(
    wallThickness,
    winHeight,
    winMarginSide,
    -wallThickness / 2,
    m.windowSill + winHeight / 2,
    m.rightWall - winMarginSide / 2
  );

  // Window Frame + Glass + Outward-opening leaves
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.45, roughness: 0.35 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.32,
    roughness: 0.08,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const winCenterZ = winStartZ + winWidth / 2;
  const winCenterY = m.windowSill + winHeight / 2;
  // Outer frame
  addBox(0.05, 0.04, winWidth, -0.03, m.windowSill + 0.02, winCenterZ, frameMat, false);
  addBox(0.05, 0.04, winWidth, -0.03, m.windowSill + winHeight - 0.02, winCenterZ, frameMat, false);
  addBox(0.05, winHeight, 0.04, -0.03, winCenterY, winStartZ + 0.02, frameMat, false);
  addBox(0.05, winHeight, 0.04, -0.03, winCenterY, winStartZ + winWidth - 0.02, frameMat, false);
  // Center mullion
  addBox(0.04, winHeight, 0.04, -0.03, winCenterY, winCenterZ, frameMat, false);
  // Glass panes
  addBox(0.01, winHeight - 0.06, winWidth - 0.06, -0.03, winCenterY, winCenterZ, glassMat, false);

  // 4. TV Wall (z = recuo - wallThickness/2, x from -wallThickness to tvWall)
  addBox(
    m.tvWall + wallThickness,
    m.ceilingHeight,
    wallThickness,
    m.tvWall / 2 - wallThickness / 2,
    m.ceilingHeight / 2,
    m.recuo - wallThickness / 2
  );

  // 5. Recuo Step Wall (x = tvWall - wallThickness/2, z from 0 to recuo)
  if (m.recuo > 0.005) {
    addBox(
      wallThickness,
      m.ceilingHeight,
      m.recuo + wallThickness,
      m.tvWall - wallThickness / 2,
      m.ceilingHeight / 2,
      m.recuo / 2 - wallThickness / 2
    );
  }

  // 6. Mesa + Door Wall (z = -wallThickness/2, x from tvWall to totalWidth)
  // Mesa section
  addBox(
    m.mesaWall,
    m.ceilingHeight,
    wallThickness,
    m.tvWall + m.mesaWall / 2,
    m.ceilingHeight / 2,
    -wallThickness / 2
  );
  // Lintel above door
  const doorStartX = m.tvWall + m.mesaWall;
  const lintelH = Math.max(0.05, m.ceilingHeight - m.doorHeight);
  addBox(
    m.doorWidth + wallThickness,
    lintelH,
    wallThickness,
    doorStartX + m.doorWidth / 2 + wallThickness / 2,
    m.doorHeight + lintelH / 2,
    -wallThickness / 2
  );

  // Door frame & animated leaf
  const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.5 });
  const doorLeafMat = new THREE.MeshStandardMaterial({ color: 0xd6b588, roughness: 0.6 });
  const handleMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.25 });

  addBox(0.035, m.doorHeight, 0.13, doorStartX + 0.017, m.doorHeight / 2, -0.05, doorFrameMat, false);
  addBox(0.035, m.doorHeight, 0.13, m.totalWidth - 0.017, m.doorHeight / 2, -0.05, doorFrameMat, false);
  addBox(m.doorWidth, 0.035, 0.13, doorStartX + m.doorWidth / 2, m.doorHeight - 0.017, -0.05, doorFrameMat, false);

  const doorPivot = new THREE.Group();
  doorPivot.position.set(m.totalWidth - 0.03, 0, 0);
  const actualLeafW = m.doorWidth - 0.06;
  const doorLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(actualLeafW, m.doorHeight - 0.03, 0.04),
    doorLeafMat
  );
  doorLeaf.position.set(-actualLeafW / 2, (m.doorHeight - 0.03) / 2, -0.02);
  doorLeaf.castShadow = true;
  doorLeaf.receiveShadow = true;
  doorPivot.add(doorLeaf);

  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.09), handleMat);
  handle.position.set(-actualLeafW + 0.09, 1.0, -0.02);
  doorPivot.add(handle);
  group.add(doorPivot);

  // Door swing clearance arc on floor (visual guide so furniture doesn't block door)
  const arcPts = [];
  const arcR = actualLeafW;
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * (Math.PI / 2);
    arcPts.push(new THREE.Vector3(m.totalWidth - 0.03 - Math.cos(a) * arcR, 0.005, Math.sin(a) * arcR));
  }
  const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
  const arcLine = new THREE.Line(
    arcGeo,
    new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 0.08, gapSize: 0.05, transparent: true, opacity: 0.75 })
  );
  arcLine.computeLineDistances();
  group.add(arcLine);

  // 7. Right Wall (x = totalWidth + wallThickness/2, z from 0 to rightWall)
  const rightWallMat = new THREE.MeshStandardMaterial({
    color: 0xc4c9d0,
    roughness: 0.9,
    metalness: 0.02,
  });
  addBox(
    wallThickness,
    m.ceilingHeight,
    m.rightWall + wallThickness,
    m.totalWidth + wallThickness / 2,
    m.ceilingHeight / 2,
    m.rightWall / 2,
    rightWallMat
  );

  // 8. Bottom Wall (z = rightWall + wallThickness/2, x from -wallThickness to totalWidth + wallThickness)
  addBox(
    m.totalWidth + wallThickness * 2,
    m.ceilingHeight,
    wallThickness,
    m.totalWidth / 2,
    m.ceilingHeight / 2,
    m.rightWall + wallThickness / 2
  );

  // 9. Rodapé (9 cm height x 1 cm thickness around all interior walls, skipping door)
  const bh = m.baseboardHeight;
  const bd = m.baseboardDepth;
  // Left wall baseboard
  addBox(bd, bh, m.leftWall, bd / 2, bh / 2, m.recuo + m.leftWall / 2, baseboardMat, false);
  // TV wall baseboard
  addBox(m.tvWall, bh, bd, m.tvWall / 2, bh / 2, m.recuo + bd / 2, baseboardMat, false);
  // Recuo step baseboard
  if (m.recuo > 0.01) {
    addBox(bd, bh, m.recuo, m.tvWall + bd / 2, bh / 2, m.recuo / 2, baseboardMat, false);
  }
  // Mesa wall baseboard (stops before door)
  addBox(m.mesaWall, bh, bd, m.tvWall + m.mesaWall / 2, bh / 2, bd / 2, baseboardMat, false);
  // Right wall baseboard
  addBox(bd, bh, m.rightWall, m.totalWidth - bd / 2, bh / 2, m.rightWall / 2, baseboardMat, false);
  // Bottom wall baseboard
  addBox(m.totalWidth, bh, bd, m.totalWidth / 2, bh / 2, m.rightWall - bd / 2, baseboardMat, false);

  // Subtle top outline of walls for crisp architectural look
  const outlinePts = [
    new THREE.Vector3(0, m.ceilingHeight, m.recuo),
    new THREE.Vector3(m.tvWall, m.ceilingHeight, m.recuo),
    new THREE.Vector3(m.tvWall, m.ceilingHeight, 0),
    new THREE.Vector3(m.totalWidth, m.ceilingHeight, 0),
    new THREE.Vector3(m.totalWidth, m.ceilingHeight, m.rightWall),
    new THREE.Vector3(0, m.ceilingHeight, m.rightWall),
    new THREE.Vector3(0, m.ceilingHeight, m.recuo),
  ];
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(outlinePts), wallEdgeMat));

  return {
    group,
    metrics: m,
    floorMesh,
    ceilingMesh,
    doorPivot,
  };
}
