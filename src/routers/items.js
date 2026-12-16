const router = require('express').Router();
const helpers = require('../helpers.js');
const config = helpers.config;
const middleware = require('../middleware.js');
const seedrandom = require('seedrandom');

// GET /api/items/ - Lists all items
router.get("/", middleware.authenticateToken_optional, async (req, res) => {
    try {
        const client = require('../index.js').mongoClient.db(config.database.mongodb_database_name);

        const filter = {};

        let playerData = null;
        if (req.user) {
            playerData = await helpers.PullPlayerData(req.user.id);

            if (req.query.mine == "true") {
                const keys = Object.keys(playerData.econ.inventory).filter(x => playerData.econ.inventory[x] > 0);
                filter._id = { $in: keys };
            }

        }
        
        if (req.query.slot) {
            filter.use_slot = { $eq: req.query.slot };
        }

        const list =
            await client
                .collection("items")
                .find(filter)
                .sort({
                    _id: 1
                })
                .map(item => {
                    const result = {
                        // General info
                        ID: item._id,
                        Name: item.name,

                        // Equip info
                        PrefabID: item.clothing_item_uuid,
                        Slot: item.use_slot,
                        
                        // Purchase info
                        Price: item.buy_price,
                    };

                    if (req.user) {
                        const ownsItem = Array.isArray(playerData.econ.inventory)
                            ? playerData.econ.inventory.includes(item._id)
                            : (playerData.econ.inventory[item._id] ?? 0) > 0;
                        
                        const canPurchase =
                            item.is_purchasable &&
                            playerData.econ.currency > item.buy_price;
                        
                        item.CanEquip = ownsItem && item.equippable;
                        item.CanPurchaseForSelf = canPurchase && !(item.single_copy && ownsItem);
                        item.CanGift = canPurchase;
                    }

                    return result;
                })
                .toArray();
        
        return res.status(200).json({
            Success: true,
            Data: list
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

router.get("/featured", middleware.authenticateToken, async (req, res) => {
    const DAILY_COUNT = 10;
    const WEEKLY_COUNT = 10;
    const MONTHLY_COUNT = 5;

    try {
        const db = require('../index.js').mongoClient.db(config.database.mongodb_database_name);

        const player = await helpers.PullPlayerData(req.user.id);

        const results = await db
            .collection('items')
            .find({
                // exclude the "no XYZ" items
                _id: { $exists: true, $nin: ["71", "35", "28", "36"] },
                // only jackets, undershirts, and pins for now
                use_slot: { $in: ["player.equip_slot.jacket", "player.equip_slot.undershirt", "player.equip_slot.pin"], },
                // only feature purchasable items
                is_purchasable: { $eq: true, },
            })
            .sort({ _id: 1 })
            .toArray();

        // TODO this can (and should) be done much better, but we're in a major crunch rn so it needs to wait
        const dailySeed = Math.floor(Date.now() / (1000.0 * 60.0 * 60.0 * 24.0));
        const weeklySeed = Math.floor(dailySeed / 7.0);
        const monthlySeed = Math.floor(weeklySeed / 4);

        const daily = [];
        const weekly = [];
        const monthly = [];

        let rng = seedrandom(monthlySeed.toString());
        for (let i = 0; i < MONTHLY_COUNT; ++i) {
            const rand = rng.int32();
            const idx = Math.abs(rand) % results.length;

            const item = results[idx];
            const owned = Array.isArray(player.econ.inventory)
                ? player.econ.inventory.includes(item._id)
                : (player.econ.inventory[item._id] ?? 0) > 0;
            
            results.splice(idx, 1);

            const content = {
                ID: item._id,
                Name: item.name,
                PrefabID: item.clothing_item_uuid,
                Slot: item.use_slot,
                Price: item.buy_price,
                CanEquip: owned && item.equippable,
                CanPurchaseForSelf: !owned && item.is_purchasable && player.econ.currency >= item.buy_price,
                CanGift: item.is_purchasable && player.econ.currency >= item.buy_price,
            };

            monthly.push(content);
        }

        rng = seedrandom(weeklySeed.toString());
        for (let i = 0; i < WEEKLY_COUNT; ++i) {
            const rand = rng.int32();
            const idx = Math.abs(rand) % results.length;

            const item = results[idx];

            results.splice(idx, 1);

            const owned = Array.isArray(player.econ.inventory)
                ? player.econ.inventory.includes(item._id)
                : (player.econ.inventory[item._id] ?? 0) > 0;

            const content = {
                ID: item._id,
                Name: item.name,
                PrefabID: item.clothing_item_uuid,
                Slot: item.use_slot,
                Price: item.buy_price,
                CanEquip: owned && item.equippable,
                CanPurchaseForSelf: !owned && item.is_purchasable && player.econ.currency >= item.buy_price,
                CanGift: item.is_purchasable && player.econ.currency >= item.buy_price,
            };

            weekly.push(content);
        }

        rng = seedrandom(dailySeed.toString());
        for (let i = 0; i < DAILY_COUNT; ++i) {
            const rand = rng.int32();
            const idx = Math.abs(rand) % results.length;

            const item = results[idx];

            results.splice(idx, 1);

            const owned = Array.isArray(player.econ.inventory)
                ? player.econ.inventory.includes(item._id)
                : (player.econ.inventory[item._id] ?? 0) > 0;

            const content = {
                ID: item._id,
                Name: item.name,
                PrefabID: item.clothing_item_uuid,
                Slot: item.use_slot,
                Price: item.buy_price,
                CanEquip: owned && item.equippable,
                CanPurchaseForSelf: !owned && item.is_purchasable && player.econ.currency >= item.buy_price,
                CanGift: item.is_purchasable && player.econ.currency >= item.buy_price,
            };

            daily.push(content);
        }

        return res.status(200).json({
            Success: true,
            Data: {
                Daily: daily,
                Weekly: weekly,
                Monthly: monthly,
            }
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

router.post("/:id/purchases", middleware.authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        const db = require('../index').mongoClient.db(config.database.mongodb_database_name);

        const player = await db.collection('accounts').findOne({
            _id: { $eq: req.user.id, $exists: true }
        });

        const item = await db.collection('items').findOne({
            _id: { $eq: id, $exists: true }
        });

        if (!item) {
            return res.status(404).json({
                Success: false,
                Error: {
                    Code: "item_not_found",
                    Message: "The item you specified does not exist."
                }
            });
        }

        if (!item.is_purchasable) {
            return res.status(409).json({
                Success: false,
                Error: {
                    Code: "item_not_purchasable",
                    Message: "The item you specified cannot be purchased."
                }
            });
        }

        if (player.econ.currency < item.buy_price) {
            return res.status(409).json({
                Success: false,
                Error: {
                    Code: "not_enough_currency",
                    Message: "You do not have enough currency to purchase that item."
                }
            });
        }

        const $inc = {};
        $inc["econ.currency"] = -item.buy_price;
        $inc[`inventory.${item._id}`] = 1;

        await db.collection('accounts').updateOne(
            { _id: { $eq: req.user.id, $exists: true } },
            { $inc }
        );

        return res.status(200).json({
            Success: true,
            Data: {},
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

module.exports = {
    router: router,
};