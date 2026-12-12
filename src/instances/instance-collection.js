const { InstancePrivacy } = require("./instance-privacy");
const { RoomInstance } = require("./room-instance");

/**
 * This whole system is profoundly inefficient and won't scale (unlike /dev/null),
 * but it should be sufficient until we move to the new API (fingers crossed, soon).
 */
class RoomInstanceCollection {
	/** @type {Map<string, RoomInstance[]>} */
	#instancesByRoomId;

	/** @type {Map<string, RoomInstance>} */
	#instancesByInstanceId;

	/** @type {Map<string, RoomInstance>} */
	#instancesByPlayerId;

	/**
	 * 
	 * @param {string} playerId 
	 * @returns RoomInstance
	 */
	getPlayerInstance(playerId) {
		return this.#instancesByPlayerId.get(playerId);
	}

	/**
	 * 
	 * @param {string} playerId 
	 * @param {RoomInstance} instance 
	 * @param {string} subroomId 
	 * @param {Date} leaseEndDate 
	 */
	setPlayerInstance(playerId, instance, subroomId, leaseEndDate) {
		const currentInstance = this.#instancesByPlayerId.get(playerId);

		if (currentInstance) {
			currentInstance.removePlayer(playerId);
		}

		this.#instancesByPlayerId.set(playerId, instance);
		instance.addPlayer(playerId, subroomId, leaseEndDate);
	}

	/**
	 * 
	 * @param {string} playerId 
	 */
	removePlayer(playerId) {
		const currentInstance = this.#instancesByPlayerId.get(playerId);

		currentInstance.removePlayer(playerId);
		this.#instancesByPlayerId.delete(playerId);
	}

	/**
	 * 
	 * @param {string} playerId 
	 * @param {Date} leaseEndDate 
	 * @returns {boolean} Whether or not the player is actually in an instance.
	 */
	extendPlayerLease(playerId, leaseEndDate) {
		const instance = this.#instancesByPlayerId.get(playerId);

		if (!instance) {
			return false;
		}

		instance.extendPlayerLease(playerId, leaseEndDate);
		return true;
	}

	/**
	 * 
	 * @param {string} instanceId 
	 * @returns {RoomInstance}
	 */
	getInstanceById(instanceId) {
		return this.#instancesByInstanceId.get(instanceId);
	}
	
	/**
	 * 
	 * @param {string} roomId 
	 * @returns {RoomInstance}
	 */
	getPublicInstance(roomId) {
		/** @type {RoomInstance[]} */
		const arr = this.#instancesByRoomId.get(roomId) ?? [];

		arr.sort((a, b) => b.getTotalPlayerCount() - a.getTotalPlayerCount());

		for (let index = 0; index < arr.length; index++) {
			const instance = arr[index];
			
			if (instance.Privacy != InstancePrivacy.PUBLIC) {
				continue;
			}

			// TODO check if instance is full, though this requires knowledge of the subroom

			return instance;
		}

		return this.createPublicInstance(roomId);
	}

	/**
	 * 
	 * @param {string} roomId 
	 * @returns {RoomInstance}
	 */
	createPublicInstance(roomId) {
		let instance = new RoomInstance(roomId, InstancePrivacy.PUBLIC);
		this.#registerInstance(instance);
		return instance;
	}

	/**
	 * 
	 * @param {string} roomId 
	 * @returns {RoomInstance}
	 */
	createPrivateInstance(roomId) {
		let instance = new RoomInstance(roomId, InstancePrivacy.PRIVATE);
		this.#registerInstance(instance);
		return instance;
	}

	prune() {
		for (const key of this.#instancesByInstanceId.keys()) {
			/** @type {RoomInstance} */
			const instance = this.#instancesByInstanceId.get(key);
			
			const ids = instance.prune();

			if (instance.getTotalPlayerCount() < 1) {
				this.#unregisterInstance(instance);
			}

			ids.forEach(id => {
				this.#instancesByPlayerId.delete(id);
			}, this);
		}
	}

	/**
	 * 
	 * @param {RoomInstance} instance 
	 */
	#registerInstance(instance) {
		if (!this.#instancesByRoomId.has(instance.RoomID)) {
			this.#instancesByRoomId.set(instance.RoomID, []);
		}
		this.#instancesByRoomId.get(instance.RoomID).push(instance);

		this.#instancesByInstanceId.set(instance.InstanceID, instance);
	}

	/**
	 * 
	 * @param {RoomInstance} instance 
	 */
	#unregisterInstance(instance) {
		this.#instancesByInstanceId.delete(instance.InstanceID);

		let arr = this.#instancesByRoomId.get(instance.RoomID);
		arr.splice(arr.indexOf(instance), 1);
		if (arr.length < 1) {
			this.#instancesByRoomId.delete(instance.RoomID);
		}
	}

	constructor() {
		this.#instancesByRoomId = new Map();
		this.#instancesByInstanceId = new Map();
		this.#instancesByPlayerId = new Map();
	}
}

module.exports = {
	RoomInstanceCollection
};
