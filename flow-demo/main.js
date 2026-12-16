import * as THREE from './vendor/three.module.js';

// ---------------------------------------------------------------------------
// Timeline (seconds). Everything below is a pure function of elapsed time.
// ---------------------------------------------------------------------------
const DURATION = 12;
const T_TILE = 2;      // flat plane -> thick tile, tile starts turning
const T_ORBIT = 5;     // tile stops, camera starts moving
const T_OVERVIEW = 8;  // cut to the overview camera

const NAVY = 0x0b1530;
const ASPECT = 16 / 9;
const DEG = Math.PI / 180;

// Tile
const TILE_SIZE = 2;
const TILE_DEPTH = 0.34;
const TILE_RADIUS = 0.3;
const BEVEL = 0.03;
const TILE_TURN = 20 * DEG;

// Hero camera route: orbits the tile centre from straight-on to three-quarter.
const CAM_RADIUS = 6.2;
const CAM_AZIMUTH = -27 * DEG;
const CAM_ELEVATION = 14 * DEG;

// Fixed overview camera
const OVERVIEW_POS = new THREE.Vector3(7.0, 4.8, 7.65);
const OVERVIEW_TARGET = new THREE.Vector3(-0.9, 0.35, 2.3);

const ORIGIN = new THREE.Vector3(0, 0, 0);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const progress = (t, start, end) => clamp01((t - start) / (end - start));
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

/** Position of the hero camera at route parameter u (0 = front, 1 = three-quarter). */
function routePoint(u, target = new THREE.Vector3()) {
  const az = CAM_AZIMUTH * u;
  const el = CAM_ELEVATION * u;
  return target.set(
    CAM_RADIUS * Math.sin(az) * Math.cos(el),
    CAM_RADIUS * Math.sin(el),
    CAM_RADIUS * Math.cos(az) * Math.cos(el),
  );
}

function roundedSquare(size, radius) {
  const h = size / 2;
  const s = new THREE.Shape();
  s.moveTo(-h + radius, -h);
  s.lineTo(h - radius, -h);
  s.absarc(h - radius, -h + radius, radius, -Math.PI / 2, 0, false);
  s.lineTo(h, h - radius);
  s.absarc(h - radius, h - radius, radius, 0, Math.PI / 2, false);
  s.lineTo(-h + radius, h);
  s.absarc(-h + radius, h - radius, radius, Math.PI / 2, Math.PI, false);
  s.lineTo(-h, -h + radius);
  s.absarc(-h + radius, -h + radius, radius, Math.PI, Math.PI * 1.5, false);
  return s;
}

// ---------------------------------------------------------------------------
// Renderer, scene, cameras
// ---------------------------------------------------------------------------
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setClearColor(NAVY, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(NAVY);

const heroCamera = new THREE.PerspectiveCamera(35, ASPECT, 0.1, 100);
const overviewCamera = new THREE.PerspectiveCamera(35, ASPECT, 0.1, 100);
overviewCamera.position.copy(OVERVIEW_POS);
overviewCamera.lookAt(OVERVIEW_TARGET);

// ---------------------------------------------------------------------------
// Lighting – fixed for the whole sequence
// ---------------------------------------------------------------------------
scene.add(new THREE.AmbientLight(0xffffff, 0.45));

const keyLight = new THREE.DirectionalLight(0xffffff, 2.5);
keyLight.position.set(2.5, 4, 7);
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x8fb4ff, 1.1);
rimLight.position.set(-6, 2.5, -3);
scene.add(rimLight);

// ---------------------------------------------------------------------------
// Artwork
// ---------------------------------------------------------------------------
const iconTexture = new THREE.TextureLoader().load('./flow-icon.png');
iconTexture.colorSpace = THREE.SRGBColorSpace;
iconTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

// ---------------------------------------------------------------------------
// Tile group: thick tile body, icon on its front face, and the flat opening plane
// ---------------------------------------------------------------------------
const tile = new THREE.Group();
scene.add(tile);

const FRONT_Z = TILE_DEPTH / 2;
const faceShape = roundedSquare(TILE_SIZE - 2 * BEVEL, TILE_RADIUS - BEVEL);

const bodyGeometry = new THREE.ExtrudeGeometry(faceShape, {
  depth: TILE_DEPTH - 2 * BEVEL,
  bevelEnabled: true,
  bevelThickness: BEVEL,
  bevelSize: BEVEL,
  bevelSegments: 4,
  curveSegments: 24,
});
bodyGeometry.translate(0, 0, -(TILE_DEPTH - 2 * BEVEL) / 2);

const bodyMaterial = new THREE.MeshStandardMaterial({
  color: 0xf4f6f8,
  roughness: 0.62,
  metalness: 0,
  transparent: true,
  opacity: 0,
});
const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
body.renderOrder = 0;
tile.add(body);

// Icon on the front face. UVs are remapped so the artwork spans the full
// TILE_SIZE square, i.e. it is never stretched.
const faceGeometry = new THREE.ShapeGeometry(faceShape, 24);
{
  const pos = faceGeometry.attributes.position;
  const uv = faceGeometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / TILE_SIZE + 0.5, pos.getY(i) / TILE_SIZE + 0.5);
  }
}
const faceMaterial = new THREE.MeshStandardMaterial({
  map: iconTexture,
  roughness: 0.62,
  metalness: 0,
  transparent: true,
  opacity: 0,
});
const face = new THREE.Mesh(faceGeometry, faceMaterial);
face.position.z = FRONT_Z + 0.001;
face.renderOrder = 1;
tile.add(face);

// Opening: a thin, flat square plane carrying the same artwork.
const planeMaterial = new THREE.MeshStandardMaterial({
  map: iconTexture,
  roughness: 0.62,
  metalness: 0,
  transparent: true,
  opacity: 1,
  depthWrite: false,
});
const flatPlane = new THREE.Mesh(new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE), planeMaterial);
flatPlane.position.z = FRONT_Z + 0.002;
flatPlane.renderOrder = 2;
tile.add(flatPlane);

// ---------------------------------------------------------------------------
// Overview extras: camera route, camera marker, sight line
// ---------------------------------------------------------------------------
const overview = new THREE.Group();
overview.visible = false;
scene.add(overview);

const ROUTE_SEGMENTS = 120;
const ROUTE_RADIAL = 8;
const routeCurve = new THREE.CatmullRomCurve3(
  Array.from({ length: 33 }, (_, i) => routePoint(i / 32)),
);
const routeGeometry = new THREE.TubeGeometry(routeCurve, ROUTE_SEGMENTS, 0.022, ROUTE_RADIAL, false);
const route = new THREE.Mesh(routeGeometry, new THREE.MeshBasicMaterial({ color: 0x35d6b4 }));
overview.add(route);

// Small dots marking where the route starts and ends.
const dotGeometry = new THREE.SphereGeometry(0.06, 16, 12);
const dotMaterial = new THREE.MeshBasicMaterial({ color: 0x35d6b4 });
const startDot = new THREE.Mesh(dotGeometry, dotMaterial);
startDot.position.copy(routePoint(0));
const endDot = new THREE.Mesh(dotGeometry, dotMaterial);
endDot.position.copy(routePoint(1));
overview.add(startDot, endDot);

// Camera-shaped marker. Its lens points along local +Z, which is the axis
// Object3D.lookAt() aims at the target.
const marker = new THREE.Group();
{
  const markerMaterial = new THREE.MeshStandardMaterial({ color: 0xe9eef7, roughness: 0.55 });
  const lensMaterial = new THREE.MeshStandardMaterial({ color: 0x1b2747, roughness: 0.4 });

  const bodyBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 0.24), markerMaterial);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.16, 24), markerMaterial);
  lens.rotation.x = Math.PI / 2;
  lens.position.z = 0.2;
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.095, 24), lensMaterial);
  glass.position.z = 0.282;
  const finder = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.14), markerMaterial);
  finder.position.set(-0.1, 0.185, 0);
  marker.add(bodyBox, lens, glass, finder);
}
overview.add(marker);

// Thin line from the marker's lens to the tile centre (unit cylinder along +Z).
const sightGeometry = new THREE.CylinderGeometry(0.008, 0.008, 1, 8);
sightGeometry.rotateX(Math.PI / 2);
sightGeometry.translate(0, 0, 0.5);
const sightLine = new THREE.Mesh(
  sightGeometry,
  new THREE.MeshBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0.75 }),
);
overview.add(sightLine);

// ---------------------------------------------------------------------------
// Sequence
// ---------------------------------------------------------------------------
const tmp = new THREE.Vector3();

function update(t) {
  // 2–5 s: plane crossfades into the thick tile while the tile turns ~25°.
  const tileIn = easeInOut(progress(t, T_TILE, T_TILE + 1.3));
  const planeOut = easeInOut(progress(t, T_TILE + 0.5, T_TILE + 2.0));
  bodyMaterial.opacity = tileIn;
  faceMaterial.opacity = tileIn;
  body.visible = face.visible = tileIn > 0;
  planeMaterial.opacity = 1 - planeOut;
  flatPlane.visible = planeOut < 1;

  tile.rotation.y = TILE_TURN * easeInOut(progress(t, T_TILE, T_ORBIT));

  // 5–8 s: hero camera travels to the three-quarter view, always aimed at the tile.
  const u = easeInOut(progress(t, T_ORBIT, T_OVERVIEW));
  routePoint(u, heroCamera.position);
  heroCamera.lookAt(ORIGIN);

  // 8–12 s: overview with route reveal and travelling camera marker.
  const inOverview = t >= T_OVERVIEW;
  overview.visible = inOverview;
  if (inOverview) {
    const reveal = easeInOut(progress(t, T_OVERVIEW + 0.3, T_OVERVIEW + 1.5));
    routeGeometry.setDrawRange(0, Math.floor(reveal * ROUTE_SEGMENTS) * ROUTE_RADIAL * 6);
    endDot.visible = reveal >= 1;

    const pop = easeOut(progress(t, T_OVERVIEW + 0.2, T_OVERVIEW + 0.7));
    startDot.scale.setScalar(pop);

    const travel = easeInOut(progress(t, T_OVERVIEW + 1.5, T_OVERVIEW + 3.6));
    routePoint(travel, marker.position);
    marker.lookAt(ORIGIN);
    marker.scale.setScalar(Math.max(pop, 1e-4));

    // Sight line: from just in front of the lens to the tile centre.
    const distance = marker.position.length();
    tmp.copy(marker.position).multiplyScalar((distance - 0.3) / distance);
    sightLine.position.copy(tmp);
    sightLine.lookAt(ORIGIN);
    sightLine.scale.set(1, 1, Math.max(tmp.length() * pop, 1e-4));
  }

  return inOverview ? overviewCamera : heroCamera;
}

// ---------------------------------------------------------------------------
// Sizing: canvas CSS box is 16:9; match the drawing buffer to it.
// ---------------------------------------------------------------------------
function resize() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height, false);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Clock: elapsed time drives everything; Space restarts.
// ---------------------------------------------------------------------------
let startTime = performance.now();

window.addEventListener('keydown', (event) => {
  if (event.code === 'Space') {
    event.preventDefault();
    startTime = performance.now();
  }
});

renderer.setAnimationLoop((now) => {
  const elapsed = Math.min(Math.max(now - startTime, 0) / 1000, DURATION);
  renderer.render(scene, update(elapsed));
});
