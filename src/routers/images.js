const router = require('express').Router();
const helpers = require('../helpers');
const config = helpers.config;

// GET /api/images - image feed
router.get('/', async (req, res) => {
	try {
		let { count, skip, orderby, direction: directionInput } = req.query;

		count = parseInt(count);
		if (!count || isNaN(count)) {
			count = 16;
		}
		count = Math.max(1, Math.min(32, count));

		skip = parseInt(skip);
		if (!skip || isNaN(skip)) {
			skip = 0;
		}
		skip = Math.max(0, skip);

		orderby ??= "date";
		directionInput ??= "descending";

		const db = require('../index').mongoClient.db(config.database.mongodb_database_name);

		const sortDirection = directionInput == "descending" ? -1 : 1;
		const sort = {
			"takenOn.unixTimestamp": orderby ? sortDirection : undefined
		};

		const totalImages = await db
			.collection('images')
			.countDocuments({
				_id: { $exists: true, },
				visibility: { $eq: "public", },
			});

		const results = await db
			.collection('images')
			.find({
				_id: { $exists: true, },
				visibility: { $eq: "public", },
			})
			.sort(sort)
			.skip(skip)
			.limit(count)
			.map(async doc => {
				// this is profoundly inefficient, and could be done way more
				// efficiently with $lookup, buuuuuuuut... i don't really care rn :D
				const player = await helpers.PullPlayerData(doc.takenBy.id);
				const room = await db.collection('rooms').findOne(
					{ _id: { $eq: doc.takenInRoomId, $exists: true } }
				);
				const roomAuthor = await helpers.PullPlayerData(room?.creator_id);

				return {
					ID: doc._id,

					AuthorID: doc.takenBy.id,
					AuthorNickname: player?.public?.nickname,
					AuthorUsername: player?.public?.username,

					RoomID: doc.takenInRoomId,
					RoomName: room?.name,
					RoomAuthorNickname: roomAuthor?.public?.nickname,

					TakenAtUnixMilliseconds: doc.takenOn.unixTimestamp,
					TakenAtUnixSeconds: doc.takenOn.unixTimestamp / 1000.0,
					TakenAtISO: new Date(doc.takenOn.unixTimestamp).toISOString(),

					BlobURL: doc.blobUrl,
				};
			})
			.toArray();
		
		return res.status(200).json({
			Success: true,
			Data: results,
			Meta: {
				Page: Math.floor(skip / count),
				PerPage: count,
				Total: totalImages,
				TotalPages: Math.ceil(totalImages / count)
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
	router
};
