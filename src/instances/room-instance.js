const { v7 } = require("uuid");
const { SubroomInstance } = require('./subroom-instance');

/**
 * @typedef {import("./instance-privacy.js").InstancePrivacy} InstancePrivacy
 */

class RoomInstance {
	/** @type {string} */
	RoomID;

	/** @type {string} */
	InstanceID;

	/** @type {InstancePrivacy} */
	Privacy;

	/** @type {Map<string, SubroomInstance>} */
	#subrooms;

	/** @type {Map<string, string>} */
	#playerSubrooms;

	/**
	 * 
	 * @param {string} playerId 
	 * @param {string} subroomId 
	 * @param {Date} leaseEndDate
	 */
	addPlayer(playerId, subroomId, leaseEndDate) {
		if (this.#playerSubrooms.has(playerId)) {
			this.#subrooms[this.#playerSubrooms[playerId]].removePlayer(playerId);
		}

		// ensure there is always an instance of the specified subroom
		if (!this.#subrooms.has(subroomId)) {
			this.#subrooms[subroomId] = new SubroomInstance();
		}

		this.#subrooms[subroomId].addPlayer(playerId, leaseEndDate);
		this.#playerSubrooms[playerId] = subroomId;
	}

	removePlayer(playerId) {
		let subroomId = this.#playerSubrooms[playerId];

		this.#subrooms[subroomId].removePlayer(playerId);

		if (this.#subrooms[subroomId].getPlayerCount() < 1) {
			delete this.#subrooms[subroomId];
		}

		delete this.#playerSubrooms[playerId];
	}

	getSubroom(subroomId) {
		return this.#subrooms[subroomId];
	}

	getTotalPlayerCount() {
		return this.#playerSubrooms.size;
	}

	/**
	 * @param {string} playerId 
	 * @param {Date} endDate 
	 */
	extendPlayerLease(playerId, endDate) {
		let subroomId = this.#playerSubrooms[playerId];

		this.#subrooms[subroomId].extendPlayerLease(playerId, endDate);
	}

	/**
	 * Removes all players with expired leases from the subrooms of this room instance.
	 */
	prune() {
		this.#subrooms.forEach((subroom, key, map) => {
			let prunedIds = subroom.prune();
			this.#pruneIds(prunedIds);

			if (subroom.getPlayerCount() < 1) {
				map.delete(key);
			}
		});
	}

	/**
	 * 
	 * @param {string[]} ids 
	 */
	#pruneIds(ids) {
		ids.forEach(id => {
			delete this.#playerSubrooms[id];
		});
	}

	/**
	 * Creates a new RoomInstance with an auto-generated InstanceID
	 * and a provided RoomID.
	 * @param {string} roomId 
	 * @param {InstancePrivacy} privacy
	 */
	constructor(roomId, privacy) {
		this.RoomID = roomId;
		this.InstanceID = v7();
		this.Privacy = privacy;
		this.#subrooms = {};
		this.#playerSubrooms = {};
	}
}

module.exports = {
	RoomInstance,
};
