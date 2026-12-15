const router = require('express').Router();
const helpers = require('../helpers.js');
const config = helpers.config;
const middleware = require('../middleware.js');

// GET /api/items/ - Lists all items
router.get("/", middleware.authenticateToken_optional, async (req, res) => {
    try {
        const client = require('../index.js').mongoClient.db(config.database.mongodb_database_name);

        let playerData = null;
        if (req.user) {
            playerData = await helpers.PullPlayerData(req.user.id);
        }

        const list = 
            await client
                .collection("items")
                .find()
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

router.get("/featured", async (req, res) => {
    try {
        const db = require('../index.js').mongoClient.db(config.database.mongodb_database_name);

        // TODO

        return res.status(200).json({
            Success: true,
            Data: {
                Daily: [],
                Weekly: [],
                Monthly: [],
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

module.exports = {
    router: router,
};