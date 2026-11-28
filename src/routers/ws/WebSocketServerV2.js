const middleware = require('../../middleware');
const WebSocket = require('ws');
const { WebSocketV2_MessageTemplate } = require("../../index");
const { auditLog, config } = require('../../helpers');

/**
 * @typedef Connection
 * @property {WebSocket.Socket} socket
 * @property {number} version
 * @property {string} instanceId
 * @property {string} roomId
 * @property {string} subroomId
 * @property {string} globalInstanceId
 * @property {string} joinCode
 */

/**
 * @type {Object.<string, Connection>}
 */
var ws_connected_clients = {};

exports.ws_connected_clients = ws_connected_clients;

/**
 * @typedef ConnectedUserData
 * @property {string} uid
 * @property {string} username
 * @property {string} nickname
 * @property {boolean} isAuthenticated
 * @property {string[]} tags
 * @property {boolean} isDeveloper
 */

const WebSocketServerV2 = new WebSocket.Server({ noServer: true });
exports.WebSocketServerV2 = WebSocketServerV2;
WebSocketServerV2.on('connection', (Socket) => {
    /**
     * @type {ConnectedUserData}
     */
    var ConnectedUserData = {
        uid: null,
        username: "",
        nickname: "",
        isAuthenticated: false,
        tags: [],
        isDeveloper: false
    };

    Socket.on('ping', async () => {
        Socket.pong();
    });

    Socket.on('message', async (data) => {
        try {
            var ParsedContent = JSON.parse(data.toString('utf-8'));
        } catch (ex) {
            var send = WebSocketV2_MessageTemplate;
            send.code = "throw_exception";
            send.data = {
                text: "json_parse_failed"
            };

            Socket.send(JSON.stringify(send, null, 5));
            throw ex;
        }

        if (typeof ParsedContent.code != 'string' || typeof ParsedContent.data != 'object')
            return;

        // begin parsing data
        switch (ParsedContent.code) {
        case "authenticate":
            if (ConnectedUserData.isAuthenticated)
                return;

            if (typeof ParsedContent.data.token != 'string') {

                // eslint-disable-next-line no-redeclare
                var send = WebSocketV2_MessageTemplate;
                send.code = "authentication_failed";
                send.data = {
                    reason: "no_token"
                };

                return Socket.close(4003, JSON.stringify(send, null, 5));
            }

            var { success, tokenData, playerData, reason } = await middleware.authenticateToken_internal(ParsedContent.data.token);


            if (!success) {
                // eslint-disable-next-line no-redeclare
                var send = WebSocketV2_MessageTemplate;
                send.code = "authentication_failed";
                send.data = {
                    reason: reason
                };

                return Socket.close(4001, JSON.stringify(send, null, 5));
            }

            if (Object.keys(ws_connected_clients).includes(tokenData.id)) {
                // eslint-disable-next-line no-redeclare
                var send = WebSocketV2_MessageTemplate;
                send.code = "authentication_failed";
                send.data = {
                    reason: "duplicate_connection"
                };

                return Socket.close(4002, JSON.stringify(send, null, 5));
            }

            // all clear to clean up and proceed
            ConnectedUserData.uid = tokenData.id;
            ConnectedUserData.nickname = playerData.public.nickname;
            ConnectedUserData.isAuthenticated = true;
            ConnectedUserData.username = tokenData.username;
            ConnectedUserData.isCreativeToolsBetaProgramMember = playerData.private.availableTags.includes("Creative Tools Beta Program Member");
            ConnectedUserData.isDeveloper = tokenData.developer;
            ConnectedUserData.tags = playerData.private.availableTags;

            var final_send = WebSocketV2_MessageTemplate;
            final_send.code = "authentication_success";
            final_send.data = {
                message: `Welcome back to Compensation VR.\nYou have ${playerData.notifications.length} unread notifications.`
            };

            ws_connected_clients[ConnectedUserData.uid] = {
                socket: Socket,
                version: 2,
                instanceId: null,
                roomId: null,
                subroomId: null,
                globalInstanceId: null,
                joinCode: null
            };

            if (config.debug?.log_connection_events)
            {
                auditLog(`User "${ConnectedUserData.nickname}" / @${ConnectedUserData.username} with ID ${ConnectedUserData.uid} has connected. Online players: ${Object.keys(ws_connected_clients).length}`);
            }
            return Socket.send(JSON.stringify(final_send, null, 5));
        }
    });
    Socket.on('permission-update', async (roomId) => {
        if (roomId != ConnectedUserData.matchmaking_RoomId) return;

        const db = require('../../index').mongoClient.db(config.database.mongodb_database_name);
        const room = await db.collection('rooms').findOne(
            {
                _id: {
                    $eq: roomId,
                    $exists: true
                }
            }
        );

        const role = room.userPermissions[ConnectedUserData.uid] ?? "everyone";
        const permissions = room.rolePermissions[role];

        const send = {
            code: "permission_update",
            data: {
                room_id: roomId,
                new_permissions: permissions
            }
        };

        Socket.send(JSON.stringify(send));
    });
    Socket.on('close', async (code, reason) => {
        console.log(`Socket closed with code ${code} and reason ${reason}`);
        if (!ConnectedUserData.isAuthenticated)
            return;
        if (!Object.keys(ws_connected_clients).includes(ConnectedUserData.uid))
            return;

        if (ws_connected_clients[ConnectedUserData.uid].version !== 2)
            return;

        delete ws_connected_clients[ConnectedUserData.uid];

        if (config.debug?.log_connection_events)
        {
            auditLog(`User "${ConnectedUserData.nickname}" / @${ConnectedUserData.username} with ID ${ConnectedUserData.uid} has disconnected. Currently online players: ${Object.keys(ws_connected_clients).length}`);
        }
    });
    Socket.on('error', (err) => {
        throw err;
    });
});
