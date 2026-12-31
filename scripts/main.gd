extends Node3D

const PlayerController = preload("res://scripts/player_controller.gd")
const TouchControls = preload("res://scripts/touch_controls.gd")
const MultiplayerManager = preload("res://scripts/multiplayer_manager.gd")
const LOBBY_MODEL_PATH := "res://assets/lobby/source/Gilla_Map_ModeLobby.glb"

var player
var touch_controls
var multiplayer_manager
var lobby: Node3D
var lobby_bounds := AABB()
var respawn_point := Vector3(0.0, 1.0, 0.0)
var respawn_marker: Marker3D


func _ready() -> void:
	_create_environment()
	_create_lobby()
	_create_player()
	_create_multiplayer()
	_create_touch_controls()
	call_deferred("_prepare_world")


func _create_environment() -> void:
	var world_environment := WorldEnvironment.new()
	var environment := Environment.new()
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color(0.035, 0.045, 0.07)
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color(0.65, 0.7, 0.8)
	environment.ambient_light_energy = 0.65
	world_environment.environment = environment
	add_child(world_environment)

	var light := DirectionalLight3D.new()
	light.name = "Sun"
	light.rotation_degrees = Vector3(-55.0, -30.0, 0.0)
	light.light_energy = 1.1
	add_child(light)


func _create_lobby() -> void:
	var packed := load(LOBBY_MODEL_PATH) as PackedScene
	if packed == null:
		push_error("Lobby não encontrado: %s" % LOBBY_MODEL_PATH)
		_create_fallback_floor()
		return
	lobby = packed.instantiate() as Node3D
	if lobby == null:
		_create_fallback_floor()
		return
	lobby.name = "Lobby"
	add_child(lobby)


func _create_fallback_floor() -> void:
	var floor_body := StaticBody3D.new()
	floor_body.name = "FallbackFloor"
	floor_body.collision_layer = 1
	floor_body.collision_mask = 0
	var shape := BoxShape3D.new()
	shape.size = Vector3(30.0, 0.2, 30.0)
	var collision := CollisionShape3D.new()
	collision.shape = shape
	floor_body.add_child(collision)
	floor_body.position = Vector3(0.0, -0.1, 0.0)
	add_child(floor_body)
	lobby_bounds = AABB(Vector3(-15.0, -0.2, -15.0), Vector3(30.0, 0.2, 30.0))


func _create_player() -> void:
	player = PlayerController.new()
	player.name = "Player"
	add_child(player)
	player.global_position = respawn_point


func _create_touch_controls() -> void:
	touch_controls = TouchControls.new()
	touch_controls.name = "TouchControls"
	touch_controls.setup(player, multiplayer_manager)
	add_child(touch_controls)


func _create_multiplayer() -> void:
	multiplayer_manager = MultiplayerManager.new()
	multiplayer_manager.name = "MultiplayerManager"
	add_child(multiplayer_manager)


func _prepare_world() -> void:
	await get_tree().process_frame
	if lobby != null:
		_make_lobby_collisions()
		_center_lobby()
	await get_tree().physics_frame
	respawn_point = _find_safe_respawn()
	if player != null:
		player.respawn_at(respawn_point)
	if respawn_marker == null:
		respawn_marker = Marker3D.new()
		respawn_marker.name = "RespawnPoint"
		add_child(respawn_marker)
	respawn_marker.global_position = respawn_point


func _make_lobby_collisions() -> void:
	for mesh in lobby.find_children("*", "MeshInstance3D", true, false):
		if mesh.mesh == null:
			continue
		var shape: Shape3D = mesh.mesh.create_trimesh_shape()
		if shape == null:
			continue
		var body := StaticBody3D.new()
		body.name = "WorldCollision"
		body.collision_layer = 1
		body.collision_mask = 0
		mesh.add_child(body)
		var collision := CollisionShape3D.new()
		collision.shape = shape
		body.add_child(collision)


func _center_lobby() -> void:
	lobby_bounds = _calculate_lobby_bounds()
	if lobby_bounds.size.length() <= 0.001:
		return
	var center := lobby_bounds.get_center()
	lobby.position += Vector3(-center.x, -lobby_bounds.position.y, -center.z)
	lobby.force_update_transform()
	lobby_bounds = _calculate_lobby_bounds()


func _calculate_lobby_bounds() -> AABB:
	var result := AABB()
	var has_bounds := false
	if lobby == null:
		return result
	for mesh in lobby.find_children("*", "MeshInstance3D", true, false):
		if mesh.mesh == null:
			continue
		var world_box: AABB = mesh.global_transform * mesh.get_aabb()
		if not has_bounds:
			result = world_box
			has_bounds = true
		else:
			result = result.merge(world_box)
	return result


func _find_safe_respawn() -> Vector3:
	if lobby_bounds.size.length() <= 0.001:
		return Vector3(0.0, 1.0, 0.0)
	var space := get_world_3d().direct_space_state
	var fallback := Vector3.ZERO
	var has_fallback := false
	for radius in [0.0, 1.0, 2.0, 3.0, 4.0]:
		for step in range(16):
			if is_zero_approx(radius) and step > 0:
				continue
			var angle := TAU * float(step) / 16.0
			var x: float = cos(angle) * float(radius)
			var z: float = sin(angle) * float(radius)
			var floor_y := _raycast_floor(space, x, z)
			if floor_y < -10000.0:
				continue
			var candidate := Vector3(x, floor_y + 0.1, z)
			if not has_fallback:
				fallback = candidate
				has_fallback = true
			if _is_spawn_clear(space, candidate):
				return candidate
	if has_fallback:
		return fallback
	return Vector3(0.0, lobby_bounds.position.y + 1.0, 0.0)


func _raycast_floor(space: PhysicsDirectSpaceState3D, x: float, z: float) -> float:
	var from := Vector3(x, lobby_bounds.end.y + 5.0, z)
	var to := Vector3(x, lobby_bounds.position.y - 2.0, z)
	var query := PhysicsRayQueryParameters3D.create(from, to, 1)
	query.collide_with_areas = false
	var hit := space.intersect_ray(query)
	if hit.is_empty() or hit.normal.y < 0.65:
		return -100000.0
	return hit.position.y


func _is_spawn_clear(space: PhysicsDirectSpaceState3D, point: Vector3) -> bool:
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.3
	capsule.height = 1.6
	var parameters := PhysicsShapeQueryParameters3D.new()
	parameters.shape = capsule
	parameters.transform = Transform3D(Basis.IDENTITY, point + Vector3(0.0, 0.9, 0.0))
	parameters.collision_mask = 1
	if player != null:
		parameters.exclude = [player.get_rid()]
	return space.intersect_shape(parameters, 1).is_empty()
