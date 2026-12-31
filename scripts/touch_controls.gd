extends CanvasLayer

const Joystick = preload("res://scripts/virtual_joystick.gd")
const SETTINGS_PATH := "user://gilla_settings.cfg"

var player
var multiplayer_manager
var root: Control
var left_stick: VirtualJoystick
var right_stick: VirtualJoystick
var hand_left_stick: VirtualJoystick
var hand_right_stick: VirtualJoystick
var settings_panel: PanelContainer
var hand_panel: PanelContainer
var mode_option: OptionButton
var sensitivity_slider: HSlider
var turn_check: CheckButton
var screen_check: CheckButton
var edit_layout_button: Button
var server_address: LineEdit
var multiplayer_status: Label
var turn_left_button: Button
var turn_right_button: Button

var _layout_buttons: Array[Button] = []
var _dragged_button: Button
var _layout_editing: bool = false
var _hand_open: bool = false
var _loading_settings: bool = false


func setup(player_ref, multiplayer_ref = null) -> void:
	player = player_ref
	multiplayer_manager = multiplayer_ref


func _ready() -> void:
	layer = 20
	_build_ui()
	_load_settings()


func _build_ui() -> void:
	root = Control.new()
	root.name = "TouchRoot"
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)

	left_stick = _make_joystick("LeftStick", true)
	left_stick.value_changed.connect(_on_left_stick_changed)
	right_stick = _make_joystick("RightStick", false)
	right_stick.value_changed.connect(_on_right_stick_changed)
	right_stick.visible = false

	var config_button := _make_root_button(
		"Config", "ConfigButton", Vector2(1140, 20), Vector2(110, 48)
	)
	config_button.pressed.connect(_toggle_settings)
	var hand_button := _make_root_button("Mão", "HandButton", Vector2(1010, 20), Vector2(110, 48))
	hand_button.pressed.connect(_toggle_hand_panel)

	turn_left_button = _make_root_button("Esq", "TurnLeft", Vector2(500, 640), Vector2(90, 48))
	turn_left_button.button_down.connect(_on_turn_left_down)
	turn_left_button.button_up.connect(_on_turn_buttons_up)
	turn_right_button = _make_root_button("Dir", "TurnRight", Vector2(690, 640), Vector2(90, 48))
	turn_right_button.button_down.connect(_on_turn_right_down)
	turn_right_button.button_up.connect(_on_turn_buttons_up)

	_build_settings_panel()
	_build_hand_panel()


func _make_joystick(node_name: String, is_left: bool) -> VirtualJoystick:
	var joystick := Joystick.new()
	joystick.name = node_name
	joystick.anchor_top = 1.0
	joystick.anchor_bottom = 1.0
	if is_left:
		joystick.anchor_left = 0.0
		joystick.anchor_right = 0.0
		joystick.offset_left = 36.0
		joystick.offset_right = 236.0
	else:
		joystick.anchor_left = 1.0
		joystick.anchor_right = 1.0
		joystick.offset_left = -236.0
		joystick.offset_right = -36.0
	joystick.offset_top = -236.0
	joystick.offset_bottom = -36.0
	root.add_child(joystick)
	return joystick


func _make_root_button(
	text: String,
	node_name: String,
	button_position: Vector2,
	button_size: Vector2
) -> Button:
	var button := Button.new()
	button.name = node_name
	button.text = text
	button.position = button_position
	button.size = button_size
	root.add_child(button)
	_layout_buttons.append(button)
	button.gui_input.connect(_on_layout_button_input.bind(button))
	return button


func _build_settings_panel() -> void:
	settings_panel = PanelContainer.new()
	settings_panel.name = "SettingsPanel"
	settings_panel.position = Vector2(330, 20)
	settings_panel.size = Vector2(500, 430)
	settings_panel.visible = false
	root.add_child(settings_panel)
	var box := VBoxContainer.new()
	settings_panel.add_child(box)
	var title := Label.new()
	title.text = "Configurações"
	box.add_child(title)

	mode_option = OptionButton.new()
	mode_option.add_item("Um analógico", 0)
	mode_option.add_item("Dois analógicos", 1)
	mode_option.item_selected.connect(_on_mode_selected)
	box.add_child(mode_option)

	sensitivity_slider = HSlider.new()
	sensitivity_slider.min_value = 0.2
	sensitivity_slider.max_value = 3.0
	sensitivity_slider.step = 0.1
	sensitivity_slider.value = 1.0
	sensitivity_slider.value_changed.connect(_on_sensitivity_changed)
	box.add_child(sensitivity_slider)

	turn_check = CheckButton.new()
	turn_check.text = "Botões de virar"
	turn_check.button_pressed = true
	turn_check.toggled.connect(_on_turn_toggled)
	box.add_child(turn_check)

	screen_check = CheckButton.new()
	screen_check.text = "Arrastar tela para olhar"
	screen_check.button_pressed = true
	screen_check.toggled.connect(_on_screen_toggled)
	box.add_child(screen_check)

	edit_layout_button = Button.new()
	edit_layout_button.text = "Editar posição dos botões"
	edit_layout_button.pressed.connect(_toggle_layout_edit)
	box.add_child(edit_layout_button)
	var save_button := Button.new()
	save_button.text = "Salvar configurações"
	save_button.pressed.connect(_save_all)
	box.add_child(save_button)

	server_address = LineEdit.new()
	server_address.placeholder_text = "IP do servidor ENet"
	box.add_child(server_address)
	var network_row := HBoxContainer.new()
	box.add_child(network_row)
	var host_button := Button.new()
	host_button.text = "Host ENet"
	host_button.pressed.connect(_on_host_pressed)
	network_row.add_child(host_button)
	var join_button := Button.new()
	join_button.text = "Entrar ENet"
	join_button.pressed.connect(_on_join_pressed)
	network_row.add_child(join_button)
	multiplayer_status = Label.new()
	multiplayer_status.text = "Multiplayer offline"
	box.add_child(multiplayer_status)
	if multiplayer_manager != null:
		multiplayer_manager.status_changed.connect(_on_multiplayer_status)


func _build_hand_panel() -> void:
	hand_panel = PanelContainer.new()
	hand_panel.name = "HandPanel"
	hand_panel.position = Vector2(330, 300)
	hand_panel.size = Vector2(500, 360)
	hand_panel.visible = false
	root.add_child(hand_panel)
	var box := VBoxContainer.new()
	hand_panel.add_child(box)
	var title := Label.new()
	title.text = "Mãos e dedos"
	box.add_child(title)

	var rotation_row := HBoxContainer.new()
	box.add_child(rotation_row)
	hand_left_stick = _make_small_joystick("HandLeftRotation", 45.0)
	hand_left_stick.value_changed.connect(_on_hand_rotation_changed.bind("left"))
	rotation_row.add_child(hand_left_stick)
	hand_right_stick = _make_small_joystick("HandRightRotation", 45.0)
	hand_right_stick.value_changed.connect(_on_hand_rotation_changed.bind("right"))
	rotation_row.add_child(hand_right_stick)

	var fingers_grid := GridContainer.new()
	fingers_grid.columns = 3
	box.add_child(fingers_grid)
	for side in ["left", "right"]:
		for finger in [1, 2, 3]:
			var finger_button := Button.new()
			finger_button.text = "%s D%d" % [side.substr(0, 1).to_upper(), finger]
			finger_button.toggle_mode = true
			finger_button.button_down.connect(_on_finger_down.bind(side, finger))
			finger_button.button_up.connect(_on_finger_up.bind(side, finger))
			fingers_grid.add_child(finger_button)


func _make_small_joystick(node_name: String, joystick_radius: float) -> VirtualJoystick:
	var joystick := Joystick.new()
	joystick.name = node_name
	joystick.radius = joystick_radius
	return joystick


func _on_host_pressed() -> void:
	if multiplayer_manager != null:
		multiplayer_manager.host()


func _on_join_pressed() -> void:
	if multiplayer_manager != null:
		multiplayer_manager.join(server_address.text)


func _on_multiplayer_status(message: String) -> void:
	if multiplayer_status != null:
		multiplayer_status.text = message


func _toggle_settings() -> void:
	settings_panel.visible = not settings_panel.visible
	var input_enabled := not settings_panel.visible
	left_stick.enabled = input_enabled
	right_stick.enabled = input_enabled
	hand_left_stick.enabled = input_enabled
	hand_right_stick.enabled = input_enabled
	if settings_panel.visible:
		hand_panel.visible = false
		_hand_open = false


func _toggle_hand_panel() -> void:
	if player == null or player.movement_mode != 1:
		return
	_hand_open = not _hand_open
	hand_panel.visible = _hand_open and not settings_panel.visible


func _on_mode_selected(index: int) -> void:
	if player == null:
		return
	player.set_movement_mode(index)
	left_stick.reset()
	right_stick.reset()
	right_stick.visible = index == 1
	hand_panel.visible = false
	_hand_open = false
	if not _loading_settings:
		_save_all()


func _on_sensitivity_changed(value: float) -> void:
	if player != null:
		player.set_look_sensitivity(0.003 * value)


func _on_turn_toggled(pressed: bool) -> void:
	if player != null:
		player.set_turn_buttons_enabled(pressed)
	turn_left_button.visible = pressed
	turn_right_button.visible = pressed


func _on_screen_toggled(pressed: bool) -> void:
	if player != null:
		player.set_screen_look_enabled(pressed)


func _on_left_stick_changed(value: Vector2) -> void:
	if player != null:
		player.left_stick_input = value


func _on_right_stick_changed(value: Vector2) -> void:
	if player != null:
		player.right_stick_input = value


func _on_hand_rotation_changed(value: Vector2, side: String) -> void:
	if player != null:
		player.set_hand_rotation(side, value)


func _on_finger_down(side: String, finger: int) -> void:
	if player != null:
		player.set_finger_curl(side, finger, 1.0)


func _on_finger_up(side: String, finger: int) -> void:
	if player != null:
		player.set_finger_curl(side, finger, 0.0)


func _on_turn_left_down() -> void:
	if player != null and player.turn_buttons_enabled:
		player.set_turn_direction(-1.0)


func _on_turn_right_down() -> void:
	if player != null and player.turn_buttons_enabled:
		player.set_turn_direction(1.0)


func _on_turn_buttons_up() -> void:
	if player != null:
		player.set_turn_direction(0.0)


func _toggle_layout_edit() -> void:
	_layout_editing = not _layout_editing
	edit_layout_button.text = "Cancelar edição" if _layout_editing else "Editar posição dos botões"


func _on_layout_button_input(event: InputEvent, button: Button) -> void:
	if not _layout_editing:
		return
	if event is InputEventMouseButton:
		var mouse := event as InputEventMouseButton
		if mouse.button_index == MOUSE_BUTTON_LEFT:
			_dragged_button = button if mouse.pressed else null
	elif event is InputEventScreenTouch:
		var touch := event as InputEventScreenTouch
		_dragged_button = button if touch.pressed else null
	elif _dragged_button == button and (
		event is InputEventMouseMotion or event is InputEventScreenDrag
	):
		var relative := Vector2.ZERO
		if event is InputEventMouseMotion:
			relative = (event as InputEventMouseMotion).relative
		else:
			relative = (event as InputEventScreenDrag).relative
		button.position += relative


func _save_all() -> void:
	if player == null:
		return
	var config := ConfigFile.new()
	config.load(SETTINGS_PATH)
	config.set_value("settings", "mode", player.movement_mode)
	config.set_value("settings", "sensitivity", sensitivity_slider.value)
	config.set_value("settings", "turn_buttons", turn_check.button_pressed)
	config.set_value("settings", "screen_look", screen_check.button_pressed)
	for button in _layout_buttons:
		config.set_value("layout", button.name, [button.position.x, button.position.y])
	config.save(SETTINGS_PATH)


func _load_settings() -> void:
	var config := ConfigFile.new()
	if config.load(SETTINGS_PATH) != OK:
		return
	_loading_settings = true
	var mode := int(config.get_value("settings", "mode", 0))
	mode_option.select(mode)
	_on_mode_selected(mode)
	sensitivity_slider.value = float(config.get_value("settings", "sensitivity", 1.0))
	_on_sensitivity_changed(sensitivity_slider.value)
	turn_check.button_pressed = bool(config.get_value("settings", "turn_buttons", true))
	_on_turn_toggled(turn_check.button_pressed)
	screen_check.button_pressed = bool(config.get_value("settings", "screen_look", true))
	_on_screen_toggled(screen_check.button_pressed)
	for button in _layout_buttons:
		if config.has_section_key("layout", button.name):
			var saved: Array = config.get_value("layout", button.name)
			if saved.size() == 2:
				button.position = Vector2(saved[0], saved[1])
	_loading_settings = false
