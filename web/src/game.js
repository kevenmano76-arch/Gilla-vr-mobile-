import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import * as CANNON from 'cannon-es';
import { combineAnalogInputs, isGroundLevel } from './physics.js';

const PLAYER_HEIGHT = 1.8;
const EYE_HEIGHT = 1.55;
const WALK_SPEED = 4.6;
const OWNER_SPEED = 6;
// The supplied GLB faces +Z; a three.js camera faces -Z at yaw zero.
const AVATAR_YAW_OFFSET = Math.PI;
const HAND_RADIUS = 0.105;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const FINGER_BONES = {
  L: [
    ['index1_L_010', 'index2_L_011', 'index3_L_012'],
    ['pinkie1_L_013', 'pinkie2_L_014', 'pinkie3_L_015'],
    ['thumb1_L_016', 'thumb2_L_017', 'thumb3_L_018'],
  ],
  R: [
    ['index1_R_023', 'index2_R_024', 'index3_R_025'],
    ['pinkie1_R_026', 'pinkie2_R_027', 'pinkie3_R_028'],
    ['thumb1_R_029', 'thumb2_R_030', 'thumb3_R_031'],
  ],
};
const HAND_BONES = {
  L: ['hand_L_09', ...FINGER_BONES.L.flat()],
  R: ['hand_R_022', ...FINGER_BONES.R.flat()],
};
// The arms are extracted from the same skinned GLB as the hands. Keeping
// upper/lower-arm geometry separate avoids hiding the player's model in first
// person while still showing real arms during two-hand movement.
const ARM_BONES = {
  L: ['upperarm_L_07', 'lowerarm_L_08'],
  R: ['upperarm_R_020', 'lowerarm_R_021'],
};

function vec3(value) {
  return new CANNON.Vec3(Number(value?.x) || 0, Number(value?.y) || 0, Number(value?.z) || 0);
}

function cannonToThree(value) {
  return new THREE.Vector3(value.x, value.y, value.z);
}

function threeToCannon(value) {
  return new CANNON.Vec3(value.x, value.y, value.z);
}

function damp(current, target, lambda, delta) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * delta));
}

function dampAngle(current, target, lambda, delta) {
  const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + difference * (1 - Math.exp(-lambda * delta));
}

function safeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function readAttribute(attribute, index, component) {
  if (component === 0) return attribute.getX(index);
  if (component === 1) return attribute.getY(index);
  if (component === 2) return attribute.getZ(index);
  return attribute.getW(index);
}

function copyAttribute(attribute, oldIndices, name) {
  const itemSize = attribute.itemSize;
  const Type = name === 'skinIndex' ? Uint16Array : Float32Array;
  const array = new Type(oldIndices.length * itemSize);
  for (let output = 0; output < oldIndices.length; output += 1) {
    const input = oldIndices[output];
    for (let component = 0; component < itemSize; component += 1) {
      array[output * itemSize + component] = readAttribute(attribute, input, component);
    }
  }
  return new THREE.BufferAttribute(array, itemSize, attribute.normalized);
}

/**
 * Cuts the original skinned GLB geometry to the triangles influenced by a hand.
 * This keeps the user's mesh, UVs, skin weights and bones instead of replacing
 * the hands with generic spheres.
 */
export function extractHandGeometry(sourceMesh, handBoneNames) {
  const geometry = sourceMesh?.geometry;
  const position = geometry?.attributes?.position;
  const skinIndex = geometry?.attributes?.skinIndex;
  const skinWeight = geometry?.attributes?.skinWeight;
  if (!position || !skinIndex || !skinWeight || !sourceMesh.skeleton) return null;
  const boneIndices = new Set();
  sourceMesh.skeleton.bones.forEach((bone, index) => {
    if (handBoneNames.includes(bone.name)) boneIndices.add(index);
  });
  if (!boneIndices.size) return null;

  const index = geometry.index?.array;
  const triangleCount = Math.floor((index ? index.length : position.count) / 3);
  const used = new Set();
  const vertexBelongsToHand = (vertex) => {
    for (let component = 0; component < 4; component += 1) {
      const bone = readAttribute(skinIndex, vertex, component);
      const weight = readAttribute(skinWeight, vertex, component);
      if (boneIndices.has(bone) && weight > 0.04) return true;
    }
    return false;
  };

  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const vertices = [0, 1, 2].map((corner) => index ? index[triangle * 3 + corner] : triangle * 3 + corner);
    if (vertices.some(vertexBelongsToHand)) vertices.forEach((vertex) => used.add(vertex));
  }
  if (!used.size) return null;

  const oldIndices = [...used];
  const remap = new Map(oldIndices.map((oldIndex, newIndex) => [oldIndex, newIndex]));
  const indices = [];
  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const vertices = [0, 1, 2].map((corner) => index ? index[triangle * 3 + corner] : triangle * 3 + corner);
    if (vertices.every((vertex) => used.has(vertex))) {
      vertices.forEach((vertex) => indices.push(remap.get(vertex)));
    }
  }
  if (!indices.length) return null;

  const result = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    result.setAttribute(name, copyAttribute(attribute, oldIndices, name));
  }
  result.setIndex(indices.length > 65535 ? new THREE.Uint32BufferAttribute(indices, 1) : new THREE.Uint16BufferAttribute(indices, 1));
  result.computeBoundingSphere();
  return result;
}

function aimBone(bone, target) {
  const child = bone?.children?.find((item) => item.isBone);
  if (!child) return;
  bone.updateWorldMatrix(true, false);
  child.updateWorldMatrix(true, false);
  const origin = bone.getWorldPosition(new THREE.Vector3());
  const current = child.getWorldPosition(new THREE.Vector3()).sub(origin);
  const desired = target.clone().sub(origin);
  if (current.lengthSq() < 0.000001 || desired.lengthSq() < 0.000001) return;
  current.normalize();
  desired.normalize();
  const delta = new THREE.Quaternion().setFromUnitVectors(current, desired);
  const worldRotation = bone.getWorldQuaternion(new THREE.Quaternion());
  const newWorldRotation = delta.multiply(worldRotation);
  const parentRotation = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(parentRotation.multiply(newWorldRotation));
  bone.updateMatrixWorld(true);
}

function solveArm(bones, side, target, wrapper) {
  const upper = bones[side === 'L' ? 'upperarm_L_07' : 'upperarm_R_020'];
  const lower = bones[side === 'L' ? 'lowerarm_L_08' : 'lowerarm_R_021'];
  if (!upper || !lower) return;
  const shoulder = upper.getWorldPosition(new THREE.Vector3());
  const elbow = lower.getWorldPosition(new THREE.Vector3());
  const firstLength = Math.max(0.05, shoulder.distanceTo(elbow));
  const secondLength = Math.max(0.05, elbow.distanceTo(lower.children.find((item) => item.isBone)?.getWorldPosition(new THREE.Vector3()) || target));
  const direction = target.clone().sub(shoulder);
  const distance = THREE.MathUtils.clamp(direction.length(), 0.08, firstLength + secondLength - 0.005);
  if (direction.lengthSq() < 0.000001) return;
  direction.normalize();
  const along = (firstLength * firstLength - secondLength * secondLength + distance * distance) / (2 * distance);
  const height = Math.sqrt(Math.max(0, firstLength * firstLength - along * along));
  const pole = new THREE.Vector3(side === 'L' ? -1 : 1, -0.8, 0).applyQuaternion(wrapper.quaternion);
  const perpendicular = pole.sub(direction.clone().multiplyScalar(pole.dot(direction)));
  if (perpendicular.lengthSq() < 0.0001) perpendicular.crossVectors(direction, UP);
  perpendicular.normalize();
  const elbowTarget = shoulder.clone().add(direction.clone().multiplyScalar(along)).add(perpendicular.multiplyScalar(height));
  aimBone(upper, elbowTarget);
  aimBone(lower, target);
}

function makeLabel(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  context.fillStyle = 'rgba(8, 14, 24, .82)';
  if (typeof context.roundRect === 'function') {
    context.beginPath();
    context.roundRect(2, 2, 252, 60, 14);
    context.fill();
  } else {
    context.fillRect(2, 2, 252, 60);
  }
  context.fillStyle = '#eaf4ff';
  context.font = 'bold 25px system-ui';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(String(text || 'Jogador').slice(0, 18), 128, 33);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(1.25, 0.31, 1);
  sprite.position.y = 2.12;
  return sprite;
}

function createPcMarker() {
  const material = new THREE.SpriteMaterial({
    color: 0x8bd3ff,
    transparent: true,
    depthTest: false,
  });
  // A canvas sprite keeps the marker in the 3D world. The fallback colour is
  // useful in non-DOM physics tests, where there is no canvas 2D context.
  if (globalThis.document?.createElement) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = 'rgba(8, 20, 34, .94)';
      if (typeof context.roundRect === 'function') {
        context.beginPath();
        context.roundRect(3, 3, 506, 122, 24);
        context.fill();
      } else {
        context.fillRect(3, 3, 506, 122);
      }
      context.strokeStyle = '#8bd3ff';
      context.lineWidth = 5;
      context.strokeRect(5, 5, 502, 118);
      context.fillStyle = '#eaf7ff';
      context.font = 'bold 48px system-ui';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText('USAR PC', 256, 65);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      material.map = texture;
      material.color.set(0xffffff);
      material.needsUpdate = true;
    }
  }
  const marker = new THREE.Sprite(material);
  marker.name = 'PC_world_marker';
  marker.scale.set(1.5, 0.375, 1);
  marker.renderOrder = 30;
  marker.userData.isPCMarker = true;
  return marker;
}

function createFallbackHand(side, color) {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.72 });
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.18), material);
  palm.position.z = -0.03;
  group.add(palm);
  for (let finger = 0; finger < 3; finger += 1) {
    const segment = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.075, 3, 6), material);
    segment.rotation.x = Math.PI / 2;
    segment.position.set((finger - 1) * 0.047, 0, -0.16);
    group.add(segment);
  }
  group.userData.side = side;
  return group;
}

export class GillaGame {
  constructor({ canvas, network, settings, callbacks = {} }) {
    this.canvas = canvas;
    this.network = network;
    this.settings = settings;
    this.callbacks = callbacks;
    this.ready = false;
    this.menuOpen = false;
    this.mode = settings.mode;
    this.playerId = null;
    this.serverCode = '';
    this.remotePlayers = new Map();
    this.hands = {};
    this.keys = new Set();
    this.moveInput = { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } };
    this.yaw = 0;
    this.pitch = 0;
    this.avatarYaw = AVATAR_YAW_OFFSET;
    this.keyboardMove = { x: 0, y: 0 };
    // Kept as read-only diagnostics for older integrations. Ground contact no
    // longer creates a player impulse in 1.3.
    this.lastHandImpulse = null;
    this.handPushCount = 0;
    this.ownerMode = Boolean(settings.ownerMode);
    this.ownerInitialized = false;
    this.ownerYaw = 0;
    this.ownerPitch = 0;
    this.ownerCameraPosition = new THREE.Vector3();
    this.ownerVelocity = new THREE.Vector3();
    this.ownerReturnPosition = new THREE.Vector3();
    this.ownerReturnYaw = 0;
    this.ownerReturnPitch = 0;
    this.pcNear = false;
    this.spawnGroundY = 0;
    this.lastNetworkSend = 0;
    this.elapsed = 0;
    this.startedAt = Date.now();
    this.colliders = [];
    this.collisionMeshes = [];
    this.fingerState = { L: { 1: 0, 2: 0, 3: 0 }, R: { 1: 0, 2: 0, 3: 0 } };
    this._boundAnimate = this.animate.bind(this);
    this._boundResize = this.resize.bind(this);
  }

  async init() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      // The photo action renders synchronously before reading the canvas. Keep
      // the drawing buffer as well so Android WebView captures are reliable.
      preserveDrawingBuffer: true,
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x111824);
    this.scene.fog = new THREE.Fog(0x111824, 18, 55);
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.045, 150);
    this.camera.rotation.order = 'YXZ';
    this.hemisphereLight = new THREE.HemisphereLight(0xc9dcff, 0x27202b, 1.5);
    this.scene.add(this.hemisphereLight);
    this.sunLight = new THREE.DirectionalLight(0xffe4c4, 2.1);
    this.sunLight.position.set(4, 10, 3);
    this.scene.add(this.sunLight);
    this.fillLight = new THREE.DirectionalLight(0x8bbcff, 0.65);
    this.fillLight.position.set(-5, 4, -4);
    this.scene.add(this.fillLight);
    this.applyBrightness();

    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.solver.iterations = 12;
    // The player is velocity-controlled; contact friction otherwise cancels
    // most of the analog input on the lobby's overlapping floor meshes.
    this.world.defaultContactMaterial.friction = 0;
    this.world.defaultContactMaterial.restitution = 0;

    const loader = new GLTFLoader();
    this.callbacks.onLoading?.('Carregando o personagem enviado…');
    const characterPromise = loader.loadAsync('./models/Gilla_Player.glb');
    this.callbacks.onLoading?.('Carregando o lobby enviado…');
    const lobbyPromise = loader.loadAsync('./models/Gilla_Map_ModeLobby.glb');
    const [character, lobby] = await Promise.all([characterPromise, lobbyPromise]);
    this.characterTemplate = character.scene;
    this.lobby = lobby.scene;
    this.scene.add(this.lobby);
    this.prepareLobby();
    this.buildColliders();
    this.respawnPoint = this.findSafeRespawn();
    this.createPlayer();
    this.createLocalAvatar();
    this.createHands();
    this.setOwnerMode(Boolean(this.settings.ownerMode), { respawn: false });
    this.bindNetwork();
    this.resize();
    globalThis.addEventListener('resize', this._boundResize);
    this.ready = true;
    this.callbacks.onReady?.(this.getDebugState());
    this.callbacks.onLoading?.('');
    this.animate();
    return this;
  }

  applyBrightness() {
    const brightness = THREE.MathUtils.clamp(Number(this.settings.brightness) || 1, 0.5, 2);
    if (this.renderer) this.renderer.toneMappingExposure = 1.05 * brightness;
    if (this.hemisphereLight) this.hemisphereLight.intensity = 1.5 * brightness;
    if (this.sunLight) this.sunLight.intensity = 2.1 * brightness;
    if (this.fillLight) this.fillLight.intensity = 0.65 * brightness;
  }

  prepareLobby() {
    this.lobby.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(this.lobby);
    const size = box.getSize(new THREE.Vector3());
    const horizontal = Math.max(size.x, size.z);
    const scale = horizontal > 0.001 ? Math.min(24 / horizontal, 7 / Math.max(size.y, 0.001)) : 1;
    this.lobby.scale.multiplyScalar(scale);
    this.lobby.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(this.lobby);
    const center = box.getCenter(new THREE.Vector3());
    this.lobby.position.x -= center.x;
    this.lobby.position.z -= center.z;
    this.lobby.position.y -= box.min.y;
    this.lobby.updateMatrixWorld(true);
    this.lobbyBounds = new THREE.Box3().setFromObject(this.lobby);
    this.lobby.traverse((object) => {
      // Computer can be a group in some exports of the supplied GLB.
      if (object.name === 'Computer' && !this.computer) this.computer = object;
      if (!object.isMesh) return;
      this.collisionMeshes.push(object);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!material) continue;
        material.side = THREE.DoubleSide;
        material.needsUpdate = true;
      }
    });
    if (this.computer) {
      this.computer.updateWorldMatrix(true, true);
      this.computerBox = new THREE.Box3().setFromObject(this.computer);
      this.computerPosition = this.computerBox.getCenter(new THREE.Vector3());
    } else {
      this.computerBox = null;
      this.computerPosition = new THREE.Vector3(0, 1, -5);
    }
    if (this.scene && !this.pcMarker) {
      this.pcMarker = createPcMarker();
      const computerHeight = this.computerBox
        ? this.computerBox.getSize(new THREE.Vector3()).y
        : 1;
      this.pcMarker.position.copy(this.computerPosition).add(
        new THREE.Vector3(0, Math.max(0.75, computerHeight * 0.5 + 0.35), 0),
      );
      this.pcMarkerBasePosition = this.pcMarker.position.clone();
      this.scene.add(this.pcMarker);
    }
  }

  buildColliders() {
    const skip = /screen|label|keycap|glass|glow|light|lamp|halo|strip|font/i;
    this.colliders = [];
    this.collisionMeshes = [];
    this.lobby.updateMatrixWorld(true);
    this.lobby.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position || skip.test(mesh.name)) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (materials.some((material) => material?.transparent && material.opacity < 0.35)) return;
      mesh.updateWorldMatrix(true, false);
      const worldBox = new THREE.Box3().setFromObject(mesh);
      const worldSize = worldBox.getSize(new THREE.Vector3());
      const position = mesh.geometry.attributes.position;
      this.collisionMeshes.push(mesh);

      // A bounding box around a wall/floor mesh can cover the whole lobby and
      // make the player collide with empty space. Use the actual triangles for
      // large architectural meshes; small props can remain inexpensive boxes.
      const architectural = position.count > 32 &&
        (worldSize.x > 1.5 || worldSize.y > 1.5 || worldSize.z > 1.5);
      let body = null;
      let usedTrimesh = false;
      if (architectural && position.count < 32768) {
        const vertices = [];
        const vertex = new THREE.Vector3();
        for (let index = 0; index < position.count; index += 1) {
          vertex.set(position.getX(index), position.getY(index), position.getZ(index)).applyMatrix4(mesh.matrixWorld);
          // cannon-es Trimesh expects a flat numeric array, not Vec3 objects.
          vertices.push(vertex.x, vertex.y, vertex.z);
        }
        const indices = mesh.geometry.index
          ? Array.from(mesh.geometry.index.array)
          : Array.from({ length: position.count }, (_, index) => index);
        if (indices.length >= 3) {
          body = new CANNON.Body({ mass: 0, shape: new CANNON.Trimesh(vertices, indices) });
          usedTrimesh = true;
        }
      }
      if (!body) {
        mesh.geometry.computeBoundingBox();
        const localBox = mesh.geometry.boundingBox;
        if (!localBox) return;
        const center = localBox.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
        const scale = mesh.getWorldScale(new THREE.Vector3());
        const half = localBox.getSize(new THREE.Vector3()).multiply(scale).multiplyScalar(0.5);
        half.set(Math.abs(half.x), Math.abs(half.y), Math.abs(half.z));
        half.x = Math.max(0.012, half.x);
        half.y = Math.max(0.012, half.y);
        half.z = Math.max(0.012, half.z);
        const rotation = mesh.getWorldQuaternion(new THREE.Quaternion());
        body = new CANNON.Body({
          mass: 0,
          shape: new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)),
          position: threeToCannon(center),
        });
        body.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      }
      body.collisionFilterGroup = 1;
      body.collisionFilterMask = 2 | 4;
      body.gillaSurface = worldBox.max.y <= this.lobbyBounds.min.y + 0.35 &&
        (worldSize.x > 2 || worldSize.z > 2) ? 'floor' : 'world';
      this.world.addBody(body);
      this.colliders.push({ body, mesh, box: worldBox, trimesh: usedTrimesh });
    });
    // A safety floor prevents a fall through a gap in the decorative mesh.
    const groundY = this.lobbyBounds.min.y;
    const floor = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(35, 0.1, 35)),
      position: new CANNON.Vec3(0, groundY - 0.12, 0),
    });
    floor.collisionFilterGroup = 1;
    floor.collisionFilterMask = 2 | 4;
    floor.gillaSurface = 'floor';
    this.world.addBody(floor);
    this.colliders.push({ body: floor, mesh: null, box: new THREE.Box3(), trimesh: false });
  }

  findSafeRespawn() {
    const raycaster = new THREE.Raycaster();
    const groundY = this.lobbyBounds.min.y;
    this.spawnGroundY = groundY;
    const center = this.lobbyBounds.getCenter(new THREE.Vector3());
    center.y = groundY;
    const fallback = new THREE.Vector3(center.x, groundY + 0.08, center.z);
    let firstFloorCandidate = null;
    // Start below the roof. A ray from above the whole map can otherwise
    // select the top of a ceiling as a perfectly valid-looking spawn.
    const originY = Math.min(this.lobbyBounds.max.y - 0.2, groundY + 2.1);
    for (const radius of [0, 1, 2, 3, 4, 5, 6]) {
      for (let step = 0; step < 24; step += 1) {
        if (radius === 0 && step > 0) continue;
        const angle = (Math.PI * 2 * step) / 24;
        const x = center.x + Math.cos(angle) * radius;
        const z = center.z + Math.sin(angle) * radius;
        raycaster.set(new THREE.Vector3(x, originY, z), DOWN);
        raycaster.far = Math.max(0.5, originY - groundY + 1);
        const hits = raycaster.intersectObjects(this.collisionMeshes, false);
        const floorHit = hits.find((hit) => {
          if (!hit.face) return false;
          const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
          return normal.y > 0.45 && isGroundLevel(hit.point.y, groundY);
        });
        if (!floorHit) continue;
        const candidate = new THREE.Vector3(x, floorHit.point.y + 0.04, z);
        if (!firstFloorCandidate) firstFloorCandidate = candidate;
        if (this.isSpawnClear(candidate)) return candidate;
      }
    }
    // Never fall back to the roof, even if an unusual map has no clear point.
    if (firstFloorCandidate && this.isSpawnClear(firstFloorCandidate)) return firstFloorCandidate;
    this.spawnWarning = true;
    return fallback;
  }

  isSpawnClear(point) {
    const groundY = this.lobbyBounds.min.y;
    if (point.x < this.lobbyBounds.min.x + 0.35 || point.x > this.lobbyBounds.max.x - 0.35 ||
        point.z < this.lobbyBounds.min.z + 0.35 || point.z > this.lobbyBounds.max.z - 0.35) return false;
    if (this.computerPosition && point.distanceTo(this.computerPosition) < 1.1) return false;
    const raycaster = new THREE.Raycaster();
    // Check the capsule with rays instead of a mesh's giant AABB. This works
    // for doorways and for the lobby's multi-part wall/floor meshes.
    raycaster.set(point.clone().add(new THREE.Vector3(0, 0.18, 0)), UP);
    raycaster.far = 1.55;
    const overhead = raycaster.intersectObjects(this.collisionMeshes, false);
    if (overhead.some((hit) => hit.distance > 0.035 && hit.distance < 1.5)) return false;
    for (const height of [0.25, 0.75, 1.25]) {
      for (let step = 0; step < 8; step += 1) {
        const angle = (Math.PI * 2 * step) / 8;
        const direction = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
        raycaster.set(point.clone().add(new THREE.Vector3(0, height, 0)), direction);
        raycaster.far = 0.38;
        const hits = raycaster.intersectObjects(this.collisionMeshes, false);
        if (hits.some((hit) => hit.distance > 0.025 && hit.distance < 0.36)) return false;
      }
    }
    return true;
  }

  createPlayer() {
    const body = new CANNON.Body({ mass: 70, position: threeToCannon(this.respawnPoint) });
    for (const y of [0.3, 0.8, 1.3]) {
      body.addShape(new CANNON.Sphere(0.3), new CANNON.Vec3(0, y, 0));
    }
    body.fixedRotation = true;
    body.linearDamping = 0.82;
    body.angularDamping = 1;
    body.collisionFilterGroup = 2;
    body.collisionFilterMask = 1;
    body.updateMassProperties();
    this.world.addBody(body);
    this.playerBody = body;
    this.updateCamera();
  }

  normalizeAvatar(model) {
    model.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const scale = PLAYER_HEIGHT / Math.max(0.001, size.y);
    model.scale.multiplyScalar(scale);
    model.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;
    model.updateMatrixWorld(true);
  }

  makeAvatar(template, { local = false } = {}) {
    const wrapper = new THREE.Group();
    const model = cloneSkeleton(template);
    wrapper.add(model);
    this.normalizeAvatar(model);
    this.scene.add(wrapper);
    const avatar = { wrapper, model, local, bones: {}, baseRotations: new Map(), mouth: null };
    model.traverse((object) => {
      if (object.isBone) {
        avatar.bones[object.name] = object;
        avatar.baseRotations.set(object, object.quaternion.clone());
      }
      if (object.isMesh) {
        object.frustumCulled = false;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        object.material = Array.isArray(object.material)
          ? materials.map((material) => material.clone())
          : materials[0]?.clone();
      }
    });
    return avatar;
  }

  createLocalAvatar() {
    this.localAvatar = this.makeAvatar(this.characterTemplate, { local: true });
    this.localAvatar.wrapper.position.copy(this.respawnPoint);
    this.localAvatar.wrapper.rotation.y = this.avatarYaw;
    this.localAvatar.originalMeshes = [];
    this.localHandMeshes = [];
    this.localArmMeshes = [];
    const clonedMeshes = new Map();
    this.localAvatar.model.traverse((object) => {
      if (object.isSkinnedMesh) clonedMeshes.set(object.name, object);
    });
    const addExtractedMesh = (source, cloned, side, kind, bones) => {
      const geometry = extractHandGeometry(source, bones);
      if (!geometry) return null;
      const material = Array.isArray(cloned.material) ? cloned.material[0].clone() : cloned.material.clone();
      material.color?.set(this.settings.color);
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.name = `Gilla_${side}_${kind}_from_user_GLB`;
      mesh.position.copy(cloned.position);
      mesh.quaternion.copy(cloned.quaternion);
      mesh.scale.copy(cloned.scale);
      mesh.frustumCulled = false;
      mesh.bindMode = cloned.bindMode;
      mesh.bind(cloned.skeleton, cloned.bindMatrix);
      cloned.parent.add(mesh);
      return { side, mesh };
    };
    this.characterTemplate.traverse((source) => {
      if (!source.isSkinnedMesh) return;
      const cloned = clonedMeshes.get(source.name);
      if (!cloned) return;
      this.localAvatar.originalMeshes.push(cloned);
      for (const side of ['L', 'R']) {
        const hand = addExtractedMesh(source, cloned, side, 'hand', HAND_BONES[side]);
        if (hand) this.localHandMeshes.push(hand);
        const arm = addExtractedMesh(source, cloned, side, 'arm', ARM_BONES[side]);
        if (arm) this.localArmMeshes.push(arm);
      }
      cloned.visible = false;
    });
    // Never replace the supplied character with a placeholder. If a future GLB
    // lacks usable weights, retain its original skinned meshes instead.
    this.localAvatar.hasExtractedMeshes = this.localHandMeshes.length >= 2 && this.localArmMeshes.length >= 2;
    if (!this.localAvatar.hasExtractedMeshes) {
      for (const cloned of clonedMeshes.values()) cloned.visible = true;
    }
    this.setColor(this.settings.color);
    this.updateHandVisibility();
  }

  createHands() {
    for (const side of ['left', 'right']) {
      const offset = side === 'left' ? -0.35 : 0.35;
      const position = this.respawnPoint.clone().add(new THREE.Vector3(offset, 1.0, -0.65));
      const body = new CANNON.Body({
        mass: 0.35,
        shape: new CANNON.Sphere(HAND_RADIUS),
        position: threeToCannon(position),
      });
      body.fixedRotation = true;
      body.linearDamping = 0.25;
      body.collisionFilterGroup = 4;
      body.collisionFilterMask = 1;
      body.collisionResponse = this.mode === 'two' && !this.ownerMode;
      body.updateMassProperties();
      this.world.addBody(body);
      const hand = {
        body,
        previous: cannonToThree(body.position),
        stick: { x: 0, y: 0 },
        fallback: null,
        groundContact: false,
      };
      this.hands[side] = hand;
    }
    this.updateHandVisibility();
  }

  bindNetwork() {
    this.network.handlers = {
      ...this.network.handlers,
      onStatus: (message) => this.callbacks.onStatus?.(message),
      onWelcome: (message) => this.onWelcome(message),
      onPlayerJoined: (player) => this.ensureRemotePlayer(player.id, player),
      onPlayerLeft: (id) => this.removeRemotePlayer(id),
      onState: (message) => this.ensureRemotePlayer(message.playerId, { id: message.playerId }, message.state),
      onChat: (message) => this.callbacks.onChat?.(message),
      onVoice: (message) => this.onVoice(message),
      onAudio: (samples) => this.callbacks.onAudio?.(samples),
      onError: (error) => this.callbacks.onError?.(error),
      onDisconnect: () => {
        this.network.authenticated = false;
        this.callbacks.onDisconnect?.();
      },
    };
  }

  onWelcome(message) {
    this.network.authenticated = true;
    this.playerId = message.player.id;
    this.serverCode = message.server.code;
    this.callbacks.onServer?.(message.server, message.player);
    for (const player of message.players || []) {
      if (player.id !== this.playerId) this.ensureRemotePlayer(player.id, player);
    }
    for (const [id, state] of Object.entries(message.states || {})) {
      if (id !== this.playerId) this.ensureRemotePlayer(id, { id }, state);
    }
  }

  onVoice(message) {
    const remote = this.remotePlayers.get(message.playerId);
    if (remote) remote.voiceLevel = message.active ? Math.max(0.05, message.level) : 0;
  }

  ensureRemotePlayer(id, player = {}, state = {}) {
    if (!id || id === this.playerId || !this.characterTemplate) return null;
    let remote = this.remotePlayers.get(id);
    if (!remote) {
      const avatar = this.makeAvatar(this.characterTemplate);
      avatar.wrapper.add(makeLabel(player.name || 'Jogador'));
      const mouth = new THREE.Mesh(
        new THREE.CircleGeometry(0.065, 18),
        new THREE.MeshBasicMaterial({ color: 0x050505, side: THREE.DoubleSide }),
      );
      mouth.visible = false;
      this.scene.add(mouth);
      avatar.mouth = mouth;
      remote = { id, name: player.name || 'Jogador', avatar, voiceLevel: 0, phase: 0, target: new THREE.Vector3() };
      this.remotePlayers.set(id, remote);
    }
    if (state) this.updateRemoteTarget(remote, state);
    this.applyRemoteColor(remote, state.color || this.settings.color);
    return remote;
  }

  updateRemoteTarget(remote, state) {
    if (Array.isArray(state.position) && state.position.length >= 3) {
      remote.target.set(safeNumber(state.position[0]), safeNumber(state.position[1]), safeNumber(state.position[2]));
    }
    remote.yaw = safeNumber(state.yaw);
    remote.moving = Boolean(state.moving);
    remote.fingers = state.fingers || {};
    if (state.color) this.applyRemoteColor(remote, state.color);
  }

  applyRemoteColor(remote, color) {
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) return;
    remote.avatar.model.traverse((object) => {
      if (!object.isMesh || /eye/i.test(object.material?.name || '')) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => material?.color?.set(color));
    });
  }

  removeRemotePlayer(id) {
    const remote = this.remotePlayers.get(id);
    if (!remote) return;
    this.scene.remove(remote.avatar.wrapper);
    if (remote.avatar.mouth) this.scene.remove(remote.avatar.mouth);
    this.remotePlayers.delete(id);
  }

  setColor(color) {
    this.settings.color = color;
    if (!this.localAvatar) return;
    this.localAvatar.model.traverse((object) => {
      if (!object.isMesh) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => material?.color?.set(color));
    });
    for (const hand of [...(this.localHandMeshes || []), ...(this.localArmMeshes || [])]) {
      if (hand.fallback) hand.mesh.traverse((object) => object.material?.color?.set(color));
      else hand.mesh.material?.color?.set(color);
    }
  }

  setSettings(settings) {
    this.settings = settings;
    this.mode = settings.mode === 'two' ? 'two' : 'one';
    this.setColor(settings.color);
    this.applyBrightness();
    this.setOwnerMode(Boolean(settings.ownerMode), { respawn: false });
    this.updateHandVisibility();
    if (this.mode !== 'two') {
      this.moveInput.right = { x: 0, y: 0 };
      if (this.hands.left && this.hands.right) {
        this.hands.left.stick = { x: 0, y: 0 };
        this.hands.right.stick = { x: 0, y: 0 };
      }
    }
  }

  setOwnerMode(enabled, { respawn = true } = {}) {
    const next = Boolean(enabled);
    const entering = next && (!this.ownerMode || !this.ownerInitialized);
    const leaving = !next && (this.ownerMode || this.ownerInitialized);
    if (entering && this.playerBody && this.camera) {
      // Save the player, not the flying camera. The body stays frozen while the
      // observer moves independently through the lobby.
      this.ownerReturnPosition.copy(cannonToThree(this.playerBody.position));
      this.ownerReturnYaw = this.yaw;
      this.ownerReturnPitch = this.pitch;
      this.ownerCameraPosition.copy(this.camera.position);
      this.ownerYaw = this.yaw;
      this.ownerPitch = this.pitch;
      this.ownerVelocity.set(0, 0, 0);
      this.ownerInitialized = true;
    }
    this.ownerMode = next;
    this.settings.ownerMode = next;
    const body = this.playerBody;
    if (body) {
      if (next) {
        body.type = CANNON.Body.KINEMATIC;
        body.collisionResponse = false;
        body.collisionFilterMask = 0;
        body.velocity.setZero();
        body.angularVelocity.setZero();
        if (this.ownerInitialized) body.position.copy(threeToCannon(this.ownerReturnPosition));
      } else {
        body.type = CANNON.Body.DYNAMIC;
        body.collisionResponse = true;
        body.collisionFilterMask = 1;
        if (leaving && this.ownerInitialized) {
          body.position.copy(threeToCannon(this.ownerReturnPosition));
          this.yaw = this.ownerReturnYaw;
          this.pitch = this.ownerReturnPitch;
          this.avatarYaw = this.yaw + AVATAR_YAW_OFFSET;
          for (const [side, hand] of Object.entries(this.hands)) {
            const offset = side === 'left' ? -0.35 : 0.35;
            hand.body.position.copy(threeToCannon(
              this.ownerReturnPosition.clone().add(new THREE.Vector3(offset, 1, -0.65)),
            ));
            hand.body.velocity.setZero();
            hand.previous.copy(cannonToThree(hand.body.position));
          }
        }
        body.velocity.setZero();
        body.angularVelocity.setZero();
        body.updateMassProperties();
        this.ownerInitialized = false;
        if (respawn && leaving) this.respawn();
      }
    }
    this.updateHandVisibility();
    this.updateCamera();
  }

  setMode(mode) {
    this.mode = mode === 'two' ? 'two' : 'one';
    this.settings.mode = this.mode;
    this.updateHandVisibility();
  }

  updateHandVisibility() {
    const two = this.mode === 'two';
    const owner = this.ownerMode;
    for (const hand of Object.values(this.hands)) hand.body.collisionResponse = two && !owner;
    // In the observer mode the complete character remains in the world. In
    // normal two-stick play only the extracted hands/arms are shown; the
    // original skinned body returns when Dono is enabled.
    for (const hand of [...(this.localHandMeshes || []), ...(this.localArmMeshes || [])]) {
      hand.mesh.visible = two && !owner;
    }
    if (this.localAvatar) {
      this.localAvatar.wrapper.visible = two || owner;
      for (const mesh of this.localAvatar.originalMeshes || []) {
        mesh.visible = owner || !this.localAvatar.hasExtractedMeshes;
      }
    }
  }

  setMoveInput(side, value) {
    if (side !== 'left' && side !== 'right') return;
    this.moveInput[side] = {
      x: THREE.MathUtils.clamp(safeNumber(value?.x), -1, 1),
      y: THREE.MathUtils.clamp(safeNumber(value?.y), -1, 1),
    };
    if (side === 'left' && this.mode === 'two' && this.hands.left) {
      this.hands.left.stick = { ...this.moveInput.left };
    } else if (side === 'right' && this.mode === 'two' && this.hands.right) {
      this.hands.right.stick = { ...this.moveInput.right };
    }
  }

  setFinger(side, finger, closed) {
    const normalized = side === 'left' ? 'L' : side === 'right' ? 'R' : null;
    const index = Number(finger);
    if (!normalized || ![1, 2, 3].includes(index)) return;
    this.fingerState[normalized][index] = closed ? 1 : 0;
  }

  setHandAction(side, action) {
    const normalized = side === 'left' ? 'L' : side === 'right' ? 'R' : null;
    if (!normalized) return;
    for (const finger of [1, 2, 3]) this.fingerState[normalized][finger] = action === 'close' ? 1 : 0;
  }

  snapTurn(direction) {
    if (this.menuOpen) return;
    const turn = Number(direction) * THREE.MathUtils.degToRad(this.settings.snapAngle);
    if (this.ownerMode) this.ownerYaw += turn;
    else this.yaw += turn;
  }

  look(deltaX, deltaY) {
    if (this.menuOpen || !this.settings.dragLook) return;
    const sensitivity = 0.0025 * this.settings.sensitivity;
    if (this.ownerMode) {
      this.ownerYaw -= deltaX * sensitivity;
      this.ownerPitch = THREE.MathUtils.clamp(this.ownerPitch - deltaY * sensitivity, -1.42, 1.42);
      return;
    }
    this.yaw -= deltaX * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - deltaY * sensitivity, -1.42, 1.42);
  }

  setMenuOpen(open) {
    this.menuOpen = Boolean(open);
    this.moveInput.left = { x: 0, y: 0 };
    this.moveInput.right = { x: 0, y: 0 };
    this.keyboardMove = { x: 0, y: 0 };
    this.ownerVelocity.set(0, 0, 0);
    if (this.hands.left && this.hands.right) {
      this.hands.left.stick = { x: 0, y: 0 };
      this.hands.right.stick = { x: 0, y: 0 };
    }
  }

  respawn() {
    if (!this.playerBody) return;
    this.respawnPoint = this.findSafeRespawn();
    this.playerBody.position.copy(threeToCannon(this.respawnPoint));
    this.playerBody.velocity.setZero();
    this.playerBody.angularVelocity.setZero();
    this.avatarYaw = this.yaw + AVATAR_YAW_OFFSET;
    if (this.ownerMode && this.ownerInitialized) {
      this.ownerReturnPosition.copy(this.respawnPoint);
      this.ownerCameraPosition.copy(this.respawnPoint).add(new THREE.Vector3(0, EYE_HEIGHT, 0));
      this.ownerVelocity.set(0, 0, 0);
    }
    for (const [side, hand] of Object.entries(this.hands)) {
      const offset = side === 'left' ? -0.35 : 0.35;
      hand.body.position.copy(threeToCannon(this.respawnPoint.clone().add(new THREE.Vector3(offset, 1, -0.65))));
      hand.body.velocity.setZero();
      hand.previous.copy(cannonToThree(hand.body.position));
    }
    this.updateCamera();
    this.callbacks.onStatus?.('Respawn seguro no nível do lobby.');
  }

  updateCamera() {
    if (!this.camera) return;
    if (this.ownerMode && this.ownerInitialized) {
      this.camera.position.copy(this.ownerCameraPosition);
      this.camera.rotation.y = this.ownerYaw;
      this.camera.rotation.x = this.ownerPitch;
      this.camera.rotation.z = 0;
      this.camera.updateMatrixWorld();
      return;
    }
    if (!this.playerBody) return;
    const position = cannonToThree(this.playerBody.position);
    this.camera.position.set(position.x, position.y + EYE_HEIGHT, position.z);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
    this.camera.updateMatrixWorld();
  }

  getMovementInput(side) {
    if (Math.hypot(this.keyboardMove.x, this.keyboardMove.y) > 0.01) return this.keyboardMove;
    return this.moveInput[side] || { x: 0, y: 0 };
  }

  updateOwnerMovement(delta) {
    if (!this.ownerMode || !this.ownerInitialized || !this.camera) return;
    // Use the observer orientation, never the frozen player body orientation.
    this.updateCamera();
    const cameraForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const cameraRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const keyboard = this.keyboardMove;
    const input = Math.hypot(keyboard.x, keyboard.y) > 0.01
      ? keyboard
      : this.mode === 'two'
        ? combineAnalogInputs(this.moveInput.left, this.moveInput.right)
        : this.moveInput.left;
    const desired = new THREE.Vector3();
    if (!this.menuOpen) {
      desired.addScaledVector(cameraRight, input.x).addScaledVector(cameraForward, -input.y);
      if (this.keys.has('Space')) desired.y += 1;
      if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyC')) desired.y -= 1;
      if (desired.length() > 1) desired.normalize();
      desired.multiplyScalar(OWNER_SPEED);
    }
    this.ownerVelocity.x = damp(this.ownerVelocity.x, desired.x, 18, delta);
    this.ownerVelocity.y = damp(this.ownerVelocity.y, desired.y, 18, delta);
    this.ownerVelocity.z = damp(this.ownerVelocity.z, desired.z, 18, delta);
    this.ownerCameraPosition.addScaledVector(this.ownerVelocity, delta);
    this.updateCamera();
  }

  updatePlayerVelocity(delta) {
    const body = this.playerBody;
    if (!body) return;
    if (this.ownerMode) {
      this.updateOwnerMovement(delta);
      body.velocity.setZero();
      body.angularVelocity.setZero();
      this.grounded = false;
      return;
    }

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const desired = new THREE.Vector3();
    const keyboard = this.keyboardMove;
    let input;
    if (Math.hypot(keyboard.x, keyboard.y) > 0.01) {
      input = keyboard;
    } else if (this.mode === 'one') {
      input = this.moveInput.left;
    } else {
      // Both sticks contribute directly to walking. Neither downward pull nor
      // a hand/floor collision is required to produce locomotion.
      input = combineAnalogInputs(this.moveInput.left, this.moveInput.right);
    }
    const magnitude = Math.min(1, Math.hypot(input.x, input.y));
    if (magnitude > 0.01 && !this.menuOpen) {
      desired.addScaledVector(right, input.x).addScaledVector(forward, -input.y);
      if (desired.lengthSq() > 0.000001) desired.normalize();
      desired.multiplyScalar(WALK_SPEED * magnitude);
    }
    if (this.menuOpen) desired.set(0, 0, 0);
    desired.clampLength(0, WALK_SPEED);
    body.velocity.x = damp(body.velocity.x, desired.x, 14, delta);
    body.velocity.z = damp(body.velocity.z, desired.z, 14, delta);

    if (this.world) {
      const from = threeToCannon(cannonToThree(body.position).add(new THREE.Vector3(0, 0.12, 0)));
      const to = threeToCannon(cannonToThree(body.position).add(new THREE.Vector3(0, -0.55, 0)));
      const result = new CANNON.RaycastResult();
      this.world.raycastClosest(from, to, { collisionFilterMask: 1 }, result);
      this.grounded = result.hasHit && result.body !== body;
      if (this.grounded && body.velocity.y < 0) body.velocity.y = 0;
    }
  }

  updateHandTargets(delta) {
    const two = this.mode === 'two' && !this.menuOpen && !this.ownerMode;
    const groundY = this.spawnGroundY || this.lobbyBounds?.min.y || 0;
    for (const [side, hand] of Object.entries(this.hands)) {
      if (!two) {
        hand.body.velocity.setZero();
        hand.groundContact = false;
        continue;
      }
      const sign = side === 'left' ? -1 : 1;
      const stick = this.getMovementInput(side);
      hand.stick = { ...stick };
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
      const target = this.camera.position.clone()
        .addScaledVector(right, sign * 0.34 + stick.x * 0.25)
        // Positive stick Y moves the visual hand down on a touch screen. It
        // does not drive player locomotion or create a ground impulse.
        .addScaledVector(up, -0.58 - stick.y * 1.15)
        .addScaledVector(forward, 0.68 + Math.max(0, -stick.y) * 0.15);
      const minimumY = groundY + HAND_RADIUS - 0.035;
      target.y = Math.max(minimumY, target.y);
      const from = threeToCannon(this.camera.position);
      const to = threeToCannon(target);
      const result = new CANNON.RaycastResult();
      this.world.raycastClosest(from, to, { collisionFilterMask: 1 }, result);
      if (result.hasHit) {
        const hit = cannonToThree(result.hitPointWorld);
        const normal = result.hitNormalWorld ? cannonToThree(result.hitNormalWorld) : UP.clone();
        if (normal.y > 0.45) {
          // Let the spherical hand touch the floor instead of stopping above
          // it; Cannon will resolve the small penetration on the next step.
          target.copy(hit).add(new THREE.Vector3(0, HAND_RADIUS * 0.65, 0));
        } else {
          const direction = hit.clone().sub(this.camera.position).normalize();
          target.copy(this.camera.position).addScaledVector(direction, Math.max(0.18, this.camera.position.distanceTo(hit) - 0.16));
        }
        target.y = Math.max(minimumY, target.y);
      }
      const current = cannonToThree(hand.body.position);
      const desired = target.clone().sub(current).multiplyScalar(9);
      desired.clampLength(0, 5.5);
      hand.body.velocity.x = damp(hand.body.velocity.x, desired.x, 18, delta);
      hand.body.velocity.y = damp(hand.body.velocity.y, desired.y, 18, delta);
      hand.body.velocity.z = damp(hand.body.velocity.z, desired.z, 18, delta);
    }
  }

  stepPhysics(delta) {
    this.updateCamera();
    this.updatePlayerVelocity(delta);
    this.updateHandTargets(delta);
    for (const hand of Object.values(this.hands)) hand.previous.copy(cannonToThree(hand.body.position));
    this.world.step(1 / 60, delta, 3);
    // Hand bodies collide only with the static world. They never apply an
    // impulse to playerBody, and walking is driven exclusively by analog or
    // keyboard input above.
    this.updateCamera();
  }

  updateLocalAvatar(delta) {
    if (!this.localAvatar || !this.playerBody) return;
    const position = cannonToThree(this.playerBody.position);
    this.localAvatar.wrapper.position.copy(position);
    // The GLB faces +Z while the first-person camera looks along -Z at yaw 0.
    // Damp the shortest angular path so turning never flips the monkey.
    this.avatarYaw = dampAngle(this.avatarYaw, this.yaw + AVATAR_YAW_OFFSET, 18, delta);
    this.localAvatar.wrapper.rotation.y = this.avatarYaw;
    this.localAvatar.wrapper.updateMatrixWorld(true);
    const showArms = this.mode === 'two' && !this.ownerMode;
    if (showArms && this.scene) {
      this.scene.updateMatrixWorld(true);
      solveArm(this.localAvatar.bones, 'L', cannonToThree(this.hands.left.body.position), this.localAvatar.wrapper);
      solveArm(this.localAvatar.bones, 'R', cannonToThree(this.hands.right.body.position), this.localAvatar.wrapper);
    } else {
      for (const name of [...ARM_BONES.L, ...ARM_BONES.R]) {
        const bone = this.localAvatar.bones[name];
        const base = this.localAvatar.baseRotations.get(bone);
        if (bone && base) bone.quaternion.copy(base);
      }
    }
    for (const side of ['L', 'R']) {
      for (let finger = 1; finger <= 3; finger += 1) {
        const names = FINGER_BONES[side][finger - 1];
        names.forEach((name, index) => {
          const bone = this.localAvatar.bones[name];
          if (!bone) return;
          const base = this.localAvatar.baseRotations.get(bone) || bone.quaternion.clone();
          const curl = this.fingerState[side][finger] * (0.65 + index * 0.18);
          bone.quaternion.copy(base).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), curl * (side === 'L' ? 1 : -1)));
        });
      }
    }
    for (const hand of this.localHandMeshes || []) {
      if (!hand.fallback) continue;
      const body = this.hands[hand.side === 'L' ? 'left' : 'right'].body;
      hand.mesh.position.copy(cannonToThree(body.position));
      hand.mesh.quaternion.copy(this.camera.quaternion);
      hand.mesh.visible = this.mode === 'two' && !this.ownerMode;
    }
  }

  animateRemote(remote, delta) {
    const avatar = remote.avatar;
    avatar.wrapper.position.lerp(remote.target, 1 - Math.exp(-12 * delta));
    avatar.wrapper.rotation.y = dampAngle(
      avatar.wrapper.rotation.y,
      (remote.yaw || 0) + AVATAR_YAW_OFFSET,
      12,
      delta,
    );
    remote.phase += delta * (remote.moving ? 8 : 2);
    const swing = Math.sin(remote.phase) * (remote.moving ? 0.48 : 0.04);
    for (const [name, direction] of [
      ['upperarm_L_07', 1], ['upperarm_R_020', -1],
      ['lowerarm_L_08', 1], ['lowerarm_R_021', -1],
    ]) {
      const bone = avatar.bones[name];
      if (!bone) continue;
      const base = avatar.baseRotations.get(bone);
      if (base) bone.quaternion.copy(base).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), swing * direction));
    }
    for (const side of ['L', 'R']) {
      for (let finger = 1; finger <= 3; finger += 1) {
        const value = Number(remote.fingers?.[side]?.[finger] || remote.fingers?.[side === 'L' ? 'left' : 'right']?.[finger] || 0);
        FINGER_BONES[side][finger - 1].forEach((name, index) => {
          const bone = avatar.bones[name];
          const base = avatar.baseRotations.get(bone);
          if (!bone || !base) return;
          bone.quaternion.copy(base).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), value * (0.65 + index * 0.18) * (side === 'L' ? 1 : -1)));
        });
      }
    }
    remote.voiceLevel = Math.max(0, remote.voiceLevel - delta * 0.7);
    this.updateMouth(remote);
  }

  updateMouth(remote) {
    const mouth = remote.avatar.mouth;
    const head = remote.avatar.bones.head_03;
    if (!mouth || !head) return;
    remote.avatar.wrapper.updateMatrixWorld(true);
    const headPosition = head.getWorldPosition(new THREE.Vector3());
    const eyeLeft = remote.avatar.bones.eye_L_04?.getWorldPosition(new THREE.Vector3());
    const eyeRight = remote.avatar.bones.eye_R_05?.getWorldPosition(new THREE.Vector3());
    const forward = eyeLeft && eyeRight ? eyeLeft.add(eyeRight).multiplyScalar(0.5).sub(headPosition) : new THREE.Vector3(0, 0, 1).applyQuaternion(remote.avatar.wrapper.quaternion);
    if (forward.lengthSq() < 0.0001) forward.set(0, 0, 1);
    forward.normalize();
    mouth.position.copy(headPosition).addScaledVector(forward, 0.115).add(new THREE.Vector3(0, -0.045, 0));
    mouth.lookAt(mouth.position.clone().add(forward));
    const level = remote.voiceLevel;
    mouth.visible = level > 0.025;
    mouth.scale.set(1, 0.35 + level * 1.8, 1);
  }

  updatePcMarker() {
    if (!this.pcMarker || !this.camera) return;
    const distance = this.camera.position.distanceTo(this.pcMarker.position);
    // Keep the world-anchored label readable without turning it into a HUD
    // button. Its position remains attached to the normalized Computer mesh.
    const scale = THREE.MathUtils.clamp(distance * 0.16, 0.8, 2.2);
    this.pcMarker.scale.set(1.5 * scale, 0.375 * scale, 1);
    this.pcMarker.material.opacity = this.pcNear ? 1 : 0.82;
  }

  tryInteractAt(clientX, clientY) {
    if (!this.ready || !this.pcMarker || !this.camera || !this.canvas?.getBoundingClientRect || this.menuOpen) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, this.camera);
    const hits = raycaster.intersectObject(this.pcMarker, true);
    if (!hits.length) return false;
    if (!this.pcNear) {
      this.callbacks.onStatus?.('Aproxime-se do PC para usar o marcador.');
      return true;
    }
    this.callbacks.onPCRequest?.();
    return true;
  }

  capturePhoto() {
    if (!this.renderer || !this.scene || !this.camera || !this.canvas?.toDataURL) return null;
    // Render immediately before reading the buffer. The resulting PNG includes
    // the original scene background and is not cropped or made transparent.
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL('image/png');
  }

  sendNetworkState(time) {
    if (!this.network.authenticated || time - this.lastNetworkSend < 66) return;
    this.lastNetworkSend = time;
    const position = this.playerBody.position;
    this.network.sendState({
      position: [position.x, position.y, position.z],
      yaw: this.yaw,
      pitch: this.pitch,
      color: this.settings.color,
      moving: Math.hypot(this.playerBody.velocity.x, this.playerBody.velocity.z) > 0.15,
      fingers: this.fingerState,
    });
  }

  animate(time = 0) {
    if (!this.ready) return;
    const delta = Math.min(0.05, Math.max(0.001, (time - (this.lastFrame || time)) / 1000 || 0.016));
    this.lastFrame = time;
    this.elapsed += delta;
    const keyboard = this.readKeyboard();
    this.keyboardMove = this.menuOpen ? { x: 0, y: 0 } : keyboard;
    if (!this.menuOpen) {
      if (this.keys.has('KeyQ') && !this.keyQDown) {
        this.snapTurn(-1);
        this.keyQDown = true;
      }
      if (!this.keys.has('KeyQ')) this.keyQDown = false;
    }
    this.stepPhysics(delta);
    this.updateLocalAvatar(delta);
    for (const remote of this.remotePlayers.values()) this.animateRemote(remote, delta);
    if (this.playerBody && this.computerPosition) {
      const playerPosition = cannonToThree(this.playerBody.position);
      this.pcNear = Math.hypot(
        playerPosition.x - this.computerPosition.x,
        playerPosition.z - this.computerPosition.z,
      ) < 4.5;
    }
    this.updatePcMarker();
    this.callbacks.onPCProximity?.(this.pcNear);
    this.sendNetworkState(time);
    this.callbacks.onTimer?.(Math.floor((Date.now() - this.startedAt) / 1000));
    this.renderer.render(this.scene, this.camera);
    this.animationFrame = requestAnimationFrame(this._boundAnimate);
  }

  readKeyboard() {
    let x = 0;
    let y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    return { x, y };
  }

  resize() {
    if (!this.renderer || !this.camera) return;
    const width = this.canvas.clientWidth || globalThis.innerWidth;
    const height = this.canvas.clientHeight || globalThis.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  getDebugState() {
    return {
      ready: this.ready,
      mode: this.mode,
      position: this.playerBody ? [this.playerBody.position.x, this.playerBody.position.y, this.playerBody.position.z] : null,
      colliders: this.colliders.length,
      remotePlayers: this.remotePlayers.size,
      localHandMeshes: this.localHandMeshes?.length || 0,
      localArmMeshes: this.localArmMeshes?.length || 0,
      menuOpen: this.menuOpen,
      ownerMode: this.ownerMode,
      ownerInitialized: this.ownerInitialized,
      cameraPosition: this.camera ? this.camera.position.toArray() : null,
      ownerCameraPosition: this.ownerCameraPosition.toArray(),
      avatarYaw: this.avatarYaw,
      avatarVisible: Boolean(this.localAvatar?.wrapper.visible),
      pcNear: this.pcNear,
      pcMarkerPosition: this.pcMarker ? this.pcMarker.position.toArray() : null,
      brightness: this.settings.brightness,
      grounded: Boolean(this.grounded),
      handPushCount: this.handPushCount,
      lastHandImpulse: this.lastHandImpulse,
      spawnGroundY: this.spawnGroundY,
      spawnWarning: Boolean(this.spawnWarning),
      handGroundContacts: Object.fromEntries(Object.entries(this.hands).map(([side, hand]) => [side, hand.groundContact])),
      serverCode: this.serverCode,
      respawn: this.respawnPoint ? this.respawnPoint.toArray() : null,
    };
  }

  dispose() {
    cancelAnimationFrame(this.animationFrame);
    globalThis.removeEventListener('resize', this._boundResize);
    this.network.disconnect();
    this.renderer?.dispose();
  }
}
