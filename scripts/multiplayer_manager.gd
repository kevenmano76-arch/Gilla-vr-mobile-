class_name GillaMultiplayerManager
extends Node

signal status_changed(message: String)
signal remote_transform_received(peer_id: int, position: Vector3, rotation_y: float)

var hosting: bool = false


func _ready() -> void:
	multiplayer.peer_connected.connect(_on_peer_connected)
	multiplayer.peer_disconnected.connect(_on_peer_disconnected)
	multiplayer.connected_to_server.connect(_on_connected_to_server)
	multiplayer.connection_failed.connect(_on_connection_failed)
	multiplayer.server_disconnected.connect(_on_server_disconnected)


func host(port: int = 7000) -> Error:
	var peer := ENetMultiplayerPeer.new()
	var error := peer.create_server(port)
	if error != OK:
		status_changed.emit("Falha ao criar servidor ENet: %s" % error_string(error))
		return error
	multiplayer.multiplayer_peer = peer
	hosting = true
	status_changed.emit("Servidor ENet aberto na porta %d" % port)
	return OK


func join(address: String, port: int = 7000) -> Error:
	var peer := ENetMultiplayerPeer.new()
	var error := peer.create_client(address, port)
	if error != OK:
		status_changed.emit("Falha ao conectar ENet: %s" % error_string(error))
		return error
	multiplayer.multiplayer_peer = peer
	hosting = false
	status_changed.emit("Conectando ao servidor %s:%d" % [address, port])
	return OK


func leave() -> void:
	if multiplayer.multiplayer_peer is ENetMultiplayerPeer:
		(multiplayer.multiplayer_peer as ENetMultiplayerPeer).close()
	hosting = false
	status_changed.emit("Conexão ENet encerrada")


func broadcast_local_transform(position: Vector3, rotation_y: float) -> void:
	if multiplayer.multiplayer_peer is ENetMultiplayerPeer:
		_sync_transform.rpc(position, rotation_y)


@rpc("any_peer", "call_remote", "unreliable")
func _sync_transform(position: Vector3, rotation_y: float) -> void:
	var sender := multiplayer.get_remote_sender_id()
	if multiplayer.is_server():
		_sync_transform.rpc(position, rotation_y)
	else:
		remote_transform_received.emit(sender, position, rotation_y)


func _on_peer_connected(peer_id: int) -> void:
	status_changed.emit("Peer conectado: %d" % peer_id)


func _on_peer_disconnected(peer_id: int) -> void:
	status_changed.emit("Peer desconectado: %d" % peer_id)


func _on_connected_to_server() -> void:
	hosting = false
	status_changed.emit("Conectado ao servidor")


func _on_connection_failed() -> void:
	status_changed.emit("Falha na conexão com o servidor")


func _on_server_disconnected() -> void:
	hosting = false
	status_changed.emit("Servidor desconectou")
