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
	}

	/**
	 * 
	 * @param {string} playerId 
	 * @param {Date} endDate 
	 */
	extendPlayerLease(playerId, endDate) {
		this.#playerLeases[playerId] = endDate;
	}

	/**
	 * 
	 * @param {string} playerId 
	 * @param {Date} leaseEndDate 
	 */
	addPlayer(playerId, leaseEndDate) {
		this.#playerLeases[playerId] = leaseEndDate;
	}

	/**
	 * 
	 * @param {string} playerId 
	 */
	removePlayer(playerId) {
		this.#playerLeases.splice(this.#playerLeases.indexOf(playerId), 1);
	}
	
	getPlayerCount() {
		return this.#playerLeases.length;
	}

	constructor() {
		this.#playerLeases = new Map();
		this.PhotonRoomName = randomBytes(32).toString('hex');
	}
}

module.exports = {
	SubroomInstance
};
