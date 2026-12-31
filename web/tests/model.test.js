import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { extractHandGeometry } from '../src/game.js';

async function parseGlbWithoutTextures(filename) {
  const data = fs.readFileSync(filename);
  const jsonLength = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
  delete json.images;
  delete json.textures;
  for (const material of json.materials || []) {
    if (material.pbrMetallicRoughness) {
      delete material.pbrMetallicRoughness.baseColorTexture;
      delete material.pbrMetallicRoughness.metallicRoughnessTexture;
    }
    delete material.normalTexture;
    delete material.occlusionTexture;
    delete material.emissiveTexture;
  }
  const jsonBuffer = Buffer.from(JSON.stringify(json));
  const padded = Buffer.alloc((jsonBuffer.length + 3) & ~3, 0x20);
  jsonBuffer.copy(padded);
  const binary = data.subarray(20 + jsonLength + 8);
  const output = Buffer.alloc(12 + 8 + padded.length + 8 + binary.length);
  output.write('glTF', 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(padded.length, 12);
  output.write('JSON', 16);
  padded.copy(output, 20);
  const binaryHeader = 20 + padded.length;
  output.writeUInt32LE(binary.length, binaryHeader);
  output.write('BIN\0', binaryHeader + 4);
  binary.copy(output, binaryHeader + 8);
  return new GLTFLoader().parseAsync(output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength), '');
}

const LEFT_HAND = ['hand_L_09', 'index1_L_010', 'index2_L_011', 'index3_L_012', 'pinkie1_L_013', 'pinkie2_L_014', 'pinkie3_L_015', 'thumb1_L_016', 'thumb2_L_017', 'thumb3_L_018'];

test('o GLB enviado contém geometria e ossos das mãos', async () => {
  const gltf = await parseGlbWithoutTextures(new URL('../../assets/character/Gilla_Player.glb', import.meta.url).pathname);
  let source;
  gltf.scene.traverse((object) => { if (object.isSkinnedMesh && !source) source = object; });
  assert.ok(source, 'SkinnedMesh do personagem deve existir');
  const geometry = extractHandGeometry(source, LEFT_HAND);
  assert.ok(geometry);
  assert.ok(geometry.attributes.position.count > 100);
  assert.ok(geometry.index.count > 300);
  assert.ok(source.skeleton.bones.some((bone) => bone.name === 'hand_L_09'));
});

test('o GLB do lobby contém o computador interativo', async () => {
  const gltf = await parseGlbWithoutTextures(new URL('../../assets/lobby/source/Gilla_Map_ModeLobby.glb', import.meta.url).pathname);
  let computer = false;
  let meshes = 0;
  gltf.scene.traverse((object) => {
    if (object.name === 'Computer') computer = true;
    if (object.isMesh) meshes += 1;
  });
  assert.equal(computer, true);
  assert.ok(meshes > 100);
});
