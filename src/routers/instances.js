const router = require('express').Router();
const { config, PullPlayerData } = require('../helpers');
const { RoomInstanceCollection, InstancePrivacy } = require('../instances');
const { authenticateToken } = require('../middleware');

const INSTANCE_LEASE_MINUTES = 2;
const INSTANCES = new RoomInstanceCollection();

// Prune twice per lease interval
setInterval(() => INSTANCES.prune(), (INSTANCE_LEASE_MINUTES / 2.0) * 60 * 1000);

// POST /api/instances
router.post("/", authenticateToken, async (req, res) => {
	try {
		let {
			RoomID: roomId,
			SubroomID: subroomId,
			Mode: mode,
		} = req.body;

		// check room id
		if (!roomId) {
			return res.status(422).json({
				Success: false,
				Error: {
					Code: "missing_room_id",
					Message: "You did not provide a RoomID, which is required for this endpoint."
				}
			});
		}

		// check mode
		if (!mode || typeof (mode) !== 'string') {
			return res.status(422).json({
				Success: false,
				Error: {
					Code: "missing_mode",
					Message: "You did not provide a Mode, which is required for this endpoint."
				}
			});
		}

		// i still hate that this is how we get the DB client
		const db = require('../index').mongoClient.db(config.database.mongodb_database_name);

		const room = await db.collection('rooms').findOne({ _id: { $eq: roomId, $exists: true } });

		// check room exists
		if (!room) {
			return res.status(404).json({
				Success: false,
				Error: {
					Code: "room_not_found",
					Message: "There is no room with the ID you provided."
				}
			});
		}

		// check permissions
		const role = room.userPermissions[req.user.id] || "everyone";
		const permissions = room.rolePermissions[role];

		if (!permissions.viewAndJoin) {
			return res.status(403).json({
				Success: false,
				Error: {
					Code: "forbidden",
					Message: "You do not have access to view and join the room with the ID you provided."
				}
			});
		}

		// use default subroom if subroom id unspecified
		if (!subroomId) {
			subroomId = room.homeSubroomId;
		}

		// check subroom exists
		if (!Object.keys(room.subrooms).includes(subroomId)) {
			return res.status(404).json({
				Success: false,
				Error: {
					Code: "subroom_not_found",
					Message: "There is no subroom of the specified room with the ID you provided."
				}
			});
		}

		const owner = await PullPlayerData(room.creator_id);

		let instance;
		switch (mode.toLowerCase()) {
			case "join-existing-public":
				instance = INSTANCES.getPublicInstance(roomId);
				break;
			case "create-new-public":
				instance = INSTANCES.createPublicInstance(roomId);
				break;
			case "create-new-private":
				instance = INSTANCES.createPrivateInstance(roomId);
				break;
			default:
				return res.status(422).json({
					Success: false,
					Error: {
						Code: "invalid_mode",
						Message: "The mode that you provided was invalid. Valid options are 'join-existing-public', 'create-new-public', 'create-new-private'."
					}
				});
		}

		INSTANCES.setPlayerInstance(req.user.id, instance, subroomId, calculateLeaseEnd());

		const subroom = room.subrooms[subroomId];

		return res.status(200).json({
			Success: true,
			Data: {
				RoomID: roomId,
				SubroomID: subroomId,
				RoomOwnerNickname: owner?.public?.nickname || "Unknown",
				RoomName: room.name,
				PhotonRoomName: instance.getSubroom(subroomId).PhotonRoomName,
				InstanceID: instance.InstanceID,
				BaseSceneID: subroom.versions[subroom.publicVersionId].baseSceneId,
				Permissions: permissions,
			}
		});
	} catch (ex) {
		res.status(500).json({
			Success: false,
			Error: {
				Code: "internal_server_error",
				Message: "An internal server error occurred while processing your request."
			}
		});
		throw ex;
	}
});

// DELETE /api/instances/ - Removes the player from their current instance.
router.delete("/", authenticateToken, async (req, res) => {
	try {
		const userId = req.user.id;

		const instance = INSTANCES.getPlayerInstance(userId);

		if (!instance) {
			return res.status(404).json({
				Success: false,
				Error: {
					Code: "not_in_instance",
					Message: "You are not currently in an instance."
				}
			});
		}

		INSTANCES.removePlayer(userId);

		res.status(200).json({
			Success: true
		});
	} catch (ex) {
		res.status(500).json({
			Success: false,
			Error: {
				Code: "internal_server_error",
				Message: "An internal server error occurred while processing your request."
			}
		});
		throw ex;
	}
});

// POST /api/instances/player/<id>/
router.post("/player/:id/", authenticateToken, async (req, res) => {
    try {
		const { id } = req.params;

		// prevent players from joining themselves
        if (req.user.id.toLowerCase() == id.toLowerCase()) {
            return res.status(422).json({
                Success: false,
                Error: {
                    Code: "cannot_join_self",
                    Message: "You cannot go to yourself."
                }
            });
		}
		
		const db = require('../index').mongoClient.db(config.database.mongodb_database_name);

		const other = await db.collection('accounts').findOne({
			_id: { $eq: id, $exists: true },
		});

		// prevent players from joining others that do not exist
		if (!other) {
			return res.status(404).json({
				Success: false,
				Error: {
					Code: "player_not_found",
					Message: "That player does not exist."
				}
			});
		}

		const instance = INSTANCES.getPlayerInstance(id);
		
		// ensure there is an instance to go to.
		if (!instance) {
			return res.status(409).json({
				Success: false,
				Error: {
					Code: "player_not_online",
					Message: "That player is not currently online.",
				}
			});
		}

		// fetch room data
		const room = await db.collection('rooms').findOne({
			_id: { $eq: instance.RoomID, $exists: true },
		});

		// ensure the room exists
		if (!room) {
			return res.status(404).json({
				Success: false,
				Error: {
					Code: "player_room_gone",
					Message: "That player is in a room that no longer exists."
				}
			});
		}

		const role = room.userPermissions[req.user.id] ?? "everyone";
		const permissions = room.rolePermissions[role];

		if (!permissions.viewAndJoin || instance.Privacy != InstancePrivacy.PUBLIC) {
			// TODO: add another endpoint for invite requests
			return res.status(403).json({
				Success: false,
				Error: {
					Code: "room_not_public",
					Message: "That player is in a private instance."
				}
			});
		}

		const owner = await db.collection('accounts').findOne({
			_id: { $eq: room.creator_id, $exists: true, }
		});

		const subroomId = instance.getPlayerSubroomId(id);
		const subroom = room.subrooms[subroomId];
		
		INSTANCES.setPlayerInstance(req.user.id, instance, subroomId, calculateLeaseEnd());

		return res.status(200).json({
			Success: true,
			Data: {
				RoomID: instance.RoomID,
				SubroomID: subroomId,
				RoomOwnerNickname: owner?.public?.nickname || "Unknown",
				RoomName: room.name,
				PhotonRoomName: instance.getSubroom(subroomId).PhotonRoomName,
				InstanceID: instance.InstanceID,
				BaseSceneID: subroom.versions[subroom.publicVersionId].baseSceneId,
				Permissions: permissions,
			}
		});
    } catch (ex) {
        res.status(500).json({
            Success: false,
            Error: {
                Code: "internal_server_error",
                Message: "An error occurred, and we were unable to fulfill your request."
            }
        });
        throw ex;
    }
});

// POST /api/instances/heartbeat
router.post("/heartbeat", authenticateToken, async (req, res) => {
	try {
		const end = calculateLeaseEnd();

		const success = INSTANCES.extendPlayerLease(req.user.id, end);

		if (success) {
			res.status(200).json({
				Success: true,
				Data: {
					TTL: 60 * INSTANCE_LEASE_MINUTES * 0.25, // measured in seconds
				}
			});
		} else {
			res.status(404).json({
				Success: false,
				Error: {
					Code: "not_in_instance",
					Message: "You are not currently in an instance."
				}
			});
		}
	} catch (ex) {
		res.status(500).json({
			Success: false,
			Error: {
				Code: "internal_server_error",
				Message: "An internal server error occurred while processing your request."
			}
		});
		throw ex;
	}
});

function calculateLeaseEnd() {
	let end = new Date();
	end.setMinutes(end.getMinutes() + INSTANCE_LEASE_MINUTES);
	return end;
}

module.exports = {
	router,
	INSTANCES,
	INSTANCE_LEASE_MINUTES,
	calculateLeaseEnd,
};