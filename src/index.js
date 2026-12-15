const express = require('express');
const fileUpload = require('express-fileupload');
const RateLimit = require('express-rate-limit');
const helpers = require('./helpers');
const config = helpers.config;

const app = express();
app.set('trust proxy', 1);

var GlobalLimiter = RateLimit({
    windowMs: 1*60*1000,
    max: 250,
    standardHeaders: true,
    legacyHeaders: false
});
app.use(GlobalLimiter);

// request tracing
app.use((req, _, next) => {
    if ((config.debug.request_trace_level || 0) > 0)
    {
        console.log(`${req.method} ${req.originalUrl}`);
    }
    next();
});

app.use(express.json({
    limit: '50mb'
}));
app.use(fileUpload({
    createParentPath: true,
    limit: '50mb'
}));


// /api/accounts/*
app.use("/api/accounts", require("./routers/accounts"));

// /api/auth/*
app.use("/api/auth", require('./routers/auth'));

// /api/notifications/*
app.use("/api/notifications", require('./routers/notifications'));

// /img/*
app.use("/img", require('./routers/img'));

// /api/social/*
app.use("/api/social", require('./routers/social'));

// /api/rooms/*
const RoomsAPI = require('./routers/rooms');
app.use("/api/rooms", RoomsAPI.Router);

// /api/settings/*
app.use("/api/settings", require('./routers/settings'));

// /api/sessions/*
const sessions = require('./routers/sessions');
app.use("/api/sessions", sessions.router);

// /api/instances/*
const instances = require('./routers/instances');
app.use("/api/instances", instances.router);

// /api/images/*
const images = require('./routers/images');
app.use("/api/images", images.router);

// /api/items/*
const items = require('./routers/items');
app.use("/api/items", items.router);


//Server test call
app.get("/", async (req, res) => {
    return res.status(200).send("Pong!");
});


//Joke
app.get("/api/dingus", async(req, res) => {
    return res.status(200).send("You have ascended");
    //hmm
});

// Used by the game to fetch config
app.get("/sierra.json", (_, res) => {
    if (config.server) {
        res.status(200).json({
            Success: true,
            Data: config.server
        });
    } else {
        return res.status(503).json({
            Success: false,
            Error: {
                Code: "server_not_configured",
                Message: "This server has not been configured to send its configuration via this route."
            }
        });
    }
});

app.listen(config.port ?? 8080, '0.0.0.0');

const { MongoClient } = require('mongodb');

const uri = config.database.mongodb_connection_string;
const client = new MongoClient(uri, {
    useNewUrlParser: true,
    useUnifiedTopology: true
});

client.connect().then(async (client) => {
    if (!client) {
        console.error(`Failed to connect to MongoDB - fatal\n`);
        helpers.auditLog(`Failed to connect to MongoDB - fatal\n`, false);
        process.exit(1);
    }
    
    console.log("MongoDB Connection Established.");
    
    module.exports = {
        mongoClient: client
    };

    helpers.auditLog(`Server Init, API is ready at http://127.0.0.1:${config.port ?? 8080}/ \n:D`, false);
    
    process.on('beforeExit', () => {
        helpers.auditLog("Server exit.", false);
    });
                    
    process.on('uncaughtException', (exception) => {
        helpers.auditLog(`Uncaught exception in server.\nException:\n\`\`\`${exception}\`\`\``, false);
        console.error(exception);
    });

    process.on('SIGINT', () => {
        helpers.auditLog("Server killed from command line. Exiting in 0.25 seconds. (250ms)", false);
        
        setTimeout(() => process.exit(), 250);
    });
});