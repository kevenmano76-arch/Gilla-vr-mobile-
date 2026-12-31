class_name GillaPlayer
extends CharacterBody3D

const HandBody = preload("res://scripts/hand_body.gd")
const WalkAnimator = preload("res://scripts/original_walk_animator.gd")
const PLAYER_MODEL_PATH := "res://assets/character/Gilla_Player.glb"

@export var walk_speed: float = 3.2
@export var gravity: float = 20.0
@export var look_sensitivity: float = 0.003
@export var turn_speed: float = 1.8
@export var movement_mode: int = 0 # 0 = um analógico, 1 = dois analógicos
@export var screen_look_enabled: bool = true
@export var turn_buttons_enabled: bool = true

var left_stick_input: Vector2 = Vector2.ZERO
var right_stick_input: Vector2 = Vector2.ZERO
var hand_rotation_left: Vector2 = Vector2.ZERO
var hand_rotation_right: Vector2 = Vector2.ZERO
var camera: Camera3D
var model: Node3D
var animator
var left_hand
var right_hand
var turn_direction: float = 0.0


func _ready() -> void:
	collision_layer = 2
	collision_mask = 1
	_create_collision_shape()
	_create_camera()
	_create_model()
	_create_hands()
	if not OS.has_feature("mobile"):
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _create_collision_shape() -> void:
	var shape := CapsuleShape3D.new()
	shape.radius = 0.35
	shape.height = 1.8
	var collision := CollisionShape3D.new()
	collision.shape = shape
	collision.position = Vector3(0.0, 0.9, 0.0)
	add_child(collision)


func _create_camera() -> void:
	camera = Camera3D.new()
	camera.name = "FirstPersonCamera"
	camera.position = Vector3(0.0, 1.65, 0.0)
	camera.fov = 75.0
	camera.current = true
	add_child(camera)


func _create_model() -> void:
	var packed := load(PLAYER_MODEL_PATH) as PackedScene
	if packed == null:
		push_warning("Não foi possível carregar o modelo do player: %s" % PLAYER_MODEL_PATH)
		return
	model = packed.instantiate() as Node3D
	if model == null:
		return
	add_child(model)
	# Em primeira pessoa o corpo não deve bloquear a câmera. A animação continua ativa.
	model.visible = false
	animator = WalkAnimator.new()
	animator.name = "OriginalWalkAnimator"
	add_child(animator)
	animator.setup(model)


func _create_hands() -> void:
	left_hand = HandBody.new()
	left_hand.name = "LeftHand"
	left_hand.side = "left"
	left_hand.top_level = true
	add_child(left_hand)
	left_hand.global_position = global_position + Vector3(-0.35, 1.0, -0.6)
	_create_hand_visual(left_hand, Color(0.45, 0.25, 0.12))

	right_hand = HandBody.new()
	right_hand.name = "RightHand"
	right_hand.side = "right"
	right_hand.top_level = true
	add_child(right_hand)
	right_hand.global_position = global_position + Vector3(0.35, 1.0, -0.6)
	_create_hand_visual(right_hand, Color(0.45, 0.25, 0.12))


func _create_hand_visual(hand: CharacterBody3D, color: Color) -> void:
	var visual := MeshInstance3D.new()
	var sphere := SphereMesh.new()
	sphere.radius = 0.1
	sphere.height = 0.22
	visual.mesh = sphere
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	visual.material_override = material
	hand.add_child(visual)


func _physics_process(delta: float) -> void:
	if not is_on_floor():
		velocity.y -= gravity * delta
	elif velocity.y < 0.0:
		velocity.y = -0.5

	_update_hand_targets()
	if movement_mode == 0:
		_one_stick_movement(delta)
	else:
		_two_stick_movement(delta)

	if turn_buttons_enabled and not is_zero_approx(turn_direction):
		var sensitivity_scale := look_sensitivity / 0.003
		rotate_y(turn_direction * turn_speed * sensitivity_scale * delta)

	move_and_slide()
	if animator != null:
		var planar_speed := Vector2(velocity.x, velocity.z).length()
		animator.set_walk_intensity(clampf(planar_speed / walk_speed, 0.0, 1.0))


func _one_stick_movement(delta: float) -> void:
	var input := _get_left_input()
	var direction := transform.basis * Vector3(input.x, 0.0, input.y)
	if direction.length() > 1.0:
		direction = direction.normalized()
	var target_velocity := direction * walk_speed
	velocity.x = move_toward(velocity.x, target_velocity.x, 30.0 * delta)
	velocity.z = move_toward(velocity.z, target_velocity.z, 30.0 * delta)


func _two_stick_movement(delta: float) -> void:
	# O deslocamento das mãos gera locomoção; o stick também serve como fallback.
	var hand_delta: Vector3 = (left_hand.last_displacement + right_hand.last_displacement) * 0.5
	var local_delta: Vector3 = camera.global_transform.basis.inverse() * hand_delta
	var hand_velocity: Vector3 = (
		Vector3(-local_delta.x, 0.0, -local_delta.z) / maxf(delta, 0.001) * 0.7
	)
	var stick_average: Vector2 = (left_stick_input + right_stick_input) * 0.5
	if hand_velocity.length() < 0.15 and absf(stick_average.y) > 0.1:
		hand_velocity = (transform.basis * Vector3(stick_average.x, 0.0, stick_average.y)).normalized()
		hand_velocity *= walk_speed * absf(stick_average.y)
	hand_velocity = hand_velocity.limit_length(walk_speed * 1.4)
	velocity.x = move_toward(velocity.x, hand_velocity.x, 24.0 * delta)
	velocity.z = move_toward(velocity.z, hand_velocity.z, 24.0 * delta)


func _update_hand_targets() -> void:
	if left_hand == null or right_hand == null or camera == null:
		return
	left_hand.visible = movement_mode == 1
	right_hand.visible = movement_mode == 1
	if movement_mode != 1:
		left_hand.set_active(false)
		right_hand.set_active(false)
		return
	left_hand.set_active(true)
	right_hand.set_active(true)
	var basis := camera.global_transform.basis
	var left_offset := Vector3(
		-0.35 + left_stick_input.x * 0.35,
		-0.85 - left_stick_input.y * 0.65,
		-0.65 + left_stick_input.y * 0.45
	)
	var right_offset := Vector3(
		0.35 + right_stick_input.x * 0.35,
		-0.85 - right_stick_input.y * 0.65,
		-0.65 + right_stick_input.y * 0.45
	)
	left_hand.set_target(camera.global_position + basis * left_offset)
	right_hand.set_target(camera.global_position + basis * right_offset)


func _get_left_input() -> Vector2:
	if left_stick_input.length() > 0.01:
		return left_stick_input
	return _read_keyboard_or_gamepad()


func _read_keyboard_or_gamepad() -> Vector2:
	var value := Vector2.ZERO
	if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT):
		value.x -= 1.0
	if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT):
		value.x += 1.0
	if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP):
		value.y -= 1.0
	if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN):
		value.y += 1.0
	if not Input.get_connected_joypads().is_empty():
		value += Vector2(
			Input.get_joy_axis(0, JOY_AXIS_LEFT_X),
			Input.get_joy_axis(0, JOY_AXIS_LEFT_Y)
		)
	return value.limit_length(1.0)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		_apply_look((event as InputEventMouseMotion).relative)
	elif event is InputEventScreenDrag and screen_look_enabled:
		_apply_look((event as InputEventScreenDrag).relative)


func _apply_look(relative: Vector2) -> void:
	rotate_y(-relative.x * look_sensitivity)
	if camera != null:
		camera.rotate_x(-relative.y * look_sensitivity)
		camera.rotation.x = clampf(camera.rotation.x, -1.45, 1.45)


func set_movement_mode(mode: int) -> void:
	movement_mode = clampi(mode, 0, 1)
	if movement_mode == 0:
		left_stick_input = Vector2.ZERO
		right_stick_input = Vector2.ZERO


func set_turn_direction(value: float) -> void:
	turn_direction = clampf(value, -1.0, 1.0)


func set_look_sensitivity(value: float) -> void:
	look_sensitivity = maxf(0.0005, value)


func set_screen_look_enabled(value: bool) -> void:
	screen_look_enabled = value


func set_turn_buttons_enabled(value: bool) -> void:
	turn_buttons_enabled = value
	if not value:
		turn_direction = 0.0


func set_hand_rotation(side: String, value: Vector2) -> void:
	if side == "left":
		hand_rotation_left = value
	else:
		hand_rotation_right = value


func set_finger_curl(side: String, finger: int, amount: float) -> void:
	if animator != null:
		animator.set_finger_curl(side, finger, amount)


func respawn_at(point: Vector3) -> void:
	global_position = point
	velocity = Vector3.ZERO
	if left_hand != null:
		left_hand.global_position = point + Vector3(-0.35, 1.0, -0.6)
	if right_hand != null:
		right_hand.global_position = point + Vector3(0.35, 1.0, -0.6)
