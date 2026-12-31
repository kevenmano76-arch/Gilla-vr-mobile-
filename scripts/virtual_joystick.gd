class_name VirtualJoystick
extends Control

signal value_changed(value: Vector2)

@export var radius: float = 70.0
@export var enabled: bool = true

var value: Vector2 = Vector2.ZERO
var _active_finger: int = -1
var _using_mouse: bool = false


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_STOP
	custom_minimum_size = Vector2(radius * 2.0, radius * 2.0)
	set_process_input(true)
	queue_redraw()


func _input(event: InputEvent) -> void:
	if not enabled or not is_visible_in_tree():
		return

	if event is InputEventScreenTouch:
		var touch := event as InputEventScreenTouch
		if touch.pressed:
			if _active_finger == -1 and get_global_rect().has_point(touch.position):
				_active_finger = touch.index
				_update_from_position(touch.position)
				get_viewport().set_input_as_handled()
		elif touch.index == _active_finger:
			_active_finger = -1
			_set_value(Vector2.ZERO)
			get_viewport().set_input_as_handled()
	elif event is InputEventScreenDrag:
		var drag := event as InputEventScreenDrag
		if drag.index == _active_finger:
			_update_from_position(drag.position)
			get_viewport().set_input_as_handled()
	elif event is InputEventMouseButton:
		var mouse := event as InputEventMouseButton
		if mouse.button_index == MOUSE_BUTTON_LEFT:
			if mouse.pressed and get_global_rect().has_point(mouse.position):
				_using_mouse = true
				_update_from_position(mouse.position)
			elif not mouse.pressed and _using_mouse:
				_using_mouse = false
				_set_value(Vector2.ZERO)
	elif event is InputEventMouseMotion and _using_mouse:
		_update_from_position((event as InputEventMouseMotion).position)


func _update_from_position(global_position: Vector2) -> void:
	var center := get_global_rect().get_center()
	var direction := (global_position - center) / maxf(radius, 1.0)
	_set_value(direction.limit_length(1.0))


func _set_value(new_value: Vector2) -> void:
	if value.is_equal_approx(new_value):
		return
	value = new_value
	value_changed.emit(value)
	queue_redraw()


func reset() -> void:
	_active_finger = -1
	_using_mouse = false
	_set_value(Vector2.ZERO)


func _draw() -> void:
	var center := size * 0.5
	draw_circle(center, radius, Color(0.08, 0.08, 0.1, 0.42))
	draw_arc(center, radius, 0.0, TAU, 48, Color(1, 1, 1, 0.45), 2.0)
	var knob_center := center + value * radius * 0.48
	draw_circle(knob_center, radius * 0.32, Color(0.85, 0.85, 0.9, 0.75))
