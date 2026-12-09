const { randomBytes } = require('node:crypto');

class SubroomInstance {
	/** @type {string} */
	PhotonRoomName;
	
	/** @type {Map<string, Date>} */
	#playerLeases;

	/**
	 * @returns {string[]} The list of player IDs removed while pruning.
	 */
	prune() {
		let now = new Date();
		let removed = [];

		this.#playerLeases.forEach((value, key, map) => {
			if (value <= now) {
				map.delete(key);
				removed.push(key);
			}
		}, this);

		return removed;
	}

	/**
	 * 
	 * @param {string} playerId 
	 * @param {Date} endDate 
	 */
	extendPlayerLease(playerId, endDate) {
		this.#playerLeases.set(playerId, endDate);
	}

	/**
	 * 
	 * @param {string} playerId 
	 * @param {Date} leaseEndDate 
	 */
	addPlayer(playerId, leaseEndDate) {
		this.#playerLeases.set(playerId, leaseEndDate);
	}

	/**
	 * 
	 * @param {string} playerId 
	 */
	removePlayer(playerId) {
		this.#playerLeases.delete(playerId);
	}
	
	getPlayerCount() {
		return this.#playerLeases.size;
	}

	constructor() {
		this.#playerLeases = new Map();
		this.PhotonRoomName = randomBytes(32).toString('hex');
	}
}

module.exports = {
	SubroomInstance
};
