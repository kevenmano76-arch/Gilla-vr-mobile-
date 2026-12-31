import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import * as CANNON from 'cannon-es';

const PLAYER_HEIGHT = 1.8;
const EYE_HEIGHT = 1.55;
const WALK_SPEED = 3.4;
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
    this.handMotion = new THREE.Vector3();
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
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x111824);
    this.scene.fog = new THREE.Fog(0x111824, 18, 55);
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.045, 150);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(new THREE.HemisphereLight(0xc9dcff, 0x27202b, 1.5));
    const sun = new THREE.DirectionalLight(0xffe4c4, 2.1);
    sun.position.set(4, 10, 3);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0x8bbcff, 0.65);
    fill.position.set(-5, 4, -4);
    this.scene.add(fill);

    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.solver.iterations = 12;
    this.world.defaultContactMaterial.friction = 0.45;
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
    this.bindNetwork();
    this.resize();
    globalThis.addEventListener('resize', this._boundResize);
    this.ready = true;
    this.callbacks.onReady?.(this.getDebugState());
    this.callbacks.onLoading?.('');
    this.animate();
    return this;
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
      if (!object.isMesh) return;
      this.collisionMeshes.push(object);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!material) continue;
        material.side = THREE.DoubleSide;
        material.needsUpdate = true;
      }
      if (object.name === 'Computer') this.computer = object;
    });
    if (this.computer) {
      this.computer.updateWorldMatrix(true, true);
      this.computerPosition = new THREE.Box3().setFromObject(this.computer).getCenter(new THREE.Vector3());
    } else {
      this.computerPosition = new THREE.Vector3(0, 1, -5);
    }
  }

  buildColliders() {
    const skip = /screen|label|keycap|glass|glow|light|lamp|halo|strip|font/i;
    this.lobby.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.geometry?.attributes?.position || skip.test(mesh.name)) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (materials.some((material) => material?.transparent && material.opacity < 0.35)) return;
      mesh.geometry.computeBoundingBox();
      const localBox = mesh.geometry.boundingBox;
      if (!localBox) return;
      mesh.updateWorldMatrix(true, false);
      const center = localBox.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
      const scale = mesh.getWorldScale(new THREE.Vector3());
      const half = localBox.getSize(new THREE.Vector3()).multiply(scale).multiplyScalar(0.5);
      half.set(Math.abs(half.x), Math.abs(half.y), Math.abs(half.z));
      half.x = Math.max(0.012, half.x);
      half.y = Math.max(0.012, half.y);
      half.z = Math.max(0.012, half.z);
      const rotation = mesh.getWorldQuaternion(new THREE.Quaternion());
      const body = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)),
        position: threeToCannon(center),
      });
      body.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      body.collisionFilterGroup = 1;
      body.collisionFilterMask = 2 | 4;
      this.world.addBody(body);
      this.colliders.push({ body, mesh, box: new THREE.Box3().setFromObject(mesh) });
    });
    // A safety floor prevents a fall through a gap in the decorative mesh.
    const floor = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(35, 0.1, 35)),
      position: new CANNON.Vec3(0, -0.16, 0),
    });
    floor.collisionFilterGroup = 1;
    floor.collisionFilterMask = 2 | 4;
    this.world.addBody(floor);
  }

  findSafeRespawn() {
    const raycaster = new THREE.Raycaster();
    const center = this.lobbyBounds.getCenter(new THREE.Vector3());
    center.y = 0;
    const fallback = center.clone().add(new THREE.Vector3(0, 0.08, 0));
    for (const radius of [0, 1, 2, 3, 4, 5]) {
      for (let step = 0; step < 16; step += 1) {
        if (radius === 0 && step > 0) continue;
        const angle = (Math.PI * 2 * step) / 16;
        const x = center.x + Math.cos(angle) * radius;
        const z = center.z + Math.sin(angle) * radius;
        raycaster.set(new THREE.Vector3(x, this.lobbyBounds.max.y + 3, z), DOWN);
        const hits = raycaster.intersectObjects(this.collisionMeshes, false);
        const floorHit = hits.find((hit) => {
          if (!hit.face) return false;
          const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
          return normal.y > 0.45;
        });
        if (!floorHit) continue;
        const candidate = new THREE.Vector3(x, floorHit.point.y + 0.04, z);
        if (this.isSpawnClear(candidate)) return candidate;
        if (radius === 0) fallback.copy(candidate);
      }
    }
    return fallback;
  }

  isSpawnClear(point) {
    for (const { box } of this.colliders) {
      if (box.max.y < point.y + 0.18) continue;
      if (box.min.y > point.y + 1.75) continue;
      if (point.x > box.min.x - 0.34 && point.x < box.max.x + 0.34 &&
          point.z > box.min.z - 0.34 && point.z < box.max.z + 0.34) return false;
    }
    if (this.computerPosition && point.distanceTo(this.computerPosition) < 1.1) return false;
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
    this.localHandMeshes = [];
    const clonedMeshes = new Map();
    this.localAvatar.model.traverse((object) => {
      if (object.isSkinnedMesh) clonedMeshes.set(object.name, object);
    });
    this.characterTemplate.traverse((source) => {
      if (!source.isSkinnedMesh) return;
      const cloned = clonedMeshes.get(source.name);
      if (!cloned) return;
      for (const side of ['L', 'R']) {
        const geometry = extractHandGeometry(source, HAND_BONES[side]);
        if (!geometry) continue;
        const material = Array.isArray(cloned.material) ? cloned.material[0].clone() : cloned.material.clone();
        material.color?.set(this.settings.color);
        const handMesh = new THREE.SkinnedMesh(geometry, material);
        handMesh.name = `Gilla_${side}_hand_from_user_GLB`;
        handMesh.position.copy(cloned.position);
        handMesh.quaternion.copy(cloned.quaternion);
        handMesh.scale.copy(cloned.scale);
        handMesh.frustumCulled = false;
        handMesh.bind(cloned.skeleton, cloned.bindMatrix);
        cloned.parent.add(handMesh);
        this.localHandMeshes.push({ side, mesh: handMesh });
      }
      cloned.visible = false;
    });
    // If a GLB has no skin weights on a hand, retain a visible procedural hand
    // rather than silently hiding the player's hands.
    if (!this.localHandMeshes.length) {
      for (const side of ['L', 'R']) {
        const fallback = createFallbackHand(side, this.settings.color);
        this.scene.add(fallback);
        this.localHandMeshes.push({ side, mesh: fallback, fallback: true });
      }
    }
    this.setColor(this.settings.color);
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
      body.collisionResponse = this.mode === 'two';
      body.updateMassProperties();
      this.world.addBody(body);
      this.hands[side] = {
        body,
        previous: cannonToThree(body.position),
        stick: { x: 0, y: 0 },
        fallback: null,
      };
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
    for (const hand of this.localHandMeshes || []) {
      if (hand.fallback) hand.mesh.traverse((object) => object.material?.color?.set(color));
      else hand.mesh.material?.color?.set(color);
    }
  }

  setSettings(settings) {
    this.settings = settings;
    this.mode = settings.mode;
    this.setColor(settings.color);
    this.updateHandVisibility();
    if (this.mode !== 'two') {
      this.moveInput.right = { x: 0, y: 0 };
      if (this.hands.left && this.hands.right) {
        this.hands.left.stick = { x: 0, y: 0 };
        this.hands.right.stick = { x: 0, y: 0 };
      }
    }
  }

  setMode(mode) {
    this.mode = mode === 'two' ? 'two' : 'one';
    this.settings.mode = this.mode;
    this.updateHandVisibility();
  }

  updateHandVisibility() {
    const two = this.mode === 'two';
    for (const hand of Object.values(this.hands)) hand.body.collisionResponse = two;
    for (const hand of this.localHandMeshes || []) hand.mesh.visible = two;
    if (this.localAvatar) this.localAvatar.wrapper.visible = two;
  }

  setMoveInput(side, value) {
    this.moveInput[side] = { x: safeNumber(value?.x), y: safeNumber(value?.y) };
    if (side === 'left' && this.mode === 'one') {
      // The same stick remains the directional controller in one-stick mode.
    } else if (side === 'left' && this.mode === 'two' && this.hands.left) {
      this.hands.left.stick = { ...this.moveInput.left };
    } else if (side === 'right' && this.mode === 'two' && this.hands.right) {
      this.hands.right.stick = { ...this.moveInput.right };
    }
  }

  setFinger(side, finger, closed) {
    const normalized = side === 'left' ? 'L' : 'R';
    this.fingerState[normalized][finger] = closed ? 1 : 0;
  }

  setHandAction(side, action) {
    const normalized = side === 'left' ? 'L' : 'R';
    for (const finger of [1, 2, 3]) this.fingerState[normalized][finger] = action === 'close' ? 1 : 0;
  }

  snapTurn(direction) {
    if (this.menuOpen) return;
    this.yaw += Number(direction) * THREE.MathUtils.degToRad(this.settings.snapAngle);
  }

  look(deltaX, deltaY) {
    if (this.menuOpen || !this.settings.dragLook) return;
    const sensitivity = 0.0025 * this.settings.sensitivity;
    this.yaw -= deltaX * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - deltaY * sensitivity, -1.42, 1.42);
  }

  setMenuOpen(open) {
    this.menuOpen = Boolean(open);
    this.moveInput.left = { x: 0, y: 0 };
    this.moveInput.right = { x: 0, y: 0 };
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
    for (const [side, hand] of Object.entries(this.hands)) {
      const offset = side === 'left' ? -0.35 : 0.35;
      hand.body.position.copy(threeToCannon(this.respawnPoint.clone().add(new THREE.Vector3(offset, 1, -0.65))));
      hand.body.velocity.setZero();
    }
    this.callbacks.onStatus?.('Respawn seguro no centro do lobby.');
  }

  updateCamera() {
    if (!this.playerBody || !this.camera) return;
    const position = cannonToThree(this.playerBody.position);
    this.camera.position.set(position.x, position.y + EYE_HEIGHT, position.z);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
    this.camera.updateMatrixWorld();
  }

  updatePlayerVelocity(delta) {
    const body = this.playerBody;
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let desired = new THREE.Vector3();
    if (this.mode === 'one') {
      const input = this.moveInput.left;
      desired.addScaledVector(right, input.x).addScaledVector(forward, -input.y);
      if (desired.length() > 1) desired.normalize();
      desired.multiplyScalar(WALK_SPEED);
    } else {
      const left = this.moveInput.left;
      const rightInput = this.moveInput.right;
      const engagement = Math.min(1, (Math.hypot(left.x, left.y) + Math.hypot(rightInput.x, rightInput.y)) * 0.8);
      desired.copy(this.handMotion).multiplyScalar(0.72 * engagement);
      if (desired.length() < 0.18) {
        const average = { x: (left.x + rightInput.x) * 0.5, y: (left.y + rightInput.y) * 0.5 };
        desired.addScaledVector(right, average.x).addScaledVector(forward, -average.y);
        if (desired.length() > 1) desired.normalize();
        desired.multiplyScalar(WALK_SPEED * Math.min(1, Math.hypot(average.x, average.y) * 1.4));
      }
      desired.clampLength(0, WALK_SPEED * 1.25);
    }
    if (this.menuOpen) desired.set(0, 0, 0);
    body.velocity.x = damp(body.velocity.x, desired.x, 14, delta);
    body.velocity.z = damp(body.velocity.z, desired.z, 14, delta);

    const from = threeToCannon(cannonToThree(body.position).add(new THREE.Vector3(0, 0.12, 0)));
    const to = threeToCannon(cannonToThree(body.position).add(new THREE.Vector3(0, -0.55, 0)));
    const result = new CANNON.RaycastResult();
    this.world.raycastClosest(from, to, { collisionFilterMask: 1 }, result);
    this.grounded = result.hasHit && result.body !== body;
    if (this.grounded && body.velocity.y < 0) body.velocity.y = 0;
  }

  updateHandTargets(delta) {
    const two = this.mode === 'two' && !this.menuOpen;
    for (const [side, hand] of Object.entries(this.hands)) {
      if (!two) {
        hand.body.velocity.setZero();
        continue;
      }
      const sign = side === 'left' ? -1 : 1;
      const stick = this.moveInput[side];
      hand.stick = { ...stick };
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
      const target = this.camera.position.clone()
        .addScaledVector(right, sign * 0.34 + stick.x * 0.25)
        .addScaledVector(up, -0.58 + stick.y * 0.48)
        .addScaledVector(forward, 0.68 - stick.y * 0.38);
      target.y = Math.max(0.14, target.y);
      const from = threeToCannon(this.camera.position);
      const to = threeToCannon(target);
      const result = new CANNON.RaycastResult();
      this.world.raycastClosest(from, to, { collisionFilterMask: 1 }, result);
      if (result.hasHit) {
        const hit = cannonToThree(result.hitPointWorld);
        const direction = hit.clone().sub(this.camera.position).normalize();
        target.copy(this.camera.position).addScaledVector(direction, Math.max(0.18, this.camera.position.distanceTo(hit) - 0.16));
        target.y = Math.max(0.14, target.y);
      }
      const current = cannonToThree(hand.body.position);
      const desired = target.clone().sub(current).multiplyScalar(9);
      desired.clampLength(0, 4.5);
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
    if (this.mode === 'two' && !this.menuOpen) {
      const left = cannonToThree(this.hands.left.body.position).sub(this.hands.left.previous);
      const right = cannonToThree(this.hands.right.body.position).sub(this.hands.right.previous);
      const average = left.add(right).multiplyScalar(0.5 / Math.max(delta, 0.001));
      average.y = 0;
      this.handMotion.lerp(average, 0.35);
      if (this.handMotion.length() > WALK_SPEED * 1.5) this.handMotion.setLength(WALK_SPEED * 1.5);
    } else {
      this.handMotion.set(0, 0, 0);
    }
    this.updateCamera();
  }

  updateLocalAvatar(delta) {
    if (!this.localAvatar || !this.playerBody) return;
    const position = cannonToThree(this.playerBody.position);
    this.localAvatar.wrapper.position.copy(position);
    this.localAvatar.wrapper.rotation.y = this.yaw + Math.PI;
    this.localAvatar.wrapper.updateMatrixWorld(true);
    if (this.mode === 'two') {
      this.scene.updateMatrixWorld(true);
      solveArm(this.localAvatar.bones, 'L', cannonToThree(this.hands.left.body.position), this.localAvatar.wrapper);
      solveArm(this.localAvatar.bones, 'R', cannonToThree(this.hands.right.body.position), this.localAvatar.wrapper);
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
      hand.mesh.visible = this.mode === 'two';
    }
  }

  animateRemote(remote, delta) {
    const avatar = remote.avatar;
    avatar.wrapper.position.lerp(remote.target, 1 - Math.exp(-12 * delta));
    avatar.wrapper.rotation.y = THREE.MathUtils.lerp(avatar.wrapper.rotation.y, (remote.yaw || 0) + Math.PI, 1 - Math.exp(-12 * delta));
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
    if (!this.menuOpen) {
      if (this.mode === 'one' && (keyboard.x || keyboard.y)) this.moveInput.left = keyboard;
      if (this.keys.has('KeyQ') && !this.keyQDown) {
        this.snapTurn(-1);
        this.keyQDown = true;
      }
      if (!this.keys.has('KeyQ')) this.keyQDown = false;
    }
    this.stepPhysics(delta);
    this.updateLocalAvatar(delta);
    for (const remote of this.remotePlayers.values()) this.animateRemote(remote, delta);
    if (this.playerBody) {
      const playerPosition = cannonToThree(this.playerBody.position);
      this.pcNear = Math.hypot(
        playerPosition.x - this.computerPosition.x,
        playerPosition.z - this.computerPosition.z,
      ) < 4.5;
    }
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
      menuOpen: this.menuOpen,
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
