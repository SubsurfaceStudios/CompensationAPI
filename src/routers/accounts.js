const router = require('express').Router();
const helpers = require('../helpers');
const middleware = require('../middleware');
const { authenticateToken_optional } = require('../middleware');
const { PullPlayerData, PushPlayerData, config } = require('../helpers');
const express = require('express');
const Fuse = require('fuse.js');
const { v7 } = require('uuid');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { randomBytes } = require('node:crypto');
const { SESSION_DURATION_DAYS } = require('./sessions');
const jwt = require('jsonwebtoken');
const { INSTANCES } = require('./instances');
const { InstancePrivacy } = require('../instances');

router.use(express.urlencoded({extended: false}));

// Users can now only create 1 account per day.
const accountCreationLimit = rateLimit({
    windowMs: 86400000,
    max: 1,
    legacyHeaders: true,
    standardHeaders: true,
    skipFailedRequests: true,
});

//Call to get the public account data of a user.
router.get("/:id/public", authenticateToken_optional, async (req, res) => {
    const { id } = req.params;
    let data = await helpers.PullPlayerData(id);

    if (!data) {
        return res.status(404).json({
            Success: false,
            Error: {
                Code: "account_not_found",
                Message: `Account with ID of ${id} not found. Please check your request for errors.`
            }
        });
    }
    
    let send = data.public;

    const theirInstance = INSTANCES.getPlayerInstance(id);

    send.presence = {
        online: Boolean(theirInstance),
        roomId: theirInstance?.RoomID,
    };

    if(req.user) {
        const ourInstance = INSTANCES.getPlayerInstance(req.user.id);
        let own = await helpers.PullPlayerData(req.user.id);

        let areAcquaintances = own.private.acquaintances.includes(id);
        let areFriends = own.private.friends.includes(id);
        let areFavoriteFriends = own.private.favoriteFriends.includes(id);

        let friendRequestSent = 
            own.private.friendRequestsSent.includes(id);

        send.social_options = {
            can_send_friend_request:
                !areAcquaintances &&
                !areFriends &&
                !areFavoriteFriends &&
                !friendRequestSent,
            can_make_acquaintance:
                !areAcquaintances &&
                (
                    areFriends ||
                    areFavoriteFriends
                ) &&
                !friendRequestSent,
            can_make_friend:
                !areFriends &&
                (
                    areAcquaintances ||
                    areFavoriteFriends
                ) &&
                !friendRequestSent,
            can_make_favorite_friend:
                !areFavoriteFriends &&
                (
                    areAcquaintances ||
                    areFriends
                ) &&
                !friendRequestSent,
            can_remove_friend:
                (
                    areAcquaintances ||
                    areFriends ||
                    areFavoriteFriends
                ) &&
                !friendRequestSent
        };

        send.matchmaking_options = {
            can_invite: Boolean(theirInstance) && Boolean(ourInstance) && theirInstance != ourInstance,
            can_go_to: Boolean(theirInstance) && theirInstance.Privacy == InstancePrivacy.PUBLIC,
        };

    }

    return res.status(200).json(send);
});

//(Authorized) Call to get the private account data of a user.
router.get("/:id/private", middleware.authenticateToken, async (req, res) => {
    const { id } = req.params;

    if(req.user.id !== id) return res.status(403).send("Token user does not have access to the specified user's private data!");

    const data = await helpers.PullPlayerData(id);
    if(data === null)
        return res.status(404).send(`Account with ID of ${id} not found. Please check your request for typos.`);

    return res.status(200).send(data.private);
});

router.post("/nickname", middleware.authenticateToken, async (req, res) => {
    const { nickname } = req.body;
    var data = await helpers.PullPlayerData(req.user.id);

    data.public.nickname = nickname;

    await helpers.PushPlayerData(req.user.id, data);

    helpers.auditLog(`${req.user.id} changed their nickname to ${nickname}`, false);
    return res.sendStatus(200);
});

router.post("/bio", middleware.authenticateToken, async (req, res) => {
    var { bio } = req.body;

    var data = await helpers.PullPlayerData(req.user.id);

    if(bio.length > 3000) return res.status(400).send("Bio is too long!");

    data.public.bio = bio;
    await helpers.PushPlayerData(req.user.id, data);

    helpers.auditLog(`${req.user.id} changed their bio to ${bio}`, false);

    return res.sendStatus(200);
});

router.post("/tag", middleware.authenticateToken, async (req, res) => {
    const {tag} = req.body;
     
    var data = await helpers.PullPlayerData(req.user.id);
     
    if(!data.private.availableTags.includes(tag)) return res.status(400).send("You do not have access to this tag!");

    data.public.tag = tag;

    await helpers.PushPlayerData(req.user.id, data);

    res.sendStatus(200);
});

router.post("/pronouns", middleware.authenticateToken, async (req, res) => {
    const {pronouns} = req.body;
    if(typeof pronouns != 'number') return res.status(400).send("You did not specify a pronoun to use.");

    var data = await helpers.PullPlayerData(req.user.id);
    const array = ["He/Him", "She/Her", "They/Them", "He/they", "She/they", "He/she", "He/she/they", "Ask me"];

    data.public.pronouns = array[pronouns];
    await helpers.PushPlayerData(req.user.id, data);
    return res.status(200).send();
});

router.post("/report", middleware.authenticateToken, async (req, res) => {
    if(!(Object.keys(req.body).includes("target") && Object.keys(req.body).includes("reason"))) return res.status(400).send("Insufficient data sent!");
    const { target, reason } = req.body;

    var report = {
        timestamp: Date.now(),
        reportingUser: req.user.id,
        reportedUser: target,
        reason: reason
    };

    var reportingData = await helpers.PullPlayerData(req.user.id);

    if(reportingData.auth.reportedUsers.includes(target)) return res.status(400).send("You have already reported this user!");
    if(req.user.id === target) return res.status(403).send("You cannot report yourself.");

    var data = await helpers.PullPlayerData(target);

    data.auth.recievedReports.push(report);

    await helpers.PushPlayerData(target, data);

    reportingData.auth.reportedUsers.push(target);

    await helpers.PushPlayerData(req.user.id, reportingData);

    helpers.auditLog(`!MODERATION! User ${req.user.id} filed a report against user ${target} for the reason of ${reason}`, false);
     
    res.status(200).send("Report successfully applied. Thank you for helping keep Compensation VR safe.");
    await helpers.onPlayerReportedCallback(report);
});

router.get("/search", async (req, res) => {
    var {type, query, case_sensitive} = req.query;
    if(typeof query != 'string') return res.status(400).send("No query specified!");
    if(typeof type != 'string') type = 'username';
    if(typeof case_sensitive != 'string') case_sensitive = false;
    else case_sensitive = case_sensitive === 'true' ? true : false;

    const db = require('../index').mongoClient.db(config.database.mongodb_database_name);
    const all = await db.collection('accounts').find({}).toArray();

    switch (type) {
    case "username":
        type = "public.username";
        break;
    case "nickname":
        type = "public.nickname";
        break;
    case "bio":
        type = "public.bio";
        break;
    default:
        type = "public.username";
        break;
    }

    if (!query) {
        return res.status(200).json(all.map(x => x._id));
    }

    const fuse = new Fuse(all, {
        includeScore: false,
        keys: [type]
    });

    const fuseResult = fuse.search(query);
     
    var finalResults = [];
    fuseResult.map((item) => {
        finalResults.push(item.item._id);
    });
    return res.status(200).json(finalResults);
});

router.post('/invite', middleware.authenticateToken, async (req, res) => {
    void req;
    void res;
    // TODO
});

router.post('/set-pfp/:id', middleware.authenticateToken, async (req, res) => {
    try {
        var client = require('../index').mongoClient;

        var { id } = req.params;

        var image_meta = await client.db(config.database.mongodb_database_name).collection("images").findOne({ _id: { $eq: id, $exists: true } });

        if (image_meta == null) return res.status(404).json({
            code: "image_not_found",
            message: "Unable to find an image with that ID."
        });

        if (image_meta.takenBy.id != req.user.id) return res.status(400).json({
            code: "not_photographer",
            message: "You did not take this photo, so you cannot use it as your profile picture."
        });

        var data = await PullPlayerData(req.user.id);
        data.public.profile_picture_id = id;
        await PushPlayerData(req.user.id, data);

        res.status(200).json({
            code: "success",
            message: "Successfully set profile picture."
        });
    } catch (ex) {
        res.status(500).json({
            code: "internal_error",
            message: "An internal server error occurred and we were unable to set your profile picture. Please try again later."
        });
        throw ex;
    }
});

// POST /api/accounts - registers a new user
router.post('/', accountCreationLimit, async (req, res) => {
    try {
        if (!config?.general?.AcceptingNewUsers ?? true) {
            return res.status(418).json({
                Success: false,
                Error: {
                    Code: "registration_disabled",
                    Message: "This server is not currently accepting new users."
                }
            });
        }

        var { Username: username, Password: password } = req.body;
        const id = v7();
    
        // TODO verify against regex
        if (!username || typeof username != 'string') {
            return res.status(422).json({
                Success: false,
                Error: {
                    Code: "invalid_username",
                    Message: "You did not provide a username, or the username you provided was invalid."
                }
            });
        }

        if (!password || typeof password != 'string') {
            return res.status(422).json({
                Success: false,
                Error: {
                    Code: "invalid_password",
                    Message: "You did not provide a password, or the password you provided was invalid."
                }
            });
        }
    
        const existingAccount = await helpers.getUserID(username);
        if (existingAccount) {
            return res.status(409).json({
                Code: "username_taken",
                Message: "An account already exists with the username you provided. Please select another username."
            });
        }
    
        const data = await helpers.PullPlayerData("ACCT_TEMPLATE");
    
        data.public.nickname = username;
        data.public.username = username;
    
        const HASHED_PASSWORD = bcrypt.hashSync(password, 10);
    
        data.auth.HASHED_PASSWORD = HASHED_PASSWORD;
        data._id = id;

        data.created_at = Date.now();
    
        helpers.PushPlayerData(id, data);

        helpers.auditLog(`Created account ${username} with id ${id}.`, false);
        
        const db = require('../index').mongoClient.db(helpers.config.database.mongodb_database_name);

        // issue session
        const sessionExpiration = new Date();
        sessionExpiration.setDate(sessionExpiration.getDate() + SESSION_DURATION_DAYS);

        const sessionId = randomBytes(64).toString('base64url');
        
        await db.collection('sessions').insertOne({
            _id: sessionId,
            userId: id,
            expires: sessionExpiration,
            userAgent: req.headers['user-agent'],
            ip: req.ip,
        });

        // issue initial access token
        const user = { username: username, id, developer: false };
        
        // 30 minutes, in seconds
        const tokenExpirationTime = 30 * 60;

        const accessToken = jwt.sign(user, helpers.config.authentication.token_secret, { expiresIn: `${tokenExpirationTime}s` });

        return res.status(200).json({
            Success: true,
            Data: {
                Player: {
                    ID: id,
                    Username: username,
                    Nickname: username,
                },
                SpawnRoomID: "apartment", // FIXME this should be the player's unique appt ID
                Session: sessionId,
                Token: {
					Value: accessToken,
					ExpiresIn: 30 * 60, // 30 minutes * 60 seconds per minute
					ExpiresAt: (Date.now() / 1000) + tokenExpirationTime // the unix timestamp of when the token expires
				},
				IsAdmin: false,
            }
        });
    
    } catch (ex) {
        res.status(500).json({
            Success: false,
            Error: {
                Code: "internal_server_error",
                Message: "An internal server error occurred, and we were unable to register your account."
            }
        });
        throw ex;
    }
});

router.get('/:id', authenticateToken_optional, async (req, res) => {
    try {
        let { id } = req.params;

        if (id == "me") {
            if (req.user) {
                id = req.user.id;
            } else {
                return res.status(400).json({
                    Success: false,
                    Error: {
                        Code: "id_me_requires_token",
                        Message: "You cannot use the account ID `me` without providing an authentication token."
                    }
                });
            }
        }

        const db = require('../index').mongoClient.db(config.database.mongodb_database_name);

        const account = await db.collection('accounts').findOne({
            _id: { $eq: id, $exists: true },
        });

        if (!account) {
            return res.status(404).json({
                Success: false,
                Error: {
                    Code: "account_not_found",
                    Message: "The account you specified does not exist."
                }
            });
        }

        let our = null;
        if (req.user) {
            our = await PullPlayerData(req.user.id);
        }

        // replace empty items with their fallbacks, if applicable
        const fallbackItems = config?.cosmetics?.fallback_items ?? {};
        const fallbackSlots = Object.keys(fallbackItems);
        for (let i = 0; i < fallbackSlots.length; ++i) {
            const slot = fallbackSlots[i];

            if (slot in account.public.outfit) {
                continue;
            }

            account.public.outfit[slot] = fallbackItems[slot];
        }
        
        const outfit = {};
        const keys = Object.keys(account.public.outfit);

        for (let i = 0; i < keys.length; ++i) {
            // hair and skin colors handled separately from equippable items now
            if (["player.hair_color", "player.skin_color"].includes(keys[i])) {
                continue;
            }

            const slot = keys[i];
            const item = await db.collection('items').findOne({
                _id: { $eq: account.public.outfit[slot], $exists: true },
            }); 

            outfit[slot] = {
                ID: item._id,
                Name: item.name,

                PrefabID: item.clothing_item_uuid,
                Slot: item.use_slot,

                Price: item.buy_price,
            };

            if (req.user) {
                const ownsItem = Array.isArray(our.econ.inventory)
                    ? our.econ.inventory.includes(item._id)
                    : (our.econ.inventory[item._id] ?? 0) > 0;
                
                const canPurchase =
                    item.is_purchasable &&
                    our.econ.currency > item.buy_price;
                
                outfit[slot].CanEquip = ownsItem && item.equippable;
                outfit[slot].CanPurchaseForSelf = canPurchase && !(item.single_copy && ownsItem);
                outfit[slot].CanGift = canPurchase;
            }
        }

        const createdMs = account.createdAt || 1613061531684;

        const result = {
            ID: account._id,
            CreatedUnixMilliseconds: createdMs,
            CreatedUnixSeconds: createdMs / 1000.0,
            CreatedISO: new Date(createdMs).toISOString(),

            Username: account.public.username,
            Nickname: account.public.nickname,

            Pronouns: account.public.pronouns,
            Tag: account.public.tag,
            Bio: account.public.bio,

            Outfit: outfit,
            OutfitSkinColor: account.public.skin_color ?? config.cosmetics.default_skin_color,
            OutfitHairColor: account.public.hair_color ?? config.cosmetics.default_hair_color,

            Currency: id == req.user?.id ? account.econ.currency : undefined,
        };

        if (req.user) {
            result.IsFriend =
                our.private.friends.includes(id) ||
                our.private.acquaintances.includes(id) ||
                our.private.favoriteFriends.includes(id);
            
            result.IsFavoriteFriend = our.private.favoriteFriends.includes(id);

            const ourInstance = INSTANCES.getPlayerInstance(req.user.id);
            const ourSubroom = ourInstance?.getPlayerSubroomId(req.user.id);
            const theirInstance = INSTANCES.getPlayerInstance(id);
            const theirSubroom = theirInstance?.getPlayerSubroomId(id);

            if (!theirInstance) {
                result.Status = {
                    Online: false
                };
            } else {
                const room = await db.collection('rooms').findOne({
                    _id: { $eq: theirInstance.RoomID, $exists: true, },
                });
                const roomAuthor = await db.collection('accounts').findOne({
                    _id: { $eq: room.creator_id, $exists: true, },
                });

                const differentInstances =
                    ourInstance &&
                    ourInstance.InstanceID != theirInstance.InstanceID &&
                    ourSubroom != theirSubroom;

                result.Status = {
                    Online: true,
                    RoomID: theirInstance.RoomID,

                    RoomName: room?.name,
                    RoomAuthorID: room?.creator_id,
                    RoomAuthorNickname: roomAuthor.public?.nickname,

                    WithYou: ourInstance && !differentInstances,
                    CanGoTo: differentInstances,
                    CanInvite: differentInstances,
                };
            }
        }

        return res.status(200).json({
            Success: true,
            Data: result
        });
    } catch (ex) {
        res.status(500).json({
            Success: false,
            Error: {
                Code: "internal_server_error",
                Message: "An internal server error occurred."
            }
        });
        throw ex;
    }
});

const COLOR_REGEX = /^#([0-9A-F]{3}){1,2}$/i;

// PATCH /api/accounts/me/outfit - updates the requester's outfit, skin color, and hair color
router.patch("/me/outfit", middleware.authenticateToken, async (req, res) => {
    try {
        const { SkinColor: skinColor, HairColor: hairColor, Outfit: outfit } = req.body;

        if (!skinColor && !hairColor && !outfit) {
            // if there's no changes requested, it should succeed in Doing Nothing
            return res.status(200).json({
                Success: true,
                Data: {}
            });
        }

        const $set = {};
        const $unset = {};

        if (skinColor) {
            if (typeof skinColor !== 'string' || !COLOR_REGEX.test(skinColor)) {
                return res.status(422).json({
                    Success: false,
                    Error: {
                        Code: "cannot_parse_skin_color",
                        Message: "The skin color you provided was not a formatted as a valid hex code string."
                    }
                });
            }

            $set["public.skin_color"] = skinColor;
        }

        if (hairColor) {
            if (typeof skinColor !== 'string' || !COLOR_REGEX.test(skinColor)) {
                return res.status(422).json({
                    Success: false,
                    Error: {
                        Code: "cannot_parse_hair_color",
                        Message: "The hair color you provided was not a formatted as a valid hex code string."
                    }
                });
            }

            // TODO only allow the player to set their hair color to natural colors or ones they have purchased

            $set["public.hair_color"] = hairColor;
        }

        if (outfit) {
            if (typeof outfit != 'object') {
                return res.status(422).json({
                    Success: false,
                    Error: {
                        Code: "invalid_outfit",
                        Message: "Parameter `Outfit` must be an object of the form Slot->ItemID."
                    }
                });
            }

            const player = await db.collection('accounts').findOne({ _id: { $eq: req.user.id, $exists: true } });

            const slots = Object.keys(outfit);

            for (let i = 0; i < slots.length; ++i) {
                const slot = slots[i];
                const itemId = outfit[slot];

                // null values will unequip the given slot
                if (itemId == null) {
                    $unset[`public.outfit.${slot}`] = "";
                    continue;
                }

                if (!player.econ.inventory[itemId] || player.econ.inventory[itemId] < 1) {
                    return res.status(409).json({
                        Success: false,
                        Error: {
                            Code: "cannot_equip_item_not_owned",
                            Message: `You have attempted to equip an item with ID ${itemId}, which you do not own.`
                        }
                    });
                }

                $set[`public.outfit.${slot}`] = itemId;
            }
        }

        const db = require('../index').mongoClient.db(config.database.mongodb_database_name);

        await db.collection('accounts').updateOne(
            { _id: { $eq: req.user.id, $exists: true } },
            { $set, $unset },
        );

        return res.status(200).json({
            Success: true,
            Data: {}
        });
    } catch (ex) {
        res.status(500).json({
            Success: false,
            Error: {
                Code: "internal_server_error",
                Message: "An internal server error occurred."
            }
        });
        throw ex;
    }
});

module.exports = router;
