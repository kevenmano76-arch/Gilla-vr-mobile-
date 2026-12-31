class_name OriginalWalkAnimator
extends Node

const ARM_LEFT := "upperarm_L_07"
const ARM_RIGHT := "upperarm_R_020"
const FOREARM_LEFT := "lowerarm_L_08"
const FOREARM_RIGHT := "lowerarm_R_021"
const SPINE := "spine_01"

# Animação procedural original: não depende de uma animação do Gorilla Tag.
var _bones: Dictionary = {}
var _base_rotations: Dictionary = {}
var _phase: float = 0.0
var _intensity: float = 0.0
var _finger_curls: Dictionary = {}


func setup(model_root: Node) -> void:
	_bones.clear()
	_base_rotations.clear()
	if model_root == null:
		return
	_remember(model_root, "arm_left", ARM_LEFT)
	_remember(model_root, "arm_right", ARM_RIGHT)
	_remember(model_root, "forearm_left", FOREARM_LEFT)
	_remember(model_root, "forearm_right", FOREARM_RIGHT)
	_remember(model_root, "spine", SPINE)
	_remember_fingers(model_root, "L")
	_remember_fingers(model_root, "R")


func _remember(model_root: Node, key: String, bone_name: String) -> void:
	var node := model_root.find_child(bone_name, true, false)
	if node is Node3D:
		_bones[key] = node
		_base_rotations[key] = (node as Node3D).rotation


func _remember_fingers(model_root: Node, side: String) -> void:
	var names := {
		1: ["index1_%s_010" % side, "index2_%s_011" % side, "index3_%s_012" % side],
		2: ["pinkie1_%s_013" % side, "pinkie2_%s_014" % side, "pinkie3_%s_015" % side],
		3: ["thumb1_%s_016" % side, "thumb2_%s_017" % side, "thumb3_%s_018" % side],
	}
	if side == "R":
		names = {
			1: ["index1_R_023", "index2_R_024", "index3_R_025"],
			2: ["pinkie1_R_026", "pinkie2_R_027", "pinkie3_R_028"],
			3: ["thumb1_R_029", "thumb2_R_030", "thumb3_R_031"],
		}
	for finger in names:
		var index := 0
		for bone_name in names[finger]:
			var key := "%s_finger_%d_%d" % [side, finger, index]
			_remember(model_root, key, bone_name)
			index += 1


func set_walk_intensity(value: float) -> void:
	_intensity = clampf(value, 0.0, 1.0)


func set_finger_curl(side: String, finger: int, amount: float) -> void:
	var normalized_side := "L" if side == "left" or side == "L" else "R"
	for index in range(3):
		var key := "%s_finger_%d_%d" % [normalized_side, finger, index]
		_finger_curls[key] = clampf(amount, 0.0, 1.0)


func _process(delta: float) -> void:
	_phase += delta * (3.0 + _intensity * 6.0)
	var swing := sin(_phase) * _intensity
	_apply_rotation("arm_left", Vector3(swing * 0.55, 0.0, 0.0))
	_apply_rotation("arm_right", Vector3(-swing * 0.55, 0.0, 0.0))
	_apply_rotation("forearm_left", Vector3(maxf(swing, 0.0) * 0.25, 0.0, 0.0))
	_apply_rotation("forearm_right", Vector3(maxf(-swing, 0.0) * 0.25, 0.0, 0.0))
	_apply_rotation("spine", Vector3(0.0, sin(_phase * 0.5) * 0.035 * _intensity, 0.0))
	for key in _finger_curls:
		var curl: float = _finger_curls[key]
		_apply_rotation(key, Vector3(curl * 0.65, 0.0, 0.0))


func _apply_rotation(key: String, offset: Vector3) -> void:
	if not _bones.has(key):
		return
	var bone := _bones[key] as Node3D
	var base: Vector3 = _base_rotations.get(key, Vector3.ZERO)
	bone.rotation = base + offset
