const { InstancePrivacy } = require("./instance-privacy");
const { RoomInstance } = require("./room-instance");

class RoomInstanceCollection {
	/** @type {Map<string, RoomInstance[]>} */
	#instancesByRoomId;

	/** @type Map<string, RoomInstance> */
	#instancesByInstanceId;

	/**
	 * 
	 * @param {string} instanceId 
	 * @returns {RoomInstance}
	 */
	getInstanceById(instanceId) {
		return this.#instancesByInstanceId[instanceId];
	}
	
	/**
	 * 
	 * @param {string} roomId 
	 * @returns {RoomInstance}
	 */
	getPublicInstance(roomId) {
		/** @type {RoomInstance[]} */
		const arr = this.#instancesByRoomId[roomId] ?? [];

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
		const keys = Object.keys(this.#instancesByInstanceId);
		for (let index = 0; index < keys.length; index++) {
			/** @type {RoomInstance} */
			const instance = keys[index];
			
			instance.prune();

			if (instance.getTotalPlayerCount() < 1) {
				this.#unregisterInstance(instance);
			}
		}
	}

	/**
	 * 
	 * @param {RoomInstance} instance 
	 */
	#registerInstance(instance) {
		this.#instancesByRoomId[instance.RoomID].push(instance);
		this.#instancesByInstanceId[instance.InstanceID] = instance;
	}

	/**
	 * 
	 * @param {RoomInstance} instance 
	 */
	#unregisterInstance(instance) {
		delete this.#instancesByInstanceId[instance.InstanceID];

		let arr = this.#instancesByRoomId[instance.RoomID];
		arr.splice(arr.indexOf(arr), 1);
	}

	constructor() {
		this.#instancesByRoomId = new Map();
		this.#instancesByInstanceId = new Map();
	}
}

module.exports = {
	RoomInstanceCollection
};
