class_name GillaHandBody
extends CharacterBody3D

var side: String = "left"
var target_position: Vector3 = Vector3.ZERO
var active: bool = false
var last_displacement: Vector3 = Vector3.ZERO


func _ready() -> void:
	collision_layer = 4
	collision_mask = 1
	var shape := CapsuleShape3D.new()
	shape.radius = 0.09
	shape.height = 0.28
	var collision := CollisionShape3D.new()
	collision.shape = shape
	add_child(collision)


func set_target(value: Vector3) -> void:
	target_position = value


func set_active(value: bool) -> void:
	active = value
	if not active:
		velocity = Vector3.ZERO
		last_displacement = Vector3.ZERO


func _physics_process(delta: float) -> void:
	if not active:
		last_displacement = Vector3.ZERO
		return
	var desired := (target_position - global_position) * 10.0
	desired = desired.limit_length(6.0)
	velocity = velocity.lerp(desired, clampf(delta * 12.0, 0.0, 1.0))
	var before := global_position
	move_and_slide()
	last_displacement = global_position - before
	if is_on_floor() and velocity.y < 0.0:
		velocity.y = 0.0
	if is_on_wall():
		for index in range(get_slide_collision_count()):
			var collision := get_slide_collision(index)
			velocity = velocity.slide(collision.get_normal())
