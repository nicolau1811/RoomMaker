import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { ROOM_DEFAULTS, buildRoom, getRoomMetrics } from "./room.js";
import { CATALOG_PRESETS, buildFurnitureMesh, getOriginalLayoutItems } from "./furniture.js";

const STORAGE_STATE_KEY = "quarto3d_current_state_v2";
const STORAGE_LAYOUTS_KEY = "quarto3d_saved_layouts_v1";

// --- App State ---
let roomConfig = { ...ROOM_DEFAULTS };
let roomData = null;
let items = [];
let itemMeshes = new Map();
let selectedId = null;

let cameraMode = "orbit"; // 'orbit' | 'fps' | 'top'
let collisionEnabled = true;
let snapEnabled = true;
let doorOpen = false;
let ceilingVisible = false;

let rulerActive = false;
let rulerPoints = [];
let rulerGroup = new THREE.Group();

// --- Three.js Setup ---
const viewport = document.getElementById("viewport");
const labelsLayer = document.getElementById("labels-layer");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f131a);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 60);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

// Lights
const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.85);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.15);
sunLight.position.set(-4, 5.5, 2.2);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 0.5;
sunLight.shadow.camera.far = 18;
sunLight.shadow.camera.left = -6;
sunLight.shadow.camera.right = 6;
sunLight.shadow.camera.top = 6;
sunLight.shadow.camera.bottom = -6;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

const roomPointLight = new THREE.PointLight(0xffedd5, 2.2, 10, 1.4);
scene.add(roomPointLight);

// Controls
const orbitControls = new OrbitControls(camera, renderer.domElement);
orbitControls.enableDamping = true;
orbitControls.dampingFactor = 0.08;
orbitControls.maxPolarAngle = Math.PI / 2 - 0.02;
orbitControls.minDistance = 0.8;
orbitControls.maxDistance = 14;

const fpsControls = new PointerLockControls(camera, renderer.domElement);
const fpsKeys = { w: false, a: false, s: false, d: false };

// Selection & guide visuals
const selectionGroup = new THREE.Group();
scene.add(selectionGroup);
scene.add(rulerGroup);

let selectionBoxMesh = null;
const guideLinesGroup = new THREE.Group();
selectionGroup.add(guideLinesGroup);

// Raycaster & Dragging
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let isDragging = false;
let dragOffset = new THREE.Vector3();

// --- Geometry & Collision Helpers ---
function getRotatedCorners(item, x = item.x, z = item.z, rotDeg = item.rotDeg) {
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = item.w / 2;
  const hd = item.d / 2;

  const localPts = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];

  return localPts.map(([lx, lz]) => ({
    x: x + lx * cos + lz * sin,
    z: z - lx * sin + lz * cos,
  }));
}

function getXZBounds(item, x = item.x, z = item.z, rotDeg = item.rotDeg) {
  const corners = getRotatedCorners(item, x, z, rotDeg);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.z < minZ) minZ = c.z;
    if (c.z > maxZ) maxZ = c.z;
  }
  return { minX, maxX, minZ, maxZ, corners };
}

function isPointInsideRoom(px, pz, m, tol = 0.015) {
  if (px < -tol || px > m.totalWidth + tol) return false;
  if (pz < -tol || pz > m.rightWall + tol) return false;
  // Excluded top-left cutout outside the recuo
  if (px < m.tvWall - tol && pz < m.recuo - tol) return false;
  return true;
}

function isItemInsideRoom(item, x, z, rotDeg) {
  const m = roomData.metrics;
  const { corners } = getXZBounds(item, x, z, rotDeg);
  // Check corners and edge midpoints so no edge cuts across the recuo corner
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    if (!isPointInsideRoom(a.x, a.z, m)) return false;
    if (!isPointInsideRoom((a.x + b.x) / 2, (a.z + b.z) / 2, m)) return false;
  }
  return true;
}

function polygonsOverlapSAT(ptsA, ptsB, shrink = 0.015) {
  const polys = [ptsA, ptsB];
  for (let p = 0; p < 2; p++) {
    const poly = polys[p];
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const nx = -(p2.z - p1.z);
      const nz = p2.x - p1.x;
      const len = Math.hypot(nx, nz) || 1;
      const ux = nx / len;
      const uz = nz / len;

      let minA = Infinity, maxA = -Infinity;
      for (const pt of ptsA) {
        const proj = pt.x * ux + pt.z * uz;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }

      let minB = Infinity, maxB = -Infinity;
      for (const pt of ptsB) {
        const proj = pt.x * ux + pt.z * uz;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }

      if (maxA - shrink <= minB || maxB - shrink <= minA) {
        return false;
      }
    }
  }
  return true;
}

function checkItemCollision(item, x = item.x, z = item.z, y = item.y, rotDeg = item.rotDeg) {
  if (!isItemInsideRoom(item, x, z, rotDeg)) return true;
  if (item.kind === "rug") return false;

  const cornersA = getRotatedCorners(item, x, z, rotDeg);
  const yMinA = y;
  const yMaxA = y + item.h;

  for (const other of items) {
    if (other.id === item.id) continue;
    if (other.kind === "rug") continue;

    // Only collide if vertical ranges overlap (allows TV at 1m above bed/desk)
    const yMinB = other.y;
    const yMaxB = other.y + other.h;
    if (yMaxA - 0.02 <= yMinB || yMaxB - 0.02 <= yMinA) continue;

    const cornersB = getRotatedCorners(other);
    if (polygonsOverlapSAT(cornersA, cornersB)) return true;
  }
  return false;
}

// --- Build & Rebuild Scene ---
function rebuildRoom() {
  if (roomData) {
    scene.remove(roomData.group);
  }
  roomData = buildRoom(roomConfig);
  scene.add(roomData.group);

  const m = roomData.metrics;
  roomData.ceilingMesh.visible = ceilingVisible;
  roomData.doorPivot.rotation.y = doorOpen ? Math.PI * 0.48 : 0;

  roomPointLight.position.set(m.totalWidth / 2, m.ceilingHeight - 0.25, m.rightWall / 2);
  document.getElementById("room-summary-badge").textContent =
    `${m.totalWidth.toFixed(2).replace(".", ",")}m × ${m.rightWall.toFixed(2).replace(".", ",")}m`;
}

function syncItemMesh(item) {
  const existing = itemMeshes.get(item.id);
  if (existing) {
    scene.remove(existing);
  }
  const mesh = buildFurnitureMesh(item);
  mesh.position.set(item.x, item.y, item.z);
  mesh.rotation.y = (item.rotDeg * Math.PI) / 180;
  scene.add(mesh);
  itemMeshes.set(item.id, mesh);
}

function rebuildAllItems() {
  for (const mesh of itemMeshes.values()) {
    scene.remove(mesh);
  }
  itemMeshes.clear();
  for (const item of items) {
    syncItemMesh(item);
  }
  renderItemsList();
  updateSelectionVisuals();
}

function saveCurrentState() {
  try {
    localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify({ roomConfig, items }));
  } catch (e) {
    console.warn("Erro ao salvar estado:", e);
  }
}

function loadInitialState() {
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.roomConfig && Array.isArray(parsed.items)) {
        roomConfig = { ...ROOM_DEFAULTS, ...parsed.roomConfig };
        rebuildRoom();
        items = parsed.items;
        rebuildAllItems();
        return;
      }
    }
  } catch (e) {
    console.warn("Falha ao ler estado salvo, usando padrão.", e);
  }
  rebuildRoom();
  items = getOriginalLayoutItems(roomData.metrics);
  rebuildAllItems();
}

// --- Camera Modes ---
function setCameraMode(mode) {
  cameraMode = mode;
  document.getElementById("btn-cam-orbit").classList.toggle("active", mode === "orbit");
  document.getElementById("btn-cam-fps").classList.toggle("active", mode === "fps");
  document.getElementById("btn-cam-top").classList.toggle("active", mode === "top");
  document.getElementById("fps-overlay").classList.toggle("hidden", mode !== "fps");

  const m = roomData.metrics;
  const cx = m.totalWidth / 2;
  const cz = m.rightWall / 2;

  if (mode === "orbit") {
    if (fpsControls.isLocked) fpsControls.unlock();
    orbitControls.enabled = true;
    orbitControls.maxPolarAngle = Math.PI / 2 - 0.02;
    orbitControls.enableRotate = true;
    camera.position.set(cx + 0.5, 4.4, cz + 4.3);
    orbitControls.target.set(cx, 0.5, cz);
    orbitControls.update();
  } else if (mode === "top") {
    if (fpsControls.isLocked) fpsControls.unlock();
    orbitControls.enabled = true;
    orbitControls.enableRotate = false;
    camera.position.set(cx, 6.2, cz + 0.01);
    orbitControls.target.set(cx, 0, cz);
    orbitControls.update();
  } else if (mode === "fps") {
    orbitControls.enabled = false;
    camera.position.set(cx, 1.65, cz);
    camera.lookAt(0, 1.4, cz);
  }
}

// --- Selection, Inspector & Guides ---
function getSelectedItem() {
  return items.find((i) => i.id === selectedId) || null;
}

function selectItem(id) {
  selectedId = id;
  renderItemsList();
  updateInspector();
  updateSelectionVisuals();
}

function updateSelectionVisuals() {
  if (selectionBoxMesh) {
    selectionGroup.remove(selectionBoxMesh);
    selectionBoxMesh = null;
  }
  while (guideLinesGroup.children.length) {
    guideLinesGroup.remove(guideLinesGroup.children[0]);
  }
  clearFloatingLabels();

  const item = getSelectedItem();
  if (!item) return;

  const mesh = itemMeshes.get(item.id);
  if (!mesh) return;

  const colliding = checkItemCollision(item);
  const boxColor = colliding ? 0xef4444 : item.locked ? 0xf59e0b : 0x3b82f6;
  selectionBoxMesh = new THREE.BoxHelper(mesh, boxColor);
  selectionGroup.add(selectionBoxMesh);

  // Build distance guide lines to room boundaries
  const m = roomData.metrics;
  const b = getXZBounds(item);
  const topWallZ = b.minX < m.tvWall - 0.02 ? m.recuo : 0;

  const dists = [
    { label: "Esq", val: Math.max(0, b.minX), p1: [0, 0.03, (b.minZ + b.maxZ) / 2], p2: [b.minX, 0.03, (b.minZ + b.maxZ) / 2] },
    { label: "Dir", val: Math.max(0, m.totalWidth - b.maxX), p1: [b.maxX, 0.03, (b.minZ + b.maxZ) / 2], p2: [m.totalWidth, 0.03, (b.minZ + b.maxZ) / 2] },
    { label: "Cima", val: Math.max(0, b.minZ - topWallZ), p1: [(b.minX + b.maxX) / 2, 0.03, topWallZ], p2: [(b.minX + b.maxX) / 2, 0.03, b.minZ] },
    { label: "Baixo", val: Math.max(0, m.rightWall - b.maxZ), p1: [(b.minX + b.maxX) / 2, 0.03, b.maxZ], p2: [(b.minX + b.maxX) / 2, 0.03, m.rightWall] },
  ];

  const lineMat = new THREE.LineDashedMaterial({ color: 0x60a5fa, dashSize: 0.08, gapSize: 0.05 });
  for (const d of dists) {
    if (d.val < 0.04) continue;
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(...d.p1),
      new THREE.Vector3(...d.p2),
    ]);
    const line = new THREE.Line(geo, lineMat);
    line.computeLineDistances();
    line.userData.labelText = `${Math.round(d.val * 100)} cm`;
    line.userData.labelPos = new THREE.Vector3(
      (d.p1[0] + d.p2[0]) / 2,
      0.06,
      (d.p1[2] + d.p2[2]) / 2
    );
    guideLinesGroup.add(line);
  }
}

function updateInspector() {
  const panel = document.getElementById("inspector");
  const item = getSelectedItem();
  if (!item) {
    panel.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");

  document.getElementById("insp-name").textContent = item.name;
  document.getElementById("insp-dims-label").textContent =
    `${item.w.toFixed(2).replace(".", ",")}m × ${item.d.toFixed(2).replace(".", ",")}m × ${item.h.toFixed(2).replace(".", ",")}m`;

  const colliding = checkItemCollision(item);
  document.getElementById("insp-collision-warn").classList.toggle("hidden", !colliding);

  document.getElementById("btn-lock").textContent = item.locked ? "Destravar" : "Travar";
  document.getElementById("btn-lock").classList.toggle("active", item.locked);

  document.getElementById("inp-pos-x").value = Math.round(item.x * 100);
  document.getElementById("inp-pos-z").value = Math.round(item.z * 100);
  document.getElementById("inp-pos-y").value = Math.round(item.y * 100);
  document.getElementById("inp-rot").value = ((Math.round(item.rotDeg) % 360) + 360) % 360;

  document.getElementById("inp-size-w").value = Math.round(item.w * 100);
  document.getElementById("inp-size-d").value = Math.round(item.d * 100);
  document.getElementById("inp-size-h").value = Math.round(item.h * 100);

  const m = roomData.metrics;
  const b = getXZBounds(item);
  const topWallZ = b.minX < m.tvWall - 0.02 ? m.recuo : 0;
  const distHtml = [
    ["Esquerda", Math.max(0, b.minX)],
    ["Direita", Math.max(0, m.totalWidth - b.maxX)],
    ["Cima", Math.max(0, b.minZ - topWallZ)],
    ["Baixo", Math.max(0, m.rightWall - b.maxZ)],
  ]
    .map(([k, v]) => `<div class="dist-chip"><span>${k}</span><b>${Math.round(v * 100)} cm</b></div>`)
    .join("");
  document.getElementById("insp-distances").innerHTML = distHtml;
}

function renderItemsList() {
  const list = document.getElementById("items-list");
  list.innerHTML = "";
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "item-row" + (item.id === selectedId ? " selected" : "") + (item.locked ? " locked" : "");
    row.innerHTML = `<span>${item.name}</span><span class="muted">${Math.round(item.w * 100)}×${Math.round(item.d * 100)}</span>`;
    row.addEventListener("click", () => selectItem(item.id));
    list.appendChild(row);
  }
}

// --- Floating Labels Projection ---
function clearFloatingLabels() {
  labelsLayer.innerHTML = "";
}

function updateFloatingLabels() {
  labelsLayer.innerHTML = "";
  const w = window.innerWidth;
  const h = window.innerHeight;

  const entries = [];
  for (const child of guideLinesGroup.children) {
    if (child.userData.labelText && child.userData.labelPos) {
      entries.push({ text: child.userData.labelText, pos: child.userData.labelPos, cls: "" });
    }
  }
  for (const child of rulerGroup.children) {
    if (child.userData.labelText && child.userData.labelPos) {
      entries.push({ text: child.userData.labelText, pos: child.userData.labelPos, cls: "measure" });
    }
  }

  for (const e of entries) {
    const projected = e.pos.clone().project(camera);
    if (projected.z > 1) continue;
    const sx = (projected.x * 0.5 + 0.5) * w;
    const sy = (-projected.y * 0.5 + 0.5) * h;
    if (sx < 0 || sx > w || sy < 0 || sy > h) continue;
    const div = document.createElement("div");
    div.className = `floating-label ${e.cls}`;
    div.textContent = e.text;
    div.style.left = `${sx}px`;
    div.style.top = `${sy}px`;
    labelsLayer.appendChild(div);
  }
}

// --- Snap & Movement Logic ---
function applySnap(item, targetX, targetZ) {
  if (!snapEnabled) return { x: targetX, z: targetZ };

  let x = Math.round(targetX / 0.05) * 0.05;
  let z = Math.round(targetZ / 0.05) * 0.05;

  const m = roomData.metrics;
  const b = getXZBounds(item, x, z, item.rotDeg);
  const hw = (b.maxX - b.minX) / 2;
  const hd = (b.maxZ - b.minZ) / 2;
  const snapThresh = 0.09;

  // Magnetic wall snap
  if (Math.abs(b.minX - 0) < snapThresh) x = hw;
  else if (Math.abs(b.maxX - m.totalWidth) < snapThresh) x = m.totalWidth - hw;
  else if (b.minZ < m.recuo + 0.1 && Math.abs(b.minX - m.tvWall) < snapThresh) x = m.tvWall + hw;

  const topWallZ = b.minX < m.tvWall - 0.02 ? m.recuo : 0;
  if (Math.abs(b.minZ - topWallZ) < snapThresh) z = topWallZ + hd;
  else if (Math.abs(b.maxZ - m.rightWall) < snapThresh) z = m.rightWall - hd;

  return { x, z };
}

function tryMoveItem(item, targetX, targetZ) {
  if (item.locked) return;
  const snapped = applySnap(item, targetX, targetZ);

  if (!collisionEnabled) {
    item.x = snapped.x;
    item.z = snapped.z;
  } else if (!checkItemCollision(item, snapped.x, snapped.z, item.y, item.rotDeg)) {
    item.x = snapped.x;
    item.z = snapped.z;
  } else {
    // Axis sliding for game-like smoothness along walls/wardrobes
    if (!checkItemCollision(item, snapped.x, item.z, item.y, item.rotDeg)) {
      item.x = snapped.x;
    } else if (!checkItemCollision(item, item.x, snapped.z, item.y, item.rotDeg)) {
      item.z = snapped.z;
    }
  }

  const mesh = itemMeshes.get(item.id);
  if (mesh) {
    mesh.position.set(item.x, item.y, item.z);
  }
  updateInspector();
  updateSelectionVisuals();
}

function rotateSelected(deltaDeg) {
  const item = getSelectedItem();
  if (!item || item.locked) return;
  const nextRot = (((item.rotDeg + deltaDeg) % 360) + 360) % 360;

  // If rotating near a wall, nudge inward slightly if collision enabled
  let nx = item.x;
  let nz = item.z;
  if (collisionEnabled && checkItemCollision(item, nx, nz, item.y, nextRot)) {
    const m = roomData.metrics;
    const b = getXZBounds(item, nx, nz, nextRot);
    if (b.minX < 0) nx += -b.minX;
    if (b.maxX > m.totalWidth) nx -= b.maxX - m.totalWidth;
    if (b.maxZ > m.rightWall) nz -= b.maxZ - m.rightWall;
    const topWallZ = b.minX < m.tvWall - 0.02 ? m.recuo : 0;
    if (b.minZ < topWallZ) nz += topWallZ - b.minZ;
    if (checkItemCollision(item, nx, nz, item.y, nextRot)) {
      // Allow rotation anyway if user is trying to rearrange tightly; just warn or block
      return;
    }
  }

  item.x = nx;
  item.z = nz;
  item.rotDeg = nextRot;
  const mesh = itemMeshes.get(item.id);
  if (mesh) {
    mesh.position.set(item.x, item.y, item.z);
    mesh.rotation.y = (item.rotDeg * Math.PI) / 180;
  }
  updateInspector();
  updateSelectionVisuals();
  saveCurrentState();
}

// --- Ruler Tool ---
function clearRuler() {
  rulerPoints = [];
  while (rulerGroup.children.length) {
    rulerGroup.remove(rulerGroup.children[0]);
  }
  document.getElementById("ruler-text").textContent = "Clique no primeiro ponto do quarto para medir...";
}

function setRulerActive(active) {
  rulerActive = active;
  document.getElementById("btn-ruler").classList.toggle("active", active);
  document.getElementById("ruler-banner").classList.toggle("hidden", !active);
  if (active) {
    clearRuler();
  } else {
    clearRuler();
  }
}

function addRulerPoint(pt) {
  if (rulerPoints.length >= 2) clearRuler();
  rulerPoints.push(pt.clone());

  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b })
  );
  marker.position.copy(pt);
  marker.position.y += 0.02;
  rulerGroup.add(marker);

  if (rulerPoints.length === 1) {
    document.getElementById("ruler-text").textContent = "Agora clique no segundo ponto...";
  } else if (rulerPoints.length === 2) {
    const [p1, p2] = rulerPoints;
    const dist = p1.distanceTo(p2);
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(p1.x, p1.y + 0.03, p1.z),
      new THREE.Vector3(p2.x, p2.y + 0.03, p2.z),
    ]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xfbbf24 }));
    line.userData.labelText = `${dist.toFixed(2).replace(".", ",")} m (${Math.round(dist * 100)} cm)`;
    line.userData.labelPos = new THREE.Vector3(
      (p1.x + p2.x) / 2,
      (p1.y + p2.y) / 2 + 0.08,
      (p1.z + p2.z) / 2
    );
    rulerGroup.add(line);
    document.getElementById("ruler-text").textContent =
      `Distância medida: ${dist.toFixed(2).replace(".", ",")} m (${Math.round(dist * 100)} cm)`;
  }
}

// --- Pointer Events for Picking & Dragging ---
function updatePointer(ev) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
}

function findItemIdFromObject(obj) {
  let curr = obj;
  while (curr) {
    if (curr.userData && curr.userData.itemId) return curr.userData.itemId;
    curr = curr.parent;
  }
  return null;
}

renderer.domElement.addEventListener("pointerdown", (ev) => {
  if (cameraMode === "fps") {
    if (!fpsControls.isLocked) fpsControls.lock();
    return;
  }
  if (ev.button !== 0) return;

  updatePointer(ev);
  raycaster.setFromCamera(pointer, camera);

  if (rulerActive) {
    const targets = [roomData.floorMesh, ...itemMeshes.values()];
    const hits = raycaster.intersectObjects(targets, true);
    if (hits.length > 0) {
      addRulerPoint(hits[0].point);
    }
    return;
  }

  const hits = raycaster.intersectObjects([...itemMeshes.values()], true);
  if (hits.length > 0) {
    const id = findItemIdFromObject(hits[0].object);
    if (id) {
      selectItem(id);
      const item = getSelectedItem();
      if (item && !item.locked) {
        isDragging = true;
        orbitControls.enabled = false;
        dragPlane.constant = -item.y;
        const intersectPt = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(dragPlane, intersectPt)) {
          dragOffset.set(item.x - intersectPt.x, 0, item.z - intersectPt.z);
        }
      }
      return;
    }
  }

  // Clicked empty floor/walls
  selectItem(null);
});

window.addEventListener("pointermove", (ev) => {
  if (!isDragging) return;
  const item = getSelectedItem();
  if (!item) return;

  updatePointer(ev);
  raycaster.setFromCamera(pointer, camera);
  const intersectPt = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(dragPlane, intersectPt)) {
    tryMoveItem(item, intersectPt.x + dragOffset.x, intersectPt.z + dragOffset.z);
  }
});

window.addEventListener("pointerup", () => {
  if (isDragging) {
    isDragging = false;
    if (cameraMode !== "fps") orbitControls.enabled = true;
    saveCurrentState();
  }
});

// --- Keyboard Shortcuts ---
window.addEventListener("keydown", (ev) => {
  if (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA") return;

  const k = ev.key.toLowerCase();
  if (cameraMode === "fps") {
    if (k === "w" || ev.key === "ArrowUp") fpsKeys.w = true;
    if (k === "s" || ev.key === "ArrowDown") fpsKeys.s = true;
    if (k === "a" || ev.key === "ArrowLeft") fpsKeys.a = true;
    if (k === "d" || ev.key === "ArrowRight") fpsKeys.d = true;
  }

  if (k === "r") rotateSelected(ev.shiftKey ? -15 : 90);
  if (k === "q") adjustSelectedElevation(-0.05);
  if (k === "e") adjustSelectedElevation(0.05);
  if (k === "m") setRulerActive(!rulerActive);
  if (k === "1") setCameraMode("orbit");
  if (k === "2") setCameraMode("fps");
  if (k === "3") setCameraMode("top");
  if (ev.key === "Delete" || ev.key === "Backspace") deleteSelected();
  if (ev.key === "Escape") {
    if (rulerActive) setRulerActive(false);
    else selectItem(null);
  }
});

window.addEventListener("keyup", (ev) => {
  const k = ev.key.toLowerCase();
  if (k === "w" || ev.key === "ArrowUp") fpsKeys.w = false;
  if (k === "s" || ev.key === "ArrowDown") fpsKeys.s = false;
  if (k === "a" || ev.key === "ArrowLeft") fpsKeys.a = false;
  if (k === "d" || ev.key === "ArrowRight") fpsKeys.d = false;
});

function adjustSelectedElevation(delta) {
  const item = getSelectedItem();
  if (!item || item.locked) return;
  item.y = Math.max(0, Math.min(roomData.metrics.ceilingHeight - item.h, item.y + delta));
  const mesh = itemMeshes.get(item.id);
  if (mesh) mesh.position.y = item.y;
  updateInspector();
  updateSelectionVisuals();
  saveCurrentState();
}

function deleteSelected() {
  const item = getSelectedItem();
  if (!item) return;
  const mesh = itemMeshes.get(item.id);
  if (mesh) scene.remove(mesh);
  itemMeshes.delete(item.id);
  items = items.filter((i) => i.id !== item.id);
  selectItem(null);
  renderItemsList();
  saveCurrentState();
}

// --- Toolbar & Inspector UI Bindings ---
document.getElementById("btn-cam-orbit").addEventListener("click", () => setCameraMode("orbit"));
document.getElementById("btn-cam-fps").addEventListener("click", () => setCameraMode("fps"));
document.getElementById("btn-cam-top").addEventListener("click", () => setCameraMode("top"));

document.getElementById("btn-collision").addEventListener("click", (e) => {
  collisionEnabled = !collisionEnabled;
  e.target.classList.toggle("active", collisionEnabled);
  e.target.textContent = `Colisão: ${collisionEnabled ? "ON" : "OFF"}`;
  updateSelectionVisuals();
  updateInspector();
});

document.getElementById("btn-snap").addEventListener("click", (e) => {
  snapEnabled = !snapEnabled;
  e.target.classList.toggle("active", snapEnabled);
  e.target.textContent = `Snap: ${snapEnabled ? "ON" : "OFF"}`;
});

document.getElementById("btn-ruler").addEventListener("click", () => setRulerActive(!rulerActive));
document.getElementById("btn-ruler-clear").addEventListener("click", () => setRulerActive(false));

document.getElementById("btn-door").addEventListener("click", (e) => {
  doorOpen = !doorOpen;
  e.target.classList.toggle("active", doorOpen);
  roomData.doorPivot.rotation.y = doorOpen ? Math.PI * 0.48 : 0;
});

document.getElementById("btn-ceiling").addEventListener("click", (e) => {
  ceilingVisible = !ceilingVisible;
  e.target.classList.toggle("active", ceilingVisible);
  roomData.ceilingMesh.visible = ceilingVisible;
});

document.getElementById("btn-reset").addEventListener("click", () => {
  items = getOriginalLayoutItems(roomData.metrics);
  selectItem(null);
  rebuildAllItems();
  saveCurrentState();
});

document.getElementById("btn-insp-close").addEventListener("click", () => selectItem(null));
document.getElementById("btn-rot-left").addEventListener("click", () => rotateSelected(-90));
document.getElementById("btn-rot-right").addEventListener("click", () => rotateSelected(90));

document.getElementById("btn-lock").addEventListener("click", () => {
  const item = getSelectedItem();
  if (!item) return;
  item.locked = !item.locked;
  updateInspector();
  updateSelectionVisuals();
  renderItemsList();
  saveCurrentState();
});

document.getElementById("btn-duplicate").addEventListener("click", () => {
  const item = getSelectedItem();
  if (!item) return;
  const copy = {
    ...item,
    id: `${item.kind}_${Date.now()}`,
    name: `${item.name} (cópia)`,
    x: roomData.metrics.totalWidth / 2,
    z: roomData.metrics.rightWall / 2,
    locked: false,
  };
  items.push(copy);
  syncItemMesh(copy);
  renderItemsList();
  selectItem(copy.id);
  saveCurrentState();
});

document.getElementById("btn-delete").addEventListener("click", deleteSelected);

// Inspector numeric inputs
function bindInspInput(id, onChange) {
  document.getElementById(id).addEventListener("change", (e) => {
    const item = getSelectedItem();
    if (!item) return;
    const val = parseFloat(e.target.value);
    if (Number.isNaN(val)) return;
    onChange(item, val);
    syncItemMesh(item);
    updateInspector();
    updateSelectionVisuals();
    renderItemsList();
    saveCurrentState();
  });
}

bindInspInput("inp-pos-x", (it, v) => { it.x = v / 100; });
bindInspInput("inp-pos-z", (it, v) => { it.z = v / 100; });
bindInspInput("inp-pos-y", (it, v) => { it.y = Math.max(0, v / 100); });
bindInspInput("inp-rot", (it, v) => { it.rotDeg = ((v % 360) + 360) % 360; });
bindInspInput("inp-size-w", (it, v) => { it.w = Math.max(0.1, v / 100); });
bindInspInput("inp-size-d", (it, v) => { it.d = Math.max(0.1, v / 100); });
bindInspInput("inp-size-h", (it, v) => { it.h = Math.max(0.02, v / 100); });

// Left drawer collapse
document.getElementById("btn-toggle-drawer").addEventListener("click", (e) => {
  const list = document.getElementById("items-list");
  list.classList.toggle("collapsed");
  e.target.textContent = list.classList.contains("collapsed") ? "▸" : "▾";
});

// --- Modals ---
function openModal(id) {
  document.getElementById(id).classList.remove("hidden");
}
function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

document.querySelectorAll(".modal-close").forEach((btn) => {
  btn.addEventListener("click", () => closeModal(btn.dataset.close));
});
document.querySelectorAll(".modal").forEach((modal) => {
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });
});

// Modal: Add Furniture
document.getElementById("btn-add-item").addEventListener("click", () => openModal("modal-add"));
document.querySelectorAll(".catalog-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    const preset = CATALOG_PRESETS[btn.dataset.preset];
    if (!preset) return;
    const m = roomData.metrics;
    const newItem = {
      ...preset,
      id: `${preset.kind}_${Date.now()}`,
      x: m.totalWidth / 2,
      z: m.rightWall / 2,
      y: 0,
      rotDeg: 0,
      locked: false,
    };
    items.push(newItem);
    syncItemMesh(newItem);
    renderItemsList();
    selectItem(newItem.id);
    saveCurrentState();
    closeModal("modal-add");
  });
});

document.getElementById("btn-create-custom").addEventListener("click", () => {
  const m = roomData.metrics;
  const name = document.getElementById("custom-name").value.trim() || "Móvel Novo";
  const w = Math.max(10, parseFloat(document.getElementById("custom-w").value) || 100) / 100;
  const d = Math.max(10, parseFloat(document.getElementById("custom-d").value) || 50) / 100;
  const h = Math.max(5, parseFloat(document.getElementById("custom-h").value) || 80) / 100;
  const color = document.getElementById("custom-color").value || "#8b9bb4";

  const newItem = {
    id: `custom_${Date.now()}`,
    name,
    kind: "cabinet",
    w,
    d,
    h,
    x: m.totalWidth / 2,
    z: m.rightWall / 2,
    y: 0,
    rotDeg: 0,
    color,
    locked: false,
  };
  items.push(newItem);
  syncItemMesh(newItem);
  renderItemsList();
  selectItem(newItem.id);
  saveCurrentState();
  closeModal("modal-add");
});

// Modal: Walls
function populateWallInputs(cfg) {
  document.getElementById("wall-left").value = Math.round(cfg.leftWall * 100);
  document.getElementById("wall-tv").value = Math.round(cfg.tvWall * 100);
  document.getElementById("wall-recuo").value = Math.round(cfg.recuo * 100);
  document.getElementById("wall-mesa").value = Math.round(cfg.mesaWall * 100);
  document.getElementById("wall-door").value = Math.round(cfg.doorWidth * 100);
  document.getElementById("wall-ceil").value = Math.round(cfg.ceilingHeight * 100);
  updateWallsComputedPreview();
}

function readWallInputs() {
  return {
    ...roomConfig,
    leftWall: (parseFloat(document.getElementById("wall-left").value) || 283) / 100,
    tvWall: (parseFloat(document.getElementById("wall-tv").value) || 100) / 100,
    recuo: (parseFloat(document.getElementById("wall-recuo").value) || 17) / 100,
    mesaWall: (parseFloat(document.getElementById("wall-mesa").value) || 290) / 100,
    doorWidth: (parseFloat(document.getElementById("wall-door").value) || 100) / 100,
    ceilingHeight: (parseFloat(document.getElementById("wall-ceil").value) || 265) / 100,
  };
}

function updateWallsComputedPreview() {
  const m = getRoomMetrics(readWallInputs());
  document.getElementById("walls-computed").innerHTML =
    `<b>Fechamento automático do quarto:</b><br>` +
    `• Parede de baixo (total): <b>${m.bottomWall.toFixed(2).replace(".", ",")} m</b> (TV + Mesa + Porta)<br>` +
    `• Parede direita (total): <b>${m.rightWall.toFixed(2).replace(".", ",")} m</b> (Janela + Recuo)`;
}

["wall-left", "wall-tv", "wall-recuo", "wall-mesa", "wall-door", "wall-ceil"].forEach((id) => {
  document.getElementById(id).addEventListener("input", updateWallsComputedPreview);
});

document.getElementById("btn-walls").addEventListener("click", () => {
  populateWallInputs(roomConfig);
  openModal("modal-walls");
});

document.getElementById("btn-walls-default").addEventListener("click", () => {
  populateWallInputs(ROOM_DEFAULTS);
});

document.getElementById("btn-walls-apply").addEventListener("click", () => {
  roomConfig = readWallInputs();
  rebuildRoom();
  updateSelectionVisuals();
  updateInspector();
  saveCurrentState();
  closeModal("modal-walls");
});

// Modal: Saved Layouts
function getSavedLayouts() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_LAYOUTS_KEY) || "[]");
  } catch {
    return [];
  }
}

function renderSavedLayouts() {
  const list = document.getElementById("saved-layouts-list");
  const layouts = getSavedLayouts();
  if (layouts.length === 0) {
    list.innerHTML = `<div class="muted-note">Nenhum layout salvo ainda. Dê um nome acima e clique em "Salvar Atual".</div>`;
    return;
  }
  list.innerHTML = "";
  layouts.forEach((lay, idx) => {
    const row = document.createElement("div");
    row.className = "saved-item";
    row.innerHTML = `
      <div>
        <strong>${lay.name}</strong>
        <div class="muted">${lay.items.length} móveis • ${new Date(lay.savedAt).toLocaleString("pt-BR")}</div>
      </div>
      <div class="saved-item-actions">
        <button class="btn btn-sm btn-accent" data-load="${idx}">Carregar</button>
        <button class="btn btn-sm btn-danger" data-del="${idx}">Excluir</button>
      </div>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll("[data-load]").forEach((b) => {
    b.addEventListener("click", () => {
      const lay = layouts[parseInt(b.dataset.load, 10)];
      if (!lay) return;
      if (lay.roomConfig) {
        roomConfig = { ...ROOM_DEFAULTS, ...lay.roomConfig };
        rebuildRoom();
      }
      items = JSON.parse(JSON.stringify(lay.items));
      selectItem(null);
      rebuildAllItems();
      saveCurrentState();
      closeModal("modal-layouts");
    });
  });

  list.querySelectorAll("[data-del]").forEach((b) => {
    b.addEventListener("click", () => {
      layouts.splice(parseInt(b.dataset.del, 10), 1);
      localStorage.setItem(STORAGE_LAYOUTS_KEY, JSON.stringify(layouts));
      renderSavedLayouts();
    });
  });
}

document.getElementById("btn-layouts").addEventListener("click", () => {
  renderSavedLayouts();
  openModal("modal-layouts");
});

document.getElementById("btn-save-layout").addEventListener("click", () => {
  const input = document.getElementById("layout-name-input");
  const name = input.value.trim() || `Layout ${getSavedLayouts().length + 1}`;
  const layouts = getSavedLayouts();
  layouts.unshift({
    name,
    savedAt: Date.now(),
    roomConfig,
    items,
  });
  localStorage.setItem(STORAGE_LAYOUTS_KEY, JSON.stringify(layouts));
  input.value = "";
  renderSavedLayouts();
});

document.getElementById("btn-export-json").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ roomConfig, items }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "meu-quarto-layout.json";
  a.click();
});

document.getElementById("inp-import-json").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (Array.isArray(data.items)) {
        if (data.roomConfig) {
          roomConfig = { ...ROOM_DEFAULTS, ...data.roomConfig };
          rebuildRoom();
        }
        items = data.items;
        selectItem(null);
        rebuildAllItems();
        saveCurrentState();
        closeModal("modal-layouts");
      }
    } catch (err) {
      alert("Arquivo JSON inválido.");
    }
  };
  reader.readAsText(file);
});

// --- Resize & Animation Loop ---
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let lastTime = performance.now();
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (cameraMode === "fps" && fpsControls.isLocked) {
    const speed = 2.4 * dt;
    const prevX = camera.position.x;
    const prevZ = camera.position.z;

    if (fpsKeys.w) fpsControls.moveForward(speed);
    if (fpsKeys.s) fpsControls.moveForward(-speed);
    if (fpsKeys.a) fpsControls.moveRight(-speed);
    if (fpsKeys.d) fpsControls.moveRight(speed);

    // Clamp player inside room
    const m = roomData.metrics;
    const margin = 0.25;
    if (!isPointInsideRoom(camera.position.x, camera.position.z, m, -margin)) {
      if (isPointInsideRoom(camera.position.x, prevZ, m, -margin)) {
        camera.position.z = prevZ;
      } else if (isPointInsideRoom(prevX, camera.position.z, m, -margin)) {
        camera.position.x = prevX;
      } else {
        camera.position.x = prevX;
        camera.position.z = prevZ;
      }
    }
    camera.position.y = 1.65;
  } else {
    orbitControls.update();
  }

  updateFloatingLabels();
  renderer.render(scene, camera);
}

// Initialize
loadInitialState();
setCameraMode("orbit");
animate();
