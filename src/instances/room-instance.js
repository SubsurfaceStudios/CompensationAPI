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
			this.#subrooms.get(this.#playerSubrooms.get(playerId)).removePlayer(playerId);
		}

		// ensure there is always an instance of the specified subroom
		if (!this.#subrooms.has(subroomId)) {
			this.#subrooms.set(subroomId, new SubroomInstance());
		}

		this.#subrooms.get(subroomId).addPlayer(playerId, leaseEndDate);
		this.#playerSubrooms.set(playerId, subroomId);
	}

	/**
	 * 
	 * @param {string} playerId 
	 */
	removePlayer(playerId) {
		let subroomId = this.#playerSubrooms.get(playerId);

		this.#subrooms.get(subroomId).removePlayer(playerId);

		if (this.#subrooms.get(subroomId).getPlayerCount() < 1) {
			this.#subrooms.delete(subroomId);
		}

		this.#playerSubrooms.delete(playerId);
	}

	/**
	 * 
	 * @param {string} subroomId 
	 * @returns {SubroomInstance}
	 */
	getSubroom(subroomId) {
		return this.#subrooms.get(subroomId);
	}

	/**
	 * 
	 * @param {string} playerId 
	 * @returns {string}
	 */
	getPlayerSubroomId(playerId) {
		return this.#playerSubrooms.get(playerId);
	}

	/**
	 * 
	 * @returns {number}
	 */
	getTotalPlayerCount() {
		return this.#playerSubrooms.size;
	}

	/**
	 * @param {string} playerId 
	 * @param {Date} endDate 
	 */
	extendPlayerLease(playerId, endDate) {
		let subroomId = this.#playerSubrooms.get(playerId);

		this.#subrooms.get(subroomId).extendPlayerLease(playerId, endDate);
	}

	/**
	 * Removes all players with expired leases from the subrooms of this room instance.
	 * @returns {string[]}
	 */
	prune() {
		let ids = [];

		this.#subrooms.forEach((subroom, key, map) => {
			let prunedIds = subroom.prune();
			this.#pruneIds(prunedIds);

			ids.push(...prunedIds);

			if (subroom.getPlayerCount() < 1) {
				map.delete(key);
			}
		}, this);

		return ids;
	}

	/**
	 * 
	 * @param {string[]} ids 
	 */
	#pruneIds(ids) {
		ids.forEach(id => {
			this.#playerSubrooms.delete(id);
		}, this);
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
		this.#subrooms = new Map();
		this.#playerSubrooms = new Map();
	}
}

module.exports = {
	RoomInstance,
};
